// Demo data: five sample businesses, each with about three weeks of calls.
// Every desk call is a real conversation run through the conversation engine,
// with a simulated caller answering whatever the desk asks. The random
// choices come from a fixed seed, so the data has the same shape every time
// (dates are relative to when it runs). Rows get their ids here and are
// written with a few batched inserts, so seeding a remote database takes
// seconds, not minutes.
import type { PrismaClient } from "@prisma/client";
import { confirmationText } from "./confirm";
import { applyEvents, initialState, step } from "./engine";
import { answerFromChunks } from "./knowledge";
import { formatPhone } from "./parse";
import { type Profile, PROFILES } from "./profiles";
import { chunkText } from "./search";
import { outcomeOf, summarize } from "./summary";
import { addDays, appTimeZone, parseHhmm, toLocal, weekdayOf, zonedToUtc } from "./time";
import type { DeskContext, DeskEvent, DeskState, ExistingBooking } from "./types";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = [
  "Priya Shah", "Liam Chen", "Olivia Brown", "Noah Patel", "Emma Wilson", "Lucas Martin", "Ava Singh", "Ethan Roy", "Sophia Nguyen", "Mason Lee",
  "Isabella Garcia", "Logan Tremblay", "Mia Thompson", "Jacob Gagnon", "Charlotte Kim", "Aiden Wong", "Amelia Clarke", "Benjamin Scott", "Harper Ali", "Elijah Murphy",
  "Evelyn Fraser", "James Bouchard", "Abigail Reid", "Daniel Costa", "Emily Hassan", "Henry Walsh", "Ella Moreau", "Samuel Dubois", "Grace Okafor", "Owen Campbell",
  "Chloe Ramos", "Jack Bennett", "Zoe Ahmed", "Ryan Kowalski", "Lily Fernandes", "Nathan Price", "Hannah Becker", "Leo Rossi", "Nora Sullivan", "Arjun Mehta",
];
const DAY_WORDS = ["tomorrow", "Monday", "next Monday", "Tuesday", "this Wednesday", "Thursday", "Friday", "Saturday", "day after tomorrow", "next Tuesday"];

type Persona = { name: string; phone: string; service: string; day: string; time: string; reason: string; address: string; party: string; ref?: string; refPhone?: string; refName?: string };

type Rows = {
  businesses: Record<string, unknown>[];
  services: Record<string, unknown>[];
  hours: Record<string, unknown>[];
  sources: Record<string, unknown>[];
  chunks: Record<string, unknown>[];
  calls: Record<string, unknown>[];
  turns: Record<string, unknown>[];
  bookings: Record<string, unknown>[];
  callbacks: Record<string, unknown>[];
  messages: Record<string, unknown>[];
};

/** What the simulated caller says when the desk is waiting for something. */
function callerLine(state: DeskState, p: Persona, said: Set<string>, profile: Profile, rand: () => number): string {
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const once = (key: string, line: string, other: string) => (said.has(key) ? other : (said.add(key), line));
  const first = p.name.split(" ")[0];
  switch (state.awaiting) {
    case "service":
      return p.service;
    case "party":
      return p.party;
    case "address":
      return p.address;
    case "choice": {
      const c = profile.rules.choices.find((x) => x.key === state.choiceKey);
      if (!c) return "no preference";
      if (c.anyValue && rand() < 0.5) return pick(["anyone is fine", "no preference", "I don't mind"]);
      return pick(c.options).keywords[0] ?? c.options[0].value;
    }
    case "date":
      return once("date", p.day, pick(["Monday", "Thursday", "tomorrow"]));
    case "time":
      return once("time", p.time, pick(["the first one", "the second one", "the last one"]));
    case "pickAlt":
      return pick(["the first one", "the second one", "the last one", "the first one please", "yes that works"]);
    case "name":
      return pick([p.name, `It's ${p.name}`, `My name is ${p.name}`, `${first}`]);
    case "phone":
    case "lookupPhone":
      return pick([p.phone, formatPhone(p.phone), formatPhone(p.phone).replace(/-/g, " ")]);
    case "callerPhone":
      return "yes";
    case "confirm":
      return pick(["yes", "yes please", "that's perfect", "yep, book it", "sounds good"]);
    case "change":
      return "no it's fine";
    case "ref":
      return p.ref ?? "I don't know it";
    case "verify":
      return p.refPhone ? pick([p.refPhone, `It's ${p.refName}`]) : p.phone;
    case "lookupName":
      return p.refName ?? p.name;
    case "cancelConfirm":
      return "yes please";
    case "reason":
      return `It's about ${p.reason}`;
    case "callbackOffer":
      return "yes";
    case "offerBook":
      return rand() < 0.4 ? "yes" : "no thanks";
    case "anythingElse":
      return said.has("extraQ") || rand() < 0.75 ? pick(["no thanks", "no, that's all", "that's it, thank you", "no thank you, bye"]) : (said.add("extraQ"), pick(profile.demo.questions));
    default:
      return "no thanks";
  }
}

