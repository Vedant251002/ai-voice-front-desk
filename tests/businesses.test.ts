// Whole conversations with the desk for each kind of business, against an
// in-memory calendar. "Now" is Wednesday 23 December 2026, 10:00 in Toronto.
import { describe, expect, it } from "vitest";
import { confirmationText } from "@/lib/desk/confirm";
import { addressIn, choiceIn, partyIn } from "@/lib/desk/parse";
import { ANY_WORDS, cardFields, profileFor } from "@/lib/desk/profiles";
import { summarize } from "@/lib/desk/summary";
import { toLocal, zonedToUtc } from "@/lib/desk/time";
import type { DeskEvent } from "@/lib/desk/types";
import { booking, makeCtxFor, talk, TZ } from "./helpers";

const local = (d: Date) => toLocal(d, TZ);
const created = (events: DeskEvent[]) => {
  const e = events.find((x) => x.type === "booking.created");
  if (e?.type !== "booking.created") throw new Error("nothing was booked");
  return e;
};

// ---------------------------------------------------------------- parsing

describe("party sizes, addresses and choices", () => {
  it("reads how many guests a table is for", () => {
    expect(partyIn("a table for four on Saturday at 7")?.n).toBe(4);
    expect(partyIn("six people tonight")?.n).toBe(6);
    expect(partyIn("party of 8")?.n).toBe(8);
    expect(partyIn("2 adults and 3 kids")?.n).toBe(5);
    expect(partyIn("just me")?.n).toBe(1);
    expect(partyIn("me and my wife")?.n).toBe(2);
    expect(partyIn("we'll be 5")?.n).toBe(5);
    // A bare number only counts when the desk has just asked.
    expect(partyIn("4")).toBeNull();
    expect(partyIn("4", true)?.n).toBe(4);
    // ...and not when it's clearly a time.
    expect(partyIn("tonight at 7", true)).toBeNull();
    // The number is taken out, so it isn't read as a time too.
    expect(partyIn("a table for 4 at 7pm")?.rest).not.toMatch(/\b4\b/);
  });

  it("reads street addresses, said with words or digits", () => {
    expect(addressIn("my tap is leaking at 42 Maple Avenue")?.address).toBe("42 Maple Avenue");
    expect(addressIn("233 queen street east, unit 4")?.address).toBe("233 Queen Street East, Unit 4");
    expect(addressIn("it's forty two maple avenue please", true)?.address).toBe("42 Maple Avenue");
    expect(addressIn("15 oak drive tomorrow morning")).toMatchObject({ address: "15 Oak Drive", rest: "tomorrow morning" });
    // Without a street word, only an answer to "what's the address?" counts.
    expect(addressIn("88 Lakeview", false)).toBeNull();
    expect(addressIn("88 Lakeview", true)?.address).toBe("88 Lakeview");
    expect(addressIn("I'm in North York", true)).toBeNull();
  });

  it("reads a stylist, a seating area or a meeting type", () => {
    const stylist = profileFor("salon").rules.choices[0];
    expect(choiceIn("a haircut with Maya on Friday", stylist, false, ANY_WORDS)).toBe("Maya");
    // A caller called Maya isn't asking for the stylist Maya.
    expect(choiceIn("Maya Patel", stylist, false, ANY_WORDS)).toBeNull();
    expect(choiceIn("anyone is fine", stylist, true, ANY_WORDS)).toBe("Any stylist");
    const seating = profileFor("restaurant").rules.choices[0];
    expect(choiceIn("a window table please", seating, false, ANY_WORDS)).toBe("Window");
    expect(choiceIn("no preference", seating, true, ANY_WORDS)).toBe("No preference");
    const mode = profileFor("office").rules.choices[0];
    expect(choiceIn("can we do it over zoom", mode, false, ANY_WORDS)).toBe("Video call");
    expect(choiceIn("in person please", mode, true, ANY_WORDS)).toBe("In person");
  });

  it("gives each kind of business its own booking card", () => {
    const keys = (k: string) => cardFields(profileFor(k).rules).map((f) => f.key);
    expect(keys("clinic")).toEqual(["service", "day", "time", "name", "phone"]);
    expect(keys("restaurant")).toEqual(["party", "day", "time", "extras.seating", "name", "phone"]);
    expect(keys("repair")).toEqual(["service", "address", "day", "time", "extras.priority", "name", "phone"]);
    expect(keys("salon")).toEqual(["service", "extras.stylist", "day", "time", "name", "phone"]);
    expect(keys("office")).toEqual(["service", "extras.mode", "day", "time", "name", "phone"]);
  });
});

