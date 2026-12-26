// Demo data: Lakeside Physio & Sports Clinic with about three weeks of calls.
// Every desk call is a real conversation run through the conversation engine,
// with a simulated caller answering whatever the desk asks. The random
// choices come from a fixed seed, so the data has the same shape every time
// (dates are relative to when the seed runs).
import { PrismaClient } from "@prisma/client";
import { CLINIC, GREETING, HOURS, KNOWLEDGE, SERVICES } from "../src/lib/desk/clinic";
import { confirmationText } from "../src/lib/desk/confirm";
import { applyEvents, initialState, step } from "../src/lib/desk/engine";
import { answerFromChunks } from "../src/lib/desk/knowledge";
import { formatPhone } from "../src/lib/desk/parse";
import { chunkText } from "../src/lib/desk/search";
import { outcomeOf, summarize } from "../src/lib/desk/summary";
import { addDays, appTimeZone, parseHhmm, toLocal, weekdayOf, zonedToUtc } from "../src/lib/desk/time";
import type { DeskContext, DeskEvent, DeskState, ExistingBooking } from "../src/lib/desk/types";

const prisma = new PrismaClient();
const tz = appTimeZone();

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
const rand = mulberry32(20261226);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const chance = (p: number) => rand() < p;
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

const NAMES = [
  "Priya Shah", "Liam Chen", "Olivia Brown", "Noah Patel", "Emma Wilson", "Lucas Martin", "Ava Singh", "Ethan Roy", "Sophia Nguyen", "Mason Lee",
  "Isabella Garcia", "Logan Tremblay", "Mia Thompson", "Jacob Gagnon", "Charlotte Kim", "Aiden Wong", "Amelia Clarke", "Benjamin Scott", "Harper Ali", "Elijah Murphy",
  "Evelyn Fraser", "James Bouchard", "Abigail Reid", "Daniel Costa", "Emily Hassan", "Henry Walsh", "Ella Moreau", "Samuel Dubois", "Grace Okafor", "Owen Campbell",
  "Chloe Ramos", "Jack Bennett", "Zoe Ahmed", "Ryan Kowalski", "Lily Fernandes", "Nathan Price", "Hannah Becker", "Leo Rossi", "Nora Sullivan", "Arjun Mehta",
];
const QUESTIONS = [
  "Do you take insurance?", "Is there parking?", "Where are you located?", "What should I wear?", "How much is a sports massage?", "Do I need a doctor's referral?",
  "What are your opening hours?", "Is the clinic wheelchair accessible?", "What's your cancellation policy?", "Do you direct bill Sun Life?", "What should I bring to my first visit?",
  "How much does dry needling cost?", "Are you open on Saturday?", "What happens at the first visit?", "Do you take credit cards?",
];
const SERVICE_WORDS = ["a sports massage", "massage", "a physio assessment", "physio for my back pain", "a follow up", "a follow-up session", "dry needling", "an online video consult", "physio for my knee", "a massage"];
const DAY_WORDS = ["tomorrow", "Monday", "next Monday", "Tuesday", "this Wednesday", "Thursday", "Friday", "Saturday", "day after tomorrow", "next Tuesday"];
const TIME_WORDS = ["5", "5pm", "at 10", "half past four", "9:30", "in the morning", "in the afternoon", "after 3", "11", "2pm", "quarter past six", "noon", "the earliest you have", "evening"];
const REASONS = ["my invoice", "a receipt for my insurance", "my exercises after surgery", "whether physio can help my shoulder", "a gift card", "my child's sports injury", "booking a block of sessions", "my claim form"];

type Persona = { name: string; phone: string; service: string; day: string; time: string; reason: string; ref?: string; refPhone?: string; refName?: string };

