// Website calls saved in the database: bookings, call-backs, and no double booking between callers.
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { overview } from "@/lib/desk/stats";
import { endCall, say, startCall } from "@/lib/desk/store";
import { toLocal, zonedToUtc } from "@/lib/desk/time";

const NOW = zonedToUtc("2031-03-11", 9 * 60, "America/Toronto"); // a Tuesday morning
const at = (s: number) => new Date(NOW.getTime() + s * 1000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("website calls", () => {
  it("saves the booking and fills the booking card as the caller talks", async () => {
    const { callId, reply } = await startCall({ channel: "web", now: NOW });
    expect(reply).toMatch(/Lakeside Physio and Sports Clinic/);
    const first = await say(callId, "Book a physio assessment on Thursday at 11", at(5));
    expect(first.card).toMatchObject({ status: "collecting", service: "Physio assessment", minutes: 45, price: 80, day: "Thu 13 Mar", time: "11 AM" });
    await say(callId, "Jamie Rivera", at(10));
    const third = await say(callId, "647 555 0123", at(15));
    expect(third.card).toMatchObject({ name: "Jamie Rivera", phone: "647-555-0123" });
    const done = await say(callId, "yes", at(20));
    expect(done.card).toMatchObject({ status: "confirmed", ref: expect.stringMatching(/^LK-\d{4}$/) });
    expect(done.messages[0].body).toContain("you're booked for a Physio assessment on Thu 13 Mar at 11 AM");
    expect(done.speech).toMatch(/L K, \d \d \d \d/);
    await endCall(callId, at(30));
    const call = await prisma.call.findUniqueOrThrow({ where: { id: callId }, include: { bookings: true } });
    expect(call).toMatchObject({ outcome: "Booked", callerName: "Jamie Rivera", callerPhone: "647-555-0123", channel: "web" });
    expect(toLocal(call.bookings[0].start, "America/Toronto")).toMatchObject({ day: "2031-03-13", minutes: 11 * 60 });
  });

  it("lets only one caller take a time, even when both were offered it", async () => {
    const a = await startCall({ channel: "web", now: NOW });
    const b = await startCall({ channel: "web", now: NOW });
    for (const [i, line] of ["Book a sports massage on Friday at 3pm", "Lee Park", "4165550001"].entries()) await say(a.callId, line, at(40 + i));
    for (const [i, line] of ["Book a sports massage on Friday at 3pm", "Kim Wu", "4165550002"].entries()) await say(b.callId, line, at(40 + i));
    const first = await say(a.callId, "yes", at(50));
    expect(first.card.status).toBe("confirmed");
    const second = await say(b.callId, "yes", at(51));
    expect(second.card.status).not.toBe("confirmed");
    expect(second.reply).toMatch(/taken/);
    const friday = await prisma.booking.findMany({ where: { start: zonedToUtc("2031-03-14", 15 * 60, "America/Toronto"), status: "Confirmed" } });
    expect(friday).toHaveLength(1);
    expect(friday[0].name).toBe("Lee Park");
  });

  it("records call-back requests and refuses ended calls", async () => {
    const { callId } = await startCall({ channel: "web", now: NOW });
    await say(callId, "Could someone call me back about my claim form?", at(60));
    await say(callId, "Robin Ash", at(61));
    const r = await say(callId, "905-555-0177", at(62));
    expect(r.reply).toMatch(/asked the team to call you back on 905-555-0177/);
    const end = await say(callId, "no thanks", at(63));
    expect(end.ended).toBe(true);
    await expect(say(callId, "hello?", at(64))).rejects.toThrow("That call has ended.");
    const cb = await prisma.callback.findFirstOrThrow({ where: { callId } });
    expect(cb).toMatchObject({ name: "Robin Ash", phone: "905-555-0177", reason: "my claim form", status: "Waiting" });
  });
});

describe("overview figures", () => {
  it("counts calls, bookings, questions and after-hours calls", () => {
    const now = zonedToUtc("2031-03-11", 12 * 60, "America/Toronto");
    const ev = (types: string[]) => JSON.stringify(types.map((type) => ({ type })));
    const rows = [
      { startedAt: zonedToUtc("2031-03-11", 9 * 60, "America/Toronto"), endedAt: zonedToUtc("2031-03-11", 9 * 60 + 2, "America/Toronto"), outcome: "Booked", afterHours: false, events: ev(["booking.created", "question.answered"]) },
      { startedAt: zonedToUtc("2031-03-10", 21 * 60, "America/Toronto"), endedAt: zonedToUtc("2031-03-10", 21 * 60 + 1, "America/Toronto"), outcome: "Answered", afterHours: true, events: ev(["question.answered"]) },
      { startedAt: zonedToUtc("2031-02-20", 10 * 60, "America/Toronto"), endedAt: null, outcome: "Hung up", afterHours: false, events: "[]" },
    ];
    const s = overview(rows, now, "America/Toronto");
    expect(s).toMatchObject({ callsToday: 1, callsWeek: 2, bookingsWeek: 1, questionsWeek: 2, afterHoursWeek: 1, avgSeconds: 90, minutesSavedWeek: 2 * 4 + 2 });
    expect(s.byHour[9]).toBe(1);
    expect(s.byHour[21]).toBe(1);
    expect(s.outcomes).toMatchObject({ Booked: 1, Answered: 1, "Hung up": 1 });
  });
});