const AREA = ["416", "647", "437", "905"];

async function simulate(profile: Profile, index: number, ids: { business: number; services: number[] }, now: Date, tz: string, rows: Rows, next: Record<string, number>) {
  const rand = mulberry32(20261226 + index * 7919);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const chance = (p: number) => rand() < p;
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const rules = profile.rules;
  const b = profile.business;
  const hours = profile.hours.map((h) => (h ? { open: parseHhmm(h.open), close: parseHhmm(h.close) } : null));
  const services = profile.services.map((s, i) => ({ id: ids.services[i], name: s.name, minutes: s.minutes, price: s.price, keywords: s.keywords }));
  const chunks = profile.knowledge.flatMap((k) => chunkText(k.text).map((c) => ({ ...c, sourceTitle: k.title })));
  const today = toLocal(now, tz).day;
  type SimBooking = ExistingBooking & { callIndex?: number; createdAt: Date; serviceId?: number };
  const bookings: SimBooking[] = [];
  const staff = mulberry32(7 + index);
  const sRand = () => staff();
  const ctxBase = (at: Date): DeskContext => ({
    now: at,
    tz,
    businessName: b.spokenName,
    services,
    hours,
    bookings,
    answer: (q, prev) => answerFromChunks(q, prev, chunks),
    minNoticeMinutes: b.minNoticeMinutes,
    refPrefix: b.refPrefix,
    random: rand,
    rules,
  });

  // Bookings the staff made themselves (walk-ins, regulars), from three weeks ago to two weeks ahead.
  const stylists = rules.choices.find((c) => c.key === "stylist")?.options.map((o) => o.value) ?? [];
  for (let i = -21; i <= 14; i++) {
    const day = addDays(today, i);
    const h = hours[weekdayOf(day)];
    if (!h) continue;
    const wd = weekdayOf(day);
    const busy = rules.key === "restaurant" ? (wd === 6 ? 26 : wd === 5 ? 18 : 9) : rules.key === "salon" ? (wd === 6 ? 9 : 6) : rules.key === "repair" ? 2 : wd === 6 ? 2 : 3 + Math.floor(sRand() * 3);
    for (let k = 0; k < busy; k++) {
      const s = services[Math.floor(sRand() * services.length)];
      let startMin: number;
      const details: Record<string, string> = {};
      let partySize: number | null = null;
      if (rules.scheduling.type === "windows") {
        const ws = rules.scheduling.windows.filter((w) => w.from >= h.open && w.to <= h.close);
        startMin = ws[Math.floor(sRand() * ws.length)].from;
        details.address = profile.demo.addresses?.[Math.floor(sRand() * (profile.demo.addresses?.length ?? 1))] ?? "10 Main Street";
      } else if (rules.party) {
        // Evenings fill up first, Saturday at 7 most of all.
        const slots = Math.floor((h.close - s.minutes - h.open) / 30);
        const evening = Math.max(0, Math.floor((19 * 60 - h.open) / 30));
        startMin = h.open + Math.min(slots, Math.max(0, evening + Math.floor((sRand() - 0.5) * 5))) * 30;
        partySize = [2, 2, 2, 3, 4, 4, 5, 6][Math.floor(sRand() * 8)];
        details.seating = ["Dining room", "Window", "Bar", "No preference"][Math.floor(sRand() * 4)];
      } else {
        startMin = h.open + Math.floor(sRand() * ((h.close - h.open - s.minutes) / 30)) * 30;
      }
      const start = zonedToUtc(day, startMin, tz);
      const end = new Date(start.getTime() + s.minutes * 60_000);
      if (stylists.length) {
        const free = stylists.filter((n) => !bookings.some((x) => x.status === "Confirmed" && x.details?.stylist === n && start < x.end && end > x.start));
        if (!free.length) continue;
        details.stylist = free[Math.floor(sRand() * free.length)];
      } else {
        const need = { party: partySize ?? undefined };
        const live = bookings.filter((x) => x.status === "Confirmed" && start < x.end && end > x.start);
        if (rules.scheduling.type === "single" && live.length) continue;
        if (rules.scheduling.type === "windows" && live.length >= rules.scheduling.perWindow) continue;
        if (rules.scheduling.type === "covers" && live.reduce((n, x) => n + (x.partySize ?? 2), 0) + (need.party ?? 2) > rules.scheduling.maxCovers) continue;
      }
      const name = NAMES[Math.floor(sRand() * NAMES.length)];
      bookings.push({
        ref: `${b.refPrefix}-${2000 + bookings.length * 7}`,
        serviceId: s.id,
        serviceName: s.name,
        start,
        end,
        name,
        phone: `416555${String(1000 + Math.floor(sRand() * 8999))}`,
        status: "Confirmed",
        createdAt: new Date(start.getTime() - 5 * 86_400_000),
        partySize,
        details,
      });
    }
  }

  type SimCall = { start: Date; end: Date; turns: { role: string; text: string; intent?: string; at: Date }[]; events: DeskEvent[]; state: DeskState; callerName?: string; callerPhone?: string; channel: string; afterHours: boolean };
  const calls: SimCall[] = [];
  const at = (time: string) => (/^(in |the |after |noon|evening|morning|8 to)/.test(time) ? time : `at ${time.replace(/^at /, "")}`);

  for (let i = -21; i <= 0; i++) {
    const day = addDays(today, i);
    const wd = weekdayOf(day);
    const n = wd === 0 ? int(2, 4) : wd === 6 ? int(4, 7) : int(6, 11);
    const times: number[] = [];
    for (let k = 0; k < n; k++) {
      const r = rand();
      // Most calls in opening hours, some early, late or on closed days (after hours).
      times.push(r < 0.1 ? int(6 * 60, 7 * 60 + 50) : r < 0.22 ? int(19 * 60 + 5, 22 * 60 + 40) : int(8 * 60, 18 * 60 + 50));
    }
    times.sort((a, c) => a - c);
    for (const t of times) {
      const start = zonedToUtc(day, t, tz);
      if (start.getTime() > now.getTime() - 10 * 60_000) continue;
      const persona: Persona = {
        name: pick(NAMES),
        phone: `${pick(AREA)}555${String(int(1000, 9999))}`,
        service: pick(profile.demo.services),
        day: pick(DAY_WORDS),
        time: pick(profile.demo.times),
        reason: pick(profile.demo.reasons),
        address: pick(profile.demo.addresses ?? ["10 Main Street"]),
        party: pick(["2", "4", "two of us", "3", "6 people", "5", "just me", "4 people"]),
      };
      const r = rand();
      const kind = r < 0.4 ? "book" : r < 0.56 ? "question" : r < 0.66 ? "questionBook" : r < 0.75 ? "callback" : r < 0.83 ? "reschedule" : r < 0.89 ? "cancel" : "hangup";
      const opening: string[] = [];
      const urgent = rules.urgent && chance(0.15);
      if (kind === "book") {
        if (urgent) opening.push(pick(["I have a burst pipe, it's an emergency", "We have no power in half the house, it's urgent", "Water is flooding the basement, please send someone"]));
        else opening.push(pick([`Hi, I'd like to book ${persona.service}`, `Can I book ${persona.service} ${persona.day} ${at(persona.time)}?`, `I need ${persona.service}`, `Do you have anything ${persona.day} for ${persona.service}?`]));
      }
      if (kind === "question") opening.push(pick(profile.demo.questions));
      if (kind === "questionBook") opening.push(pick(profile.demo.questions), `Okay great. I'd like to book ${persona.service}`);
      if (kind === "callback") opening.push(pick(["Can I speak to someone please?", "Could someone call me back?", `Can I talk to a person about ${persona.reason}?`]));
      if (kind === "hangup") opening.push(pick(["Hello?", "Um, hi", "Sorry, wrong number"]));
      if (kind === "reschedule" || kind === "cancel") {
        const future = bookings.filter((x) => x.status === "Confirmed" && x.start.getTime() > start.getTime() + 3 * 3_600_000);
        if (!future.length) continue;
        const bk = pick(future);
        persona.ref = bk.ref;
        persona.refPhone = bk.phone;
        persona.refName = bk.name;
        persona.name = bk.name;
        persona.phone = bk.phone;
        const noun = rules.words.booking;
        opening.push(kind === "cancel" ? pick([`I need to cancel my ${noun}`, `Cancel booking ${bk.ref} please`, `I can't make it to my ${noun}, can I cancel?`]) : pick([`I need to move my ${noun}`, `Can I reschedule my booking?`, `Can I change my ${noun} to another day?`]));
      }

      const ctx = ctxBase(start);
      let state = initialState();
      let clock = start.getTime();
      const sim: SimCall = { start, end: start, turns: [{ role: "desk", text: b.greeting, at: new Date(clock) }], events: [], state, channel: chance(0.7) ? "phone" : "web", afterHours: false };
      const h = hours[wd];
      sim.afterHours = !h || t < h.open || t >= h.close;
      const said = new Set<string>();
      const queue = [...opening];
      for (let turn = 0; turn < 16 && !state.ended; turn++) {
        if (kind === "hangup" && turn === 1) break;
        const line = queue.shift() ?? callerLine(state, persona, said, profile, rand);
        clock += int(6, 16) * 1000;
        ctx.now = new Date(clock);
        const res = await step(state, line, ctx);
        sim.turns.push({ role: "caller", text: line, intent: res.intent, at: new Date(clock) });
        clock += int(3, 7) * 1000;
        sim.turns.push({ role: "desk", text: res.reply, at: new Date(clock) });
        for (const e of res.events) {
          if (e.type === "booking.created")
            bookings.push({ ref: e.ref, serviceId: e.serviceId, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, status: "Confirmed", callIndex: calls.length, createdAt: new Date(clock), partySize: e.partySize ?? null, details: e.details ?? {} });
        }
        applyEvents(bookings, res.events.filter((e) => e.type !== "booking.created"));
        sim.events.push(...res.events.filter((e) => e.type !== "call.ended"));
        state = res.state;
      }
      sim.state = state;
      sim.end = new Date(clock + 2000);
      sim.callerName = state.caller.name;
      sim.callerPhone = state.caller.phone;
      calls.push(sim);
    }
  }

  // Rows, with their ids.
  const callIds: number[] = [];
  const businessId = ids.business;
  for (const c of calls) {
    const id = next.call++;
    callIds.push(id);
    rows.calls.push({
      id,
      businessId,
      channel: c.channel,
      externalId: c.channel === "phone" ? `CA${profile.key}${String(id).padStart(6, "0")}${Math.floor(rand() * 1e9).toString(16)}` : null,
      startedAt: c.start,
      endedAt: c.end,
      outcome: outcomeOf(c.events),
      summary: summarize(c.events, { callerName: c.callerName, tz, rules }),
      callerName: c.callerName ?? null,
      callerPhone: c.callerPhone ? formatPhone(c.callerPhone) : c.channel === "phone" ? formatPhone(`${pick(["416", "647"])}555${int(1000, 9999)}`) : null,
      afterHours: c.afterHours,
      state: JSON.stringify({ ...c.state, ended: true }),
      events: JSON.stringify(c.events),
    });
    for (const t of c.turns) rows.turns.push({ id: next.turn++, callId: id, role: t.role, text: t.text, intent: t.intent ?? null, at: t.at });
  }
  // Call-backs: the newest are still waiting for the team, a couple have been called.
  const cbs: { callId: number; name: string; phone: string; reason: string; createdAt: Date }[] = [];
  calls.forEach((c, i) => {
    for (const e of c.events) if (e.type === "callback.requested") cbs.push({ callId: callIds[i], name: e.name, phone: formatPhone(e.phone), reason: e.reason, createdAt: c.start });
  });
  cbs.sort((a, c) => c.createdAt.getTime() - a.createdAt.getTime());
  cbs.forEach((cb, i) => rows.callbacks.push({ id: next.callback++, businessId, ...cb, status: i < 3 ? "Waiting" : i < 5 ? "Called" : "Done" }));

  const bookingIds = new Map<string, number>();
  for (const bk of bookings) {
    const id = next.booking++;
    bookingIds.set(bk.ref, id);
    const callId = bk.callIndex !== undefined ? callIds[bk.callIndex] : null;
    rows.bookings.push({
      id,
      businessId,
      ref: bk.ref,
      serviceId: bk.serviceId ?? null,
      serviceName: bk.serviceName,
      start: bk.start,
      end: bk.end,
      name: bk.name,
      phone: bk.phone,
      partySize: bk.partySize ?? null,
      details: JSON.stringify(bk.details ?? {}),
      status: bk.status,
      callId,
      createdAt: bk.createdAt,
      updatedAt: bk.createdAt,
    });
    if (callId) rows.messages.push({ id: next.message++, businessId, to: formatPhone(bk.phone), body: confirmationText("created", bk, tz, b.name, b.phone, rules), bookingId: id, callId, createdAt: bk.createdAt });
  }
  // Texts for moves and cancellations made by the desk.
  calls.forEach((c, i) => {
    for (const e of c.events) {
      if (e.type !== "booking.rescheduled" && e.type !== "booking.cancelled") continue;
      const bk = bookings.find((x) => x.ref === e.ref);
      const id = bookingIds.get(e.ref);
      if (!bk || !id) continue;
      rows.messages.push({
        id: next.message++,
        businessId,
        to: formatPhone(bk.phone),
        body: confirmationText(e.type === "booking.rescheduled" ? "rescheduled" : "cancelled", { ...bk, start: e.start }, tz, b.name, b.phone, rules),
        bookingId: id,
        callId: callIds[i],
        createdAt: c.end,
      });
    }
  });
}