/** What the simulated caller says when the desk is waiting for something. */
function callerLine(state: DeskState, p: Persona, said: Set<string>): string {
  const once = (key: string, line: string, other: string) => (said.has(key) ? other : (said.add(key), line));
  const first = p.name.split(" ")[0];
  switch (state.awaiting) {
    case "service":
      return p.service;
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
      return chance(0.4) ? "yes" : "no thanks";
    case "anythingElse":
      return said.has("extraQ") || chance(0.75) ? pick(["no thanks", "no, that's all", "that's it, thank you", "no thank you, bye"]) : (said.add("extraQ"), pick(QUESTIONS));
    default:
      return "no thanks";
  }
}

async function main() {
  // Start clean.
  await prisma.message.deleteMany();
  await prisma.callback.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.turn.deleteMany();
  await prisma.call.deleteMany();
  await prisma.chunk.deleteMany();
  await prisma.source.deleteMany();
  await prisma.service.deleteMany();
  await prisma.openingHours.deleteMany();
  await prisma.business.deleteMany();
  await prisma.$executeRawUnsafe("DELETE FROM sqlite_sequence");

  await prisma.business.create({
    data: {
      name: CLINIC.name,
      spokenName: CLINIC.spokenName,
      greeting: GREETING,
      phone: CLINIC.phone,
      address: CLINIC.address,
      refPrefix: CLINIC.refPrefix,
      minNotice: CLINIC.minNoticeMinutes,
      voiceNote: "On the website the desk uses the best natural English voice your browser offers. On a phone line it uses your phone provider's voice.",
    },
  });
  const services = [];
  for (const [i, s] of SERVICES.entries()) services.push(await prisma.service.create({ data: { name: s.name, minutes: s.minutes, price: s.price, keywords: s.keywords.join(", "), sort: i } }));
  for (const [d, h] of HOURS.entries()) await prisma.openingHours.create({ data: { weekday: d, open: h?.open ?? "09:00", close: h?.close ?? "17:00", closed: !h } });
  for (const k of KNOWLEDGE) await prisma.source.create({ data: { title: k.title, text: k.text, chunks: { create: chunkText(k.text) } } });

  const chunks = KNOWLEDGE.flatMap((k) => chunkText(k.text).map((c) => ({ ...c, sourceTitle: k.title })));
  const hours = HOURS.map((h) => (h ? { open: parseHhmm(h.open), close: parseHhmm(h.close) } : null));
  const bookings: (ExistingBooking & { callIndex?: number; createdAt: Date; serviceId?: number })[] = [];
  const now = new Date();
  const today = toLocal(now, tz).day;

  // Bookings the staff made themselves (walk-ins, regulars), from three weeks ago to two weeks ahead.
  const staff = mulberry32(7);
  for (let i = -21; i <= 14; i++) {
    const day = addDays(today, i);
    const h = hours[weekdayOf(day)];
    if (!h) continue;
    const n = weekdayOf(day) === 6 ? 2 : 3 + Math.floor(staff() * 3);
    for (let k = 0; k < n; k++) {
      const s = services[Math.floor(staff() * services.length)];
      const startMin = h.open + Math.floor(staff() * ((h.close - h.open - s.minutes) / 30)) * 30;
      const start = zonedToUtc(day, startMin, tz);
      const end = new Date(start.getTime() + s.minutes * 60_000);
      if (bookings.some((b) => start < b.end && end > b.start)) continue;
      const name = NAMES[Math.floor(staff() * NAMES.length)];
      bookings.push({ ref: `LK-${2000 + bookings.length * 7}`, serviceId: s.id, serviceName: s.name, start, end, name, phone: `416555${String(1000 + Math.floor(staff() * 8999))}`, status: "Confirmed", createdAt: new Date(start.getTime() - 5 * 86_400_000) });
    }
  }

  type SimCall = { start: Date; end: Date; turns: { role: string; text: string; intent?: string; at: Date }[]; events: DeskEvent[]; state: DeskState; callerName?: string; callerPhone?: string; channel: string; afterHours: boolean };
  const calls: SimCall[] = [];

  for (let i = -21; i <= 0; i++) {
    const day = addDays(today, i);
    const wd = weekdayOf(day);
    const n = wd === 0 ? int(2, 4) : wd === 6 ? int(5, 8) : int(8, 14);
    const times: number[] = [];
    for (let k = 0; k < n; k++) {
      const r = rand();
      // Most calls in opening hours, some early, late or on Sunday (after hours).
      times.push(r < 0.1 ? int(6 * 60, 7 * 60 + 50) : r < 0.22 ? int(19 * 60 + 5, 22 * 60 + 40) : int(8 * 60, 18 * 60 + 50));
    }
    times.sort((a, b) => a - b);
    for (const t of times) {
      const start = zonedToUtc(day, t, tz);
      if (start.getTime() > now.getTime() - 10 * 60_000) continue;
      const name = pick(NAMES);
      const persona: Persona = {
        name,
        phone: `${pick(["416", "647", "437", "905"])}555${String(int(1000, 9999))}`,
        service: pick(SERVICE_WORDS),
        day: pick(DAY_WORDS),
        time: pick(TIME_WORDS),
        reason: pick(REASONS),
      };
      const r = rand();
      const kind = r < 0.38 ? "book" : r < 0.56 ? "question" : r < 0.66 ? "questionBook" : r < 0.75 ? "callback" : r < 0.83 ? "reschedule" : r < 0.89 ? "cancel" : "hangup";
      const opening: string[] = [];
      if (kind === "book") opening.push(pick([`Hi, I'd like to book ${persona.service}`, `Can I book ${persona.service} ${persona.day} at ${persona.time.replace(/^at /, "")}?`, `I need ${persona.service}`, `Do you have anything ${persona.day} for ${persona.service}?`]));
      if (kind === "question") opening.push(pick(QUESTIONS));
      if (kind === "questionBook") opening.push(pick(QUESTIONS), `Okay great. I'd like to book ${persona.service}`);
      if (kind === "callback") opening.push(pick(["Can I speak to someone please?", "Could someone call me back?", `Can I talk to a person about ${persona.reason}?`]));
      if (kind === "hangup") opening.push(pick(["Hello?", "Um, hi", "Sorry, wrong number"]));
      if (kind === "reschedule" || kind === "cancel") {
        const future = bookings.filter((b) => b.status === "Confirmed" && b.start.getTime() > start.getTime() + 3 * 3_600_000);
        if (!future.length) continue;
        const b = pick(future);
        persona.ref = b.ref;
        persona.refPhone = b.phone;
        persona.refName = b.name;
        persona.name = b.name;
        persona.phone = b.phone;
        opening.push(kind === "cancel" ? pick([`I need to cancel my appointment`, `Cancel booking ${b.ref} please`, `I can't make it to my appointment, can I cancel?`]) : pick([`I need to move my appointment`, `Can I reschedule my booking?`, `Can I change my appointment to another day?`]));
      }

      const ctx: DeskContext = {
        now: start,
        tz,
        businessName: CLINIC.spokenName,
        services: services.map((s, idx) => ({ id: s.id, name: s.name, minutes: s.minutes, price: s.price, keywords: SERVICES[idx].keywords })),
        hours,
        bookings,
        answer: (q, prev) => answerFromChunks(q, prev, chunks),
        minNoticeMinutes: CLINIC.minNoticeMinutes,
        refPrefix: CLINIC.refPrefix,
        random: rand,
      };
      let state = initialState();
      let clock = start.getTime();
      const sim: SimCall = { start, end: start, turns: [{ role: "desk", text: GREETING, at: new Date(clock) }], events: [], state, channel: chance(0.7) ? "phone" : "web", afterHours: false };
      const h = hours[wd];
      sim.afterHours = !h || t < h.open || t >= h.close;
      const said = new Set<string>();
      const queue = [...opening];
      for (let turn = 0; turn < 16 && !state.ended; turn++) {
        if (kind === "hangup" && turn === 1) break;
        const line = queue.shift() ?? callerLine(state, persona, said);
        clock += int(6, 16) * 1000;
        ctx.now = new Date(clock);
        const res = await step(state, line, ctx);
        sim.turns.push({ role: "caller", text: line, intent: res.intent, at: new Date(clock) });
        clock += int(3, 7) * 1000;
        sim.turns.push({ role: "desk", text: res.reply, at: new Date(clock) });
        for (const e of res.events) {
          if (e.type === "booking.created") bookings.push({ ref: e.ref, serviceId: e.serviceId, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, status: "Confirmed", callIndex: calls.length, createdAt: new Date(clock) });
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

  // Save everything.
  const callIds: number[] = [];
  for (const c of calls) {
    const saved = await prisma.call.create({
      data: {
        channel: c.channel,
        externalId: c.channel === "phone" ? `CA${Math.floor(rand() * 1e16).toString(16).padStart(14, "0")}${callIds.length}` : null,
        startedAt: c.start,
        endedAt: c.end,
        outcome: outcomeOf(c.events),
        summary: summarize(c.events, { callerName: c.callerName, tz }),
        callerName: c.callerName ?? null,
        callerPhone: c.callerPhone ? formatPhone(c.callerPhone) : c.channel === "phone" ? formatPhone(`${pick(["416", "647"])}555${int(1000, 9999)}`) : null,
        afterHours: c.afterHours,
        state: JSON.stringify({ ...c.state, ended: true }),
        events: JSON.stringify(c.events),
      },
    });
    callIds.push(saved.id);
    await prisma.turn.createMany({ data: c.turns.map((t) => ({ callId: saved.id, role: t.role, text: t.text, intent: t.intent ?? null, at: t.at })) });
    for (const e of c.events) {
      if (e.type === "callback.requested") {
        await prisma.callback.create({ data: { callId: saved.id, name: e.name, phone: formatPhone(e.phone), reason: e.reason, status: "Done", createdAt: c.start } });
      }
    }
  }
  // The newest call-backs are still waiting for the team; a couple have been called.
  const recent = await prisma.callback.findMany({ orderBy: { createdAt: "desc" }, take: 6 });
  for (const [i, cb] of recent.entries()) await prisma.callback.update({ where: { id: cb.id }, data: { status: i < 3 ? "Waiting" : i < 5 ? "Called" : "Done" } });

  for (const b of bookings) {
    const callId = b.callIndex !== undefined ? callIds[b.callIndex] : null;
    const saved = await prisma.booking.create({
      data: { ref: b.ref, serviceId: b.serviceId ?? null, serviceName: b.serviceName, start: b.start, end: b.end, name: b.name, phone: b.phone, status: b.status, callId, createdAt: b.createdAt },
    });
    if (callId) {
      await prisma.message.create({ data: { to: formatPhone(b.phone), body: confirmationText("created", b, tz, CLINIC.name, CLINIC.phone), bookingId: saved.id, callId, createdAt: b.createdAt } });
    }
  }
  // Texts for moves and cancellations made by the desk.
  for (const [i, c] of calls.entries()) {
    for (const e of c.events) {
      if (e.type !== "booking.rescheduled" && e.type !== "booking.cancelled") continue;
      const b = await prisma.booking.findUnique({ where: { ref: e.ref } });
      if (!b) continue;
      await prisma.message.create({
        data: { to: formatPhone(b.phone), body: confirmationText(e.type === "booking.rescheduled" ? "rescheduled" : "cancelled", { ...b, start: e.start }, tz, CLINIC.name, CLINIC.phone), bookingId: b.id, callId: callIds[i], createdAt: c.end },
      });
    }
  }

  const counts = await Promise.all([prisma.call.count(), prisma.booking.count({ where: { callId: { not: null } } }), prisma.callback.count(), prisma.turn.count()]);
  console.log(`Seeded ${counts[0]} calls, ${counts[1]} desk bookings, ${counts[2]} call-backs, ${counts[3]} turns.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
