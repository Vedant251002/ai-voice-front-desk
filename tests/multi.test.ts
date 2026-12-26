// Several businesses in one database: each call, booking and card follows its
// own business; per-visitor limits; the daily reset is locked; the phone line
// can answer for any business.
import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as resetDemo } from "@/app/api/cron/reset-demo/route";
import { prisma } from "@/lib/db";
import { handlePhone } from "@/lib/desk/phone";
import { say, startCall, takeQuota } from "@/lib/desk/store";
import { toLocal, zonedToUtc } from "@/lib/desk/time";

const TZ = "America/Toronto";
const NOW = zonedToUtc("2031-03-11", 11 * 60, TZ); // a Tuesday
const at = (s: number) => new Date(NOW.getTime() + s * 1000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a website call to the restaurant", () => {
  it("saves the guests and seating, and fills the restaurant's own card", async () => {
    const { callId, reply, business } = await startCall({ channel: "web", now: NOW, business: "restaurant" });
    expect(business).toBe("restaurant");
    expect(reply).toMatch(/The Copper Fig/);
    const first = await say(callId, "A table for 4 on Thursday at 7", at(5));
    expect(first.card).toMatchObject({ status: "collecting", party: "4 guests", day: "Thu 13 Mar", time: "7 PM" });
    expect(first.reply).toMatch(/seating preference/);
    const second = await say(callId, "the chef's counter please", at(10));
    expect(second.card.extras).toEqual({ seating: "Chef's counter" });
    await say(callId, "Robin Ash", at(15));
    await say(callId, "905 555 0177", at(20));
    const done = await say(callId, "yes", at(25));
    expect(done.card).toMatchObject({ status: "confirmed", party: "4 guests", ref: expect.stringMatching(/^CF-\d{4}$/), extras: { seating: "Chef's counter" } });
    expect(done.messages[0].body).toMatch(/^The Copper Fig: you're booked for a table for 4 \(chef's counter seating\) on Thu 13 Mar at 7 PM\./);
    const call = await prisma.call.findUniqueOrThrow({ where: { id: callId }, include: { bookings: true, business: true } });
    expect(call.business.slug).toBe("restaurant");
    expect(call.bookings[0]).toMatchObject({ partySize: 4, serviceName: "Table", details: JSON.stringify({ seating: "Chef's counter" }) });
    expect(toLocal(call.bookings[0].start, TZ)).toMatchObject({ day: "2031-03-13", minutes: 19 * 60 });
    // The other businesses' calendars are untouched.
    const clinic = await prisma.business.findUniqueOrThrow({ where: { slug: "clinic" } });
    expect(await prisma.booking.count({ where: { businessId: clinic.id, start: call.bookings[0].start } })).toBe(0);
  });

  it("re-checks the seats inside the save, so two callers can't overfill the room", async () => {
    const rest = await prisma.business.findUniqueOrThrow({ where: { slug: "restaurant" } });
    const start = zonedToUtc("2031-03-12", 19 * 60, TZ);
    // 34 of 40 seats taken at 7 PM on Wednesday.
    await prisma.booking.createMany({
      data: [10, 12, 12].map((n, i) => ({ businessId: rest.id, ref: `CF-90${i}0`, serviceName: "Table", start, end: new Date(start.getTime() + 90 * 60_000), name: "Group", phone: `41600000${i}0`, partySize: n })),
    });
    const a = await startCall({ channel: "web", now: NOW, business: "restaurant" });
    const b = await startCall({ channel: "web", now: NOW, business: "restaurant" });
    for (const [i, line] of ["A table for 6 on Wednesday at 7", "no preference", "Lee Park", "4165550001"].entries()) await say(a.callId, line, at(40 + i));
    for (const [i, line] of ["A table for 6 on Wednesday at 7", "no preference", "Kim Wu", "4165550002"].entries()) await say(b.callId, line, at(40 + i));
    expect((await say(a.callId, "yes", at(50))).card.status).toBe("confirmed");
    const second = await say(b.callId, "yes", at(51));
    expect(second.card.status).not.toBe("confirmed");
    expect(second.reply).toMatch(/taken/);
    const seats = await prisma.booking.aggregate({ where: { businessId: rest.id, status: "Confirmed", start }, _sum: { partySize: true } });
    expect(seats._sum.partySize).toBe(40);
  });
});

describe("a website call to the home repair service", () => {
  it("saves the address and the arrival window", async () => {
    const { callId } = await startCall({ channel: "web", now: NOW, business: "repair" });
    await say(callId, "I need an electrician on Thursday", at(5));
    const r = await say(callId, "64 Willow Lane", at(6));
    expect(r.card).toMatchObject({ service: "Electrical visit", address: "64 Willow Lane", day: "Thu 13 Mar" });
    const w = await say(callId, "the afternoon", at(7));
    expect(w.reply).toMatch(/12 PM to 4 PM/);
    const picked = await say(callId, "yes", at(8));
    expect(picked.card.time).toBe("12 PM–4 PM");
  });
});

describe("limits for a public demo", () => {
  it("counts what one visitor creates in an hour, in the database", async () => {
    const t = zonedToUtc("2031-05-01", 10 * 60, TZ);
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await takeQuota("test:1.2.3.4", 3, t));
    expect(results).toEqual([true, true, true, false]);
    // A new hour starts a new count.
    expect(await takeQuota("test:1.2.3.4", 3, new Date(t.getTime() + 3_600_000))).toBe(true);
  });

  it("refuses a booking once a visitor has made too many this hour", async () => {
    const t = zonedToUtc("2031-05-06", 10 * 60, TZ); // a Tuesday
    for (let i = 0; i < 8; i++) await takeQuota("book:9.9.9.9", 8, t);
    const { callId } = await startCall({ channel: "web", now: t, business: "office" });
    for (const [i, line] of ["A bookkeeping review by video on Thursday at 2", "Ann Lee", "4165550123"].entries()) await say(callId, line, new Date(t.getTime() + i * 1000), { visitor: "9.9.9.9" });
    const r = await say(callId, "yes", new Date(t.getTime() + 9000), { visitor: "9.9.9.9" });
    expect(r.reply).toMatch(/taken the most bookings it can from you for now/);
    expect(r.events).toEqual([]);
  });

  it("only lets the daily reset run with the secret", async () => {
    const req = (auth?: string) => new NextRequest("http://localhost:3900/api/cron/reset-demo", { headers: auth ? { authorization: auth } : {} });
    const before = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      expect((await resetDemo(req("Bearer undefined"))).status).toBe(401);
      expect((await resetDemo(req())).status).toBe(401);
      process.env.CRON_SECRET = "a-long-random-secret";
      expect((await resetDemo(req())).status).toBe(401);
      expect((await resetDemo(req("Bearer wrong"))).status).toBe(401);
    } finally {
      if (before === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = before;
    }
  });
});

describe("the phone line for another business", () => {
  it("answers as the business named in the webhook address, and keeps it on the next turn", async () => {
    const sid = "CAsalon0001";
    const hello = await handlePhone({ CallSid: sid, From: "+14165550199" }, NOW, { business: "salon", action: "/api/phone?b=salon" });
    expect(hello).toContain("Silverleaf Salon and Spa");
    expect(hello).toContain('action="/api/phone?b=salon"');
    const next = await handlePhone({ CallSid: sid, SpeechResult: "Do I need a patch test?" }, at(5), { business: "salon", action: "/api/phone?b=salon" });
    expect(next).toMatch(/patch test/);
    const call = await prisma.call.findUniqueOrThrow({ where: { externalId: sid }, include: { business: true } });
    expect(call.business.slug).toBe("salon");
  });
});