function isPostgres() {
  return /^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "");
}

const TABLES = ["Message", "Callback", "Booking", "Turn", "Call", "Chunk", "Source", "Service", "OpeningHours", "Business", "Quota"];

/** Empty every table and restart the id counters. */
export async function resetDatabase(prisma: PrismaClient) {
  if (isPostgres()) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
    return;
  }
  await prisma.$transaction([
    prisma.message.deleteMany(),
    prisma.callback.deleteMany(),
    prisma.booking.deleteMany(),
    prisma.turn.deleteMany(),
    prisma.call.deleteMany(),
    prisma.chunk.deleteMany(),
    prisma.source.deleteMany(),
    prisma.service.deleteMany(),
    prisma.openingHours.deleteMany(),
    prisma.business.deleteMany(),
    prisma.quota.deleteMany(),
  ]);
  await prisma.$executeRawUnsafe("DELETE FROM sqlite_sequence");
}

/** After inserting rows with their own ids, move Postgres's id counters past them. */
async function syncSequences(prisma: PrismaClient) {
  if (!isPostgres()) return;
  for (const t of ["Business", "Service", "Source", "Chunk", "Call", "Turn", "Booking", "Callback", "Message"]) {
    await prisma.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), COALESCE((SELECT MAX(id) FROM "${t}"), 0) + 1, false)`);
  }
}

/** Wipe the database and fill it with fresh demo data. Returns the row counts. */
export async function seedDemo(prisma: PrismaClient, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const tz = appTimeZone();
  const rows: Rows = { businesses: [], services: [], hours: [], sources: [], chunks: [], calls: [], turns: [], bookings: [], callbacks: [], messages: [] };
  const next: Record<string, number> = { service: 1, source: 1, chunk: 1, call: 1, turn: 1, booking: 1, callback: 1, message: 1 };

  for (const [i, p] of PROFILES.entries()) {
    const businessId = i + 1;
    rows.businesses.push({
      id: businessId,
      slug: p.key,
      kind: p.key,
      sort: i,
      name: p.business.name,
      spokenName: p.business.spokenName,
      greeting: p.business.greeting,
      phone: p.business.phone,
      address: p.business.address,
      refPrefix: p.business.refPrefix,
      minNotice: p.business.minNoticeMinutes,
      voiceNote: "On the website the desk uses the best natural English voice your browser offers. On a phone line it uses your phone provider's voice.",
    });
    const serviceIds: number[] = [];
    p.services.forEach((s, k) => {
      const id = next.service++;
      serviceIds.push(id);
      rows.services.push({ id, businessId, name: s.name, minutes: s.minutes, price: s.price, keywords: s.keywords.join(", "), sort: k, active: true });
    });
    p.hours.forEach((h, d) => rows.hours.push({ businessId, weekday: d, open: h?.open ?? "09:00", close: h?.close ?? "17:00", closed: !h }));
    for (const k of p.knowledge) {
      const id = next.source++;
      rows.sources.push({ id, businessId, title: k.title, text: k.text, createdAt: new Date(now.getTime() - 30 * 86_400_000) });
      for (const c of chunkText(k.text)) rows.chunks.push({ id: next.chunk++, sourceId: id, heading: c.heading, text: c.text });
    }
    await simulate(p, i, { business: businessId, services: serviceIds }, now, tz, rows, next);
  }

  await resetDatabase(prisma);
  // Prisma splits large inserts into several statements by itself.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  await prisma.business.createMany({ data: rows.businesses as any });
  await prisma.service.createMany({ data: rows.services as any });
  await prisma.openingHours.createMany({ data: rows.hours as any });
  await prisma.source.createMany({ data: rows.sources as any });
  await prisma.chunk.createMany({ data: rows.chunks as any });
  await prisma.call.createMany({ data: rows.calls as any });
  await prisma.turn.createMany({ data: rows.turns as any });
  await prisma.booking.createMany({ data: rows.bookings as any });
  await prisma.callback.createMany({ data: rows.callbacks as any });
  await prisma.message.createMany({ data: rows.messages as any });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  await syncSequences(prisma);
  return { businesses: rows.businesses.length, calls: rows.calls.length, turns: rows.turns.length, bookings: rows.bookings.length, callbacks: rows.callbacks.length, messages: rows.messages.length };
}