// ---------------------------------------------------------------- restaurant

describe("restaurant", () => {
  const table = (ref: string, day: string, time: string, party: number, extra = {}) => booking(ref, day, time, 90, { serviceName: "Table", partySize: party, details: {}, ...extra });

  it("books a table one detail at a time: guests, day, time, seating", async () => {
    const r = await talk(["I'd like to book a table", "4", "Saturday at 7", "window please", "Ana Ruiz", "6475551234", "yes"], makeCtxFor("restaurant"));
    expect(r.replies[0]).toBe("How many people is the table for?");
    expect(r.replies[1]).toBe("What day would suit you?");
    expect(r.replies[2]).toMatch(/^Great, 7 PM on Saturday, December 26 is free\. Do you have a seating preference\?/);
    expect(r.replies[5]).toBe("So that's a table for 4, at 7 PM on Saturday, December 26, window seating, for Ana Ruiz, and I'll text 647-555-1234. Shall I book it?");
    expect(r.replies[6]).toMatch(/^You're all booked for 7 PM on Saturday, December 26\. Your reference is CF-\d{4}\./);
    const e = created(r.events);
    expect(e).toMatchObject({ serviceName: "Table", partySize: 4, details: { seating: "Window" } });
    expect(local(e.start)).toMatchObject({ day: "2026-12-26", minutes: 19 * 60 });
    expect(e.end.getTime() - e.start.getTime()).toBe(90 * 60_000);
    expect(confirmationText("created", e, TZ, "The Copper Fig", "416-555-0160", profileFor("restaurant").rules)).toMatch(/^The Copper Fig: you're booked for a table for 4 \(window seating\) on Sat 26 Dec at 7 PM\. Ref CF-\d{4}\./);
    expect(summarize(r.events, { callerName: "Ana Ruiz", tz: TZ, rules: profileFor("restaurant").rules })).toBe("Ana booked a table for 4 (window seating) for Sat 26 Dec at 7 PM.");
  });

  it("takes guests, day and time in one go, and hears 'for 4' as guests when a time is also said", async () => {
    const r = await talk(["Book for 4 at 8pm tomorrow", "no preference", "Sam", "4165550000", "yes"], makeCtxFor("restaurant"));
    expect(r.replies[0]).toMatch(/^Great, 8 PM tomorrow, Thursday, December 24 is free\./);
    expect(r.replies[3]).toBe("So that's a table for 4, at 8 PM tomorrow, Thursday, December 24, for Sam, and I'll text 416-555-0000. Shall I book it?");
    expect(created(r.events).partySize).toBe(4);
  });

  it("checks the seats free at a time and offers other times when the room is full", async () => {
    // 38 of 40 seats are taken around 7 PM on Saturday.
    const ctx = makeCtxFor("restaurant", { bookings: [table("CF-1001", "2026-12-26", "18:30", 10, { phone: "4160000001" }), table("CF-1002", "2026-12-26", "19:00", 10, { phone: "4160000002" }), table("CF-1003", "2026-12-26", "19:00", 10, { phone: "4160000003" }), table("CF-1004", "2026-12-26", "19:30", 8, { phone: "4160000004" })] });
    const full = await talk(["A table for 4 on Saturday at 7"], ctx);
    // 6 PM and 8 PM overlap fewer of the big tables, so four more guests fit then.
    expect(full.replies[0]).toBe("Sorry, we don't have a table for 4 at 7 PM on Saturday, December 26. I have 6 PM, 8 PM or 8:30 PM on Saturday, December 26. Would one of those work?");
    expect(full.state.offered.map((s) => s.time)).not.toContain(19 * 60);
    // Two guests still fit.
    const two = await talk(["A table for 2 on Saturday at 7"], ctx);
    expect(two.replies[0]).toMatch(/^Great, 7 PM on Saturday, December 26 is free\./);
  });

  it("keeps the offered times when the caller gives a seating preference while choosing", async () => {
    const ctx = makeCtxFor("restaurant", { bookings: [table("CF-1001", "2026-12-26", "18:30", 10, { phone: "4160000001" }), table("CF-1002", "2026-12-26", "19:00", 10, { phone: "4160000002" }), table("CF-1003", "2026-12-26", "19:00", 10, { phone: "4160000003" }), table("CF-1004", "2026-12-26", "19:30", 8, { phone: "4160000004" })] });
    const r = await talk(["A table for 4 on Saturday at 7", "window please", "8 PM works"], ctx);
    expect(r.replies[1]).toBe("Noted. Would 6 PM, 8 PM or 8:30 PM on Saturday, December 26 work for you?");
    expect(r.replies[2]).toBe("Lovely. Can I take your name, please?");
    expect(r.state.draft).toMatchObject({ time: 20 * 60, extras: { seating: "Window" } });
  });

  it("passes large groups to the events team", async () => {
    const r = await talk(["A table for 14 on Friday", "yes", "Ben Cole", "4165550000"], makeCtxFor("restaurant"));
    expect(r.replies[0]).toMatch(/^For groups of more than 10, our events team arranges the booking personally.* Would you like them to call you back\?$/);
    expect(r.events).toEqual([{ type: "callback.requested", name: "Ben Cole", phone: "4165550000", reason: "a booking for a group of 14" }]);
  });

  it("answers menu questions from its own pages", async () => {
    const r = await talk(["Do you have vegan options?", "Can I bring my own wine?"], makeCtxFor("restaurant"));
    expect(r.replies[0]).toMatch(/vegetarian, vegan and gluten-free dishes/);
    expect(r.replies[1]).toMatch(/corkage fee of \$25 per bottle/);
  });

  it("moves a reservation and keeps the party size, then cancels one", async () => {
    const ctx = makeCtxFor("restaurant", { bookings: [table("CF-4821", "2026-12-24", "19:00", 4, { details: { seating: "Bar" } })] });
    const moved = await talk(["I need to move my reservation", "CF-4821", "4165550199", "Saturday at 8", "yes"], ctx);
    expect(moved.replies[2]).toBe("Thanks, Priya. I can see your table for 4 at 7 PM tomorrow, Thursday, December 24. What day would you like to move it to?");
    expect(moved.replies[4]).toMatch(/^All done\. Your table for 4 is now at 8 PM on Saturday, December 26/);
    expect(ctx.bookings[0]).toMatchObject({ partySize: 4, details: { seating: "Bar" } });
    const cancelled = await talk(["Cancel booking CF-4821", "it's Priya", "yes"], ctx);
    expect(cancelled.replies[2]).toMatch(/^Done\. Your table for 4 at 8 PM on Saturday, December 26 is cancelled\./);
    expect(ctx.bookings[0].status).toBe("Cancelled");
  });
});

// ---------------------------------------------------------------- salon

describe("salon and spa", () => {
  const appt = (ref: string, day: string, time: string, minutes: number, stylist: string) => booking(ref, day, time, minutes, { serviceName: "Haircut and style", phone: `416000${ref.slice(-4)}`, details: { stylist } });

  it("books with the stylist the caller asks for", async () => {
    const r = await talk(["Book a haircut with Maya on Friday at 2", "Kim Lee", "4165551212", "yes"], makeCtxFor("salon"));
    expect(r.replies[2]).toBe("So that's a haircut and style, 60 minutes, with Maya, at 2 PM on Friday, December 25, for Kim Lee, and I'll text 416-555-1212. Shall I book it?");
    expect(r.replies[3]).toMatch(/^You're all booked with Maya for 2 PM on Friday, December 25\. Your reference is SL-\d{4}\./);
    expect(created(r.events).details).toEqual({ stylist: "Maya" });
  });

  it("offers the stylist's own free times when they're busy, and anyone free otherwise", async () => {
    const ctx = makeCtxFor("salon", { bookings: [appt("SL-1001", "2026-12-25", "14:00", 60, "Maya")] });
    const busy = await talk(["Book a haircut with Maya on Friday at 2"], ctx);
    expect(busy.replies[0]).toMatch(/^Sorry, Maya is already booked at 2 PM on Friday, December 25\. I have .*\. Would one of those work\?$/);
    expect(busy.state.offered.every((s) => s.time + 60 <= 14 * 60 || s.time >= 15 * 60)).toBe(true);
    // With no preference, 2 PM is still free with another stylist.
    const any = await talk(["I'd like a haircut on Friday at 2", "anyone is fine", "Lee", "4165550101", "yes"], ctx);
    expect(any.replies[1]).toMatch(/^Great, 2 PM on Friday, December 25 is free\./);
    expect(created(any.events).details?.stylist).toBe("Jordan");
    expect(any.replies[4]).toMatch(/^You're all booked with Jordan for 2 PM/);
  });

  it("asks about a stylist when none is named, and counts a time as full only when every stylist is busy", async () => {
    const ctx = makeCtxFor("salon", { bookings: [appt("SL-1001", "2026-12-25", "14:00", 60, "Maya"), appt("SL-1002", "2026-12-25", "14:00", 60, "Jordan"), appt("SL-1003", "2026-12-25", "13:30", 90, "Elena")] });
    const r = await talk(["I need a haircut on Friday", "no preference", "2pm"], ctx);
    expect(r.replies[0]).toBe("Do you have a favourite stylist? We have Maya, Jordan and Elena, or anyone is fine.");
    expect(r.replies[2]).toMatch(/^Sorry, 2 PM on Friday, December 25 is already taken\./);
  });

  it("answers questions about patch tests and parking", async () => {
    const r = await talk(["Do I need a patch test?", "Is there parking nearby?"], makeCtxFor("salon"));
    expect(r.replies[0]).toMatch(/patch test at least 48 hours before/);
    expect(r.replies[1]).toMatch(/Green P car park on Church Street/);
  });

  it("moves an appointment and keeps the stylist", async () => {
    const ctx = makeCtxFor("salon", { bookings: [appt("SL-4821", "2026-12-24", "11:00", 60, "Elena")] });
    const r = await talk(["Can I reschedule SL-4821 to Saturday at 10?", "4160004821", "yes"], ctx);
    expect(r.replies[1]).toMatch(/move your haircut and style from 11 AM tomorrow, Thursday, December 24 to 10 AM on Saturday, December 26\. Shall I go ahead\?$/);
    expect(ctx.bookings[0].details).toEqual({ stylist: "Elena" });
    expect(local(ctx.bookings[0].start)).toMatchObject({ day: "2026-12-26", minutes: 10 * 60 });
  });
});

// ---------------------------------------------------------------- home repair

describe("home repair", () => {
  const visit = (ref: string, day: string, from: string, extra = {}) => booking(ref, day, from, 240, { serviceName: "Plumbing visit", phone: `416000${ref.slice(-4)}`, details: { address: "1 Test Road" }, ...extra });

  it("books a job, an address and an arrival window", async () => {
    const r = await talk(["My kitchen tap is leaking, can someone come Monday?", "42 Maple Avenue", "morning", "yes", "Sam Hill", "4165559999", "yes"], makeCtxFor("repair"));
    expect(r.replies[0]).toBe("What's the address for the visit?");
    expect(r.replies[1]).toBe("Which arrival window suits you on Monday, December 28? I have 8 AM to 12 PM or 12 PM to 4 PM free.");
    expect(r.replies[2]).toBe("In the morning on Monday, December 28, I have 8 AM to 12 PM. Would that work?");
    expect(r.replies[3]).toMatch(/^Great, the 8 AM to 12 PM window on Monday, December 28 is free\./);
    expect(r.replies[5]).toBe("So that's a plumbing visit at 42 Maple Avenue, in the 8 AM to 12 PM window on Monday, December 28, for Sam Hill, and I'll text 416-555-9999. Shall I book it?");
    const e = created(r.events);
    expect(e).toMatchObject({ serviceName: "Plumbing visit", details: { address: "42 Maple Avenue" } });
    expect(local(e.start)).toMatchObject({ day: "2026-12-28", minutes: 8 * 60 });
    expect(local(e.end).minutes).toBe(12 * 60);
    expect(confirmationText("created", e, TZ, "Keystone Home Repair", "", profileFor("repair").rules)).toMatch(/^Keystone Home Repair: you're booked for a Plumbing visit at 42 Maple Avenue on Mon 28 Dec, arriving 8 AM–12 PM\. Ref KH-\d{4}\.$/);
  });

  it("treats a clock time as the window it falls in", async () => {
    const r = await talk(["I need an electrician on Tuesday at 2pm", "18 Birch Crescent"], makeCtxFor("repair"));
    expect(r.replies[1]).toMatch(/^Great, the 12 PM to 4 PM window on Tuesday, December 29 is free\./);
  });

  it("offers other windows when one is full", async () => {
    const full = ["KH-1001", "KH-1002", "KH-1003", "KH-1004"].map((ref) => visit(ref, "2026-12-28", "08:00"));
    const r = await talk(["A plumber on Monday please", "7 Elm Street", "8 to 12"], makeCtxFor("repair", { bookings: full }));
    expect(r.replies[2]).toMatch(/^Sorry, the 8 AM to 12 PM window on Monday, December 28 is fully booked\. I have 12 PM to 4 PM on Monday, December 28/);
  });

  it("books emergencies into the first free window, with the call-out fee and an extra place", async () => {
    const full = ["KH-1001", "KH-1002", "KH-1003", "KH-1004"].map((ref) => visit(ref, "2026-12-23", "12:00"));
    const r = await talk(["I have a burst pipe, it's an emergency", "18 Birch Crescent", "yes", "Jo", "4165551111", "yes"], makeCtxFor("repair", { bookings: full }));
    expect(r.replies[0]).toBe("I'm sorry to hear that. I'll book it as an emergency call-out, which is $149, and find you the first free window. What's the address for the visit?");
    // Today's afternoon window is full, but an emergency gets one more place in it.
    expect(r.replies[1]).toBe("The earliest I have today is 12 PM to 4 PM. Would that work?");
    expect(r.replies[4]).toMatch(/^So that's an emergency plumbing visit at 18 Birch Crescent, in the 12 PM to 4 PM window today, with the \$149 emergency call-out fee/);
    expect(created(r.events).details).toEqual({ priority: "Emergency call-out", address: "18 Birch Crescent" });
  });

  it("keeps the day of the offered windows when the caller then says 'the afternoon'", async () => {
    const full = ["KH-1001", "KH-1002", "KH-1003", "KH-1004", "KH-1005", "KH-1006", "KH-1007", "KH-1008"].map((ref, i) => visit(ref, "2026-12-28", i < 4 ? "08:00" : "12:00"));
    const r = await talk(["A plumber on Monday please", "7 Elm Street", "the afternoon"], makeCtxFor("repair", { bookings: full }));
    expect(r.replies[1]).toMatch(/^Sorry, Monday, December 28 is fully booked\. The next free times are 8 AM to 12 PM or 12 PM to 4 PM on Tuesday, December 29\./);
    expect(r.replies[2]).toBe("In the afternoon on Tuesday, December 29, I have 12 PM to 4 PM. Would that work?");
  });

  it("gives gas safety advice straight away", async () => {
    const r = await talk(["I can smell gas in the kitchen"], makeCtxFor("repair"));
    expect(r.replies[0]).toMatch(/^If you smell gas, please leave the building now and call your gas company's emergency line or 911\./);
    expect(r.events).toEqual([expect.objectContaining({ type: "question.answered", topic: "Safety" })]);
  });

  it("answers questions and cancels a visit with a short-notice warning", async () => {
    const q = await talk(["How much is the call-out fee?", "Do you cover Scarborough?"], makeCtxFor("repair"));
    expect(q.replies[0]).toMatch(/call-out fee is \$89 for plumbing/);
    expect(q.replies[1]).toMatch(/Scarborough/);
    const ctx = makeCtxFor("repair", { now: zonedToUtc("2026-12-23", 10 * 60 + 30, TZ), bookings: [visit("KH-4821", "2026-12-23", "12:00")] });
    const c = await talk(["Cancel booking KH-4821", "4160004821", "yes"], ctx);
    expect(c.replies[2]).toMatch(/^Done\. Your plumbing visit in the 12 PM to 4 PM window today is cancelled\. As it's less than 2 hours before your window, a \$49 fee may apply/);
  });
});

// ---------------------------------------------------------------- professional office

describe("professional office", () => {
  it("books a consultation by video", async () => {
    const r = await talk(["Book a tax return consultation by video on Tuesday at 10", "Lee Park", "4165550001", "yes"], makeCtxFor("office"));
    expect(r.replies[2]).toBe("So that's a personal tax return, 45 minutes, by video call, at 10 AM on Tuesday, December 29, for Lee Park, and I'll text 416-555-0001. Shall I book it?");
    expect(created(r.events)).toMatchObject({ serviceName: "Personal tax return", details: { mode: "Video call" } });
  });

  it("asks whether to meet in person or by video", async () => {
    const r = await talk(["I need help with my taxes", "in person", "Monday", "2pm"], makeCtxFor("office"));
    expect(r.replies[0]).toBe("Would you like to meet in person at our office, or by video call?");
    expect(r.replies[1]).toBe("What day would suit you?");
    expect(r.replies[3]).toMatch(/^Great, 2 PM on Monday, December 28 is free\./);
  });

  it("never double-books an adviser and keeps two hours' notice", async () => {
    const ctx = makeCtxFor("office", { bookings: [booking("HA-1000", "2026-12-28", "14:00", 60, { serviceName: "Small business consultation" })] });
    const r = await talk(["A bookkeeping review in person on Monday at 2:30"], ctx);
    expect(r.replies[0]).toMatch(/^Sorry, 2:30 PM on Monday, December 28 is already taken\./);
    const soon = await talk(["A free intro call by video today at 11"], makeCtxFor("office"));
    expect(soon.replies[0]).toMatch(/^Sorry, 11 AM is a little too soon for us to fit you in\./);
  });

  it("answers fee and document questions", async () => {
    const r = await talk(["How much is a free intro call?", "no", "What should I bring for my taxes?"], makeCtxFor("office"));
    expect(r.replies[0]).toBe("A free intro call is 15 minutes and is free of charge. Would you like me to book one for you?");
    expect(r.replies[2]).toMatch(/^For a personal tax return, please bring your T4/);
  });

  it("warns that a late cancellation may still be charged", async () => {
    const ctx = makeCtxFor("office", { bookings: [booking("HA-4821", "2026-12-23", "15:00", 45, { serviceName: "Personal tax return", details: { mode: "Video call" } })] });
    const r = await talk(["I can't make it to my consultation, can I cancel?", "HA-4821", "4165550199", "yes"], ctx);
    expect(r.replies[3]).toMatch(/^Done\. Your personal tax return at 3 PM today is cancelled\. As it was less than 24 hours away, the consultation fee may still be charged\./);
  });
});
