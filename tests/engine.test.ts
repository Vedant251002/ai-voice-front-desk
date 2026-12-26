// Whole conversations with the front desk, against an in-memory calendar.
// "Now" is Wednesday 23 December 2026, 10:00 in Toronto.
import { describe, expect, it } from "vitest";
import { greetingFor, toSpeech } from "@/lib/desk/engine";
import { outcomeOf, summarize } from "@/lib/desk/summary";
import { toLocal, zonedToUtc } from "@/lib/desk/time";
import { booking, makeCtx, NOW, talk, TZ } from "./helpers";

const local = (d: Date) => toLocal(d, TZ);

describe("booking", () => {
  it("books a full appointment one detail at a time", async () => {
    const r = await talk(["Hi, I'd like to book an appointment", "a sports massage", "Monday", "10am", "my name is Priya Shah", "416 555 0199", "yes", "no thanks"]);
    expect(r.replies[1]).toMatch(/What day/);
    expect(r.replies[2]).toMatch(/What time works for you on Monday, December 28/);
    expect(r.replies[3]).toMatch(/10 AM on Monday, December 28 is free\. Can I take your name/);
    expect(r.replies[5]).toBe("So that's a sports massage, 60 minutes, at 10 AM on Monday, December 28, for Priya Shah, and I'll text 416-555-0199. Shall I book it?");
    expect(r.replies[6]).toMatch(/^You're all booked for 10 AM on Monday, December 28\. Your reference is LK-\d{4}\./);
    const created = r.events.find((e) => e.type === "booking.created");
    expect(created).toMatchObject({ serviceName: "Sports massage", name: "Priya Shah", phone: "4165550199" });
    if (created?.type !== "booking.created") throw new Error("no booking");
    expect(created.start.toISOString()).toBe("2026-12-28T15:00:00.000Z"); // 10 AM in Toronto (UTC-5)
    expect(created.end.getTime() - created.start.getTime()).toBe(60 * 60_000);
    expect(r.state.ended).toBe(true);
    expect(r.ctx.bookings).toHaveLength(1);
  });

  it("takes several details at once and only asks for what's missing", async () => {
    const r = await talk(["Book a sports massage tomorrow at 5", "Priya", "4165550199"]);
    expect(r.replies[0]).toBe("Great, 5 PM tomorrow, Thursday, December 24 is free. Can I take your name, please?");
    expect(r.replies[2]).toMatch(/at 5 PM tomorrow, Thursday, December 24, for Priya.*Shall I book it\?$/);
  });

  it("offers the nearest free times when the time asked for is taken", async () => {
    const ctx = makeCtx({ bookings: [booking("LK-1000", "2026-12-24", "17:00", 60)] });
    const r = await talk(["Book a sports massage tomorrow at 5", "the second one", "Ana Ruiz", "6475551234", "yes"], ctx);
    expect(r.replies[0]).toBe("Sorry, 5 PM tomorrow, Thursday, December 24 is already taken. I have 3:30 PM, 4 PM or 6 PM tomorrow, Thursday, December 24. Would one of those work?");
    expect(r.replies[1]).toMatch(/^Great, 4 PM tomorrow/);
    const created = r.events.find((e) => e.type === "booking.created");
    expect(created && local(created.start as Date).minutes).toBe(16 * 60);
  });

  it("never books two appointments over each other", async () => {
    const ctx = makeCtx();
    await talk(["Book a follow up on Monday at 2pm", "Sam", "4165551111", "yes"], ctx);
    const second = await talk(["I need a sports massage on Monday at 1:30", "the first one"], ctx);
    expect(second.replies[0]).toMatch(/1:30 PM on Monday, December 28 is already taken/);
    expect(second.state.offered.every((s) => s.time + 60 <= 14 * 60 || s.time >= 14 * 60 + 30)).toBe(true);
    expect(ctx.bookings).toHaveLength(1);
  });

  it("refuses closed days and offers the next open day", async () => {
    const r = await talk(["Can I book a massage on Sunday at 11?"]);
    expect(r.replies[0]).toMatch(/^Sorry, we're closed on Sundays\. The nearest free times are .* on Monday, December 28\./);
    expect(r.state.awaiting).toBe("pickAlt");
  });

  it("refuses times that have passed, are too soon, or run past closing", async () => {
    const past = await talk(["Book a massage today at 9am"]);
    expect(past.replies[0]).toMatch(/^Sorry, 9 AM today has already passed\. I have 11 AM/);
    const soon = await talk(["Book dry needling today at 10:30"]);
    expect(soon.replies[0]).toMatch(/^Sorry, 10:30 AM is a little too soon/);
    const late = await talk(["Book a follow up on Monday at 7pm"]);
    expect(late.replies[0]).toMatch(/we close at 7 PM on Monday, December 28, so the latest a follow-up session can start is 6:30 PM/);
  });

  it("offers times inside a part of the day", async () => {
    const r = await talk(["Book a massage on Monday in the afternoon"]);
    expect(r.replies[0]).toMatch(/^In the afternoon on Monday, December 28, I have 12 PM, 2:30 PM or 4:30 PM\. Which would you like\?$/);
  });

  it("handles changes mid-booking", async () => {
    const r = await talk(["Book a physio assessment on the 30th at quarter to ten", "Maria", "905 555 7788", "actually make it 6", "no, Thursday instead", "yes"]);
    expect(r.replies[3]).toMatch(/^No problem\. So that's a physio assessment, 45 minutes, at 6 PM on Wednesday, December 30/);
    expect(r.replies[4]).toMatch(/at 6 PM tomorrow, Thursday, December 24/);
    const created = r.events.find((e) => e.type === "booking.created");
    expect(created && local(created.start as Date)).toMatchObject({ day: "2026-12-24", minutes: 18 * 60 });
  });

  it("answers a question in the middle of a booking, then carries on", async () => {
    const r = await talk(["I want to book a massage on Monday", "Do you take insurance?", "11"]);
    expect(r.replies[1]).toMatch(/^Yes, we take most insurance plans.*Now, what time works for you on Monday, December 28\?$/);
    expect(r.replies[2]).toMatch(/11 AM on Monday, December 28 is free/);
    expect(r.events.filter((e) => e.type === "question.answered")).toHaveLength(1);
  });

  it("uses the caller's own number when they agree", async () => {
    const ctx = makeCtx({ callerPhone: "+14165559876" });
    const r = await talk(["Book a follow up on Friday at 3pm", "Jo Lee", "yes"], ctx);
    expect(r.replies[1]).toBe("Thanks, Jo. Shall I use the number you're calling from, ending in 9876?");
    expect(r.replies[2]).toMatch(/I'll text 416-555-9876\. Shall I book it\?$/);
  });
});

describe("moving and cancelling", () => {
  const withBooking = () => makeCtx({ bookings: [booking("LK-4821", "2026-12-24", "17:00", 60)] });

  it("moves a booking after checking the phone number", async () => {
    const ctx = withBooking();
    const r = await talk(["I need to move my appointment", "LK-4821", "416-555-0199", "Monday at 3", "yes"], ctx);
    expect(r.replies[1]).toMatch(/phone number or the name on the booking/);
    expect(r.replies[2]).toBe("Thanks, Priya. I can see your sports massage at 5 PM tomorrow, Thursday, December 24. What day would you like to move it to?");
    expect(r.replies[3]).toMatch(/move your sports massage from 5 PM tomorrow, Thursday, December 24 to 3 PM on Monday, December 28/);
    expect(r.events).toEqual([expect.objectContaining({ type: "booking.rescheduled", ref: "LK-4821" })]);
    expect(local(ctx.bookings[0].start)).toMatchObject({ day: "2026-12-28", minutes: 15 * 60 });
  });

  it("won't change a booking when the details don't match", async () => {
    const ctx = withBooking();
    const r = await talk(["Cancel booking LK-4821", "905 111 2222", "905 111 3333"], ctx);
    expect(r.replies[1]).toMatch(/doesn't match/);
    expect(r.replies[2]).toMatch(/can't change it over the phone.*call you back/);
    expect(r.events).toHaveLength(0);
    expect(ctx.bookings[0].status).toBe("Confirmed");
    // Nothing about the booking is read out before the caller is checked.
    expect(r.replies.join(" ")).not.toMatch(/sports massage|Priya/);
  });

  it("cancels with the name on the booking and warns about the late fee", async () => {
    const ctx = makeCtx({ bookings: [booking("LK-4821", "2026-12-23", "17:00", 60)] });
    const r = await talk(["cancel booking LK-4821", "it's under Priya", "yes"], ctx);
    expect(r.replies[2]).toMatch(/^Done\. Your sports massage at 5 PM today is cancelled\. As it was less than 24 hours away, a late cancellation fee/);
    expect(ctx.bookings[0].status).toBe("Cancelled");
  });

  it("finds a booking by phone number when the caller doesn't know the reference", async () => {
    const ctx = withBooking();
    const r = await talk(["I want to reschedule", "I don't know it", "4165550199", "Priya", "tomorrow at 10", "yes"], ctx);
    expect(r.replies[3]).toMatch(/^Thanks, Priya\. I can see your sports massage/);
    expect(r.events[0]).toMatchObject({ type: "booking.rescheduled", ref: "LK-4821" });
  });

  it("checks the new time is free and ignores the booking being moved", async () => {
    const ctx = makeCtx({ bookings: [booking("LK-4821", "2026-12-28", "09:00", 60), booking("LK-2000", "2026-12-28", "11:00", 60, { phone: "6470000000", name: "Tom" })] });
    const taken = await talk(["move LK 4 8 2 1 to Monday at 11", "Priya Shah"], ctx);
    expect(taken.replies[1]).toMatch(/11 AM on Monday, December 28 is already taken\. I have 10 AM, 12 PM or 12:30 PM/);
    // Overlapping its own current time is fine.
    const own = await talk(["move LK-4821 to Monday at 9:30", "4165550199", "yes"], ctx);
    expect(own.replies[1]).toMatch(/to 9:30 AM on Monday, December 28\. Shall I go ahead\?$/);
    expect(local(ctx.bookings[0].start).minutes).toBe(9 * 60 + 30);
  });
});

describe("messages, questions and the unexpected", () => {
  it("takes a call-back request", async () => {
    const r = await talk(["Can I speak to someone about my invoice?", "Dana White", "4165553344"]);
    expect(r.replies[0]).toMatch(/I'll take a message.*Can I take your name\?$/);
    expect(r.replies[2]).toMatch(/^Thanks, Dana\. I've asked the team to call you back on 416-555-3344\./);
    expect(r.events).toEqual([{ type: "callback.requested", name: "Dana White", phone: "4165553344", reason: "my invoice" }]);
  });

  it("offers a call-back after two misunderstandings", async () => {
    const r = await talk(["asdf qwer", "zzzz", "yes", "Kim", "4165551234", "my claim form"]);
    expect(r.replies[0]).toMatch(/^Sorry, I didn't quite catch that/);
    expect(r.replies[1]).toBe("I'm sorry, I'm having trouble understanding. Would you like someone from the team to call you back?");
    expect(r.events).toEqual([expect.objectContaining({ type: "callback.requested", name: "Kim", reason: "my claim form" })]);
  });

  it("answers from the clinic's pages, prices and hours", async () => {
    const r = await talk(["Is there parking?", "How much is dry needling?", "no thanks"]);
    expect(r.replies[0]).toMatch(/^Free parking is available behind the building/);
    expect(r.replies[1]).toBe("Dry needling is 30 minutes and costs $55. Would you like me to book one for you?");
    const hours = await talk(["Are you open on Saturday?"]);
    expect(hours.replies[0]).toMatch(/^On Saturday, December 26, we're open 9 AM to 1 PM\./);
    const unknown = await talk(["Do you sell protein shakes?"]);
    expect(unknown.replies[0]).toMatch(/not sure about that one.*take a message/);
  });

  it("says goodbye and ends the call", async () => {
    const r = await talk(["Book a massage", "actually never mind", "bye"]);
    expect(r.replies[1]).toMatch(/^No problem, I've left everything as it was/);
    expect(r.replies[2]).toMatch(/Thanks for calling Lakeside Physio and Sports Clinic/);
    expect(r.state.ended).toBe(true);
  });

  it("writes a plain-English summary and outcome", async () => {
    const r = await talk(["Is there parking?", "Okay, book a sports massage on Monday at 5pm", "Priya Shah", "4165550199", "yes", "no"]);
    expect(outcomeOf(r.events)).toBe("Booked");
    expect(summarize(r.events, { callerName: "Priya Shah", tz: TZ })).toBe("Priya booked a Sports massage for Mon 28 Dec at 5 PM. Asked about parking.");
    expect(summarize([], { tz: TZ })).toBe("The caller hung up without making a request.");
  });

  it("speaks numbers digit by digit and greets by time of day", () => {
    expect(toSpeech("Your reference is LK-4821. I'll text 416-555-0199.")).toBe("Your reference is L K, 4 8 2 1. I'll text 4 1 6, 5 5 5, 0 1 9 9.");
    expect(greetingFor(makeCtx())).toMatch(/^Good morning, thanks for calling/);
    expect(greetingFor(makeCtx({ now: zonedToUtc("2026-12-23", 20 * 60, TZ) }))).toMatch(/^Good evening/);
    expect(NOW.toISOString()).toBe("2026-12-23T15:00:00.000Z");
  });
});
