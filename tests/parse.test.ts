// Pulling dates, times, services, names, phone numbers and references out of speech.
import { describe, expect, it } from "vitest";
import { detectIntent } from "@/lib/desk/intent";
import { findName, findPhone, findRef, findService, formatPhone, parseDate, parseTime, samePhone } from "@/lib/desk/parse";
import { makeCtx } from "./helpers";

const TODAY = "2026-12-23"; // a Wednesday
const services = makeCtx().services;
const exact = (text: string, bare = false) => {
  const t = parseTime(text, { bare });
  return t?.kind === "exact" ? t.minutes : null;
};

describe("dates", () => {
  it("understands relative days", () => {
    expect(parseDate("today please", TODAY)).toBe("2026-12-23");
    expect(parseDate("tomorrow at 5", TODAY)).toBe("2026-12-24");
    expect(parseDate("the day after tomorrow", TODAY)).toBe("2026-12-25");
  });

  it("understands weekday names, this and next", () => {
    expect(parseDate("Friday", TODAY)).toBe("2026-12-25");
    expect(parseDate("this Friday", TODAY)).toBe("2026-12-25");
    expect(parseDate("on Monday", TODAY)).toBe("2026-12-28");
    expect(parseDate("next Monday", TODAY)).toBe("2026-12-28");
    // Said on a Wednesday, "next Thursday" is the Thursday of next week, not tomorrow.
    expect(parseDate("next Thursday", TODAY)).toBe("2026-12-31");
    expect(parseDate("Wednesday", TODAY)).toBe("2026-12-30");
    expect(parseDate("this Wednesday", TODAY)).toBe("2026-12-23");
  });

  it("understands day numbers and month names in several forms", () => {
    expect(parseDate("the 30th", TODAY)).toBe("2026-12-30");
    expect(parseDate("on the 2nd", TODAY)).toBe("2027-01-02");
    expect(parseDate("December 30", TODAY)).toBe("2026-12-30");
    expect(parseDate("dec 30th", TODAY)).toBe("2026-12-30");
    expect(parseDate("the 30th of December", TODAY)).toBe("2026-12-30");
    expect(parseDate("January 5th", TODAY)).toBe("2027-01-05");
    expect(parseDate("30/12", TODAY)).toBe("2026-12-30");
    expect(parseDate("12/30", TODAY)).toBe("2026-12-30");
    expect(parseDate("4/1", TODAY)).toBe("2027-01-04");
  });

  it("returns nothing when no day is said, or the day doesn't exist", () => {
    expect(parseDate("at 5 please", TODAY)).toBeNull();
    expect(parseDate("February 30", TODAY)).toBeNull();
  });
});

describe("times", () => {
  it("reads clock times, with and without AM or PM", () => {
    expect(exact("5pm")).toBe(17 * 60);
    expect(exact("5 p.m.")).toBe(17 * 60);
    expect(exact("at 5")).toBe(17 * 60); // a clinic open 8 to 7 means 5 PM
    expect(exact("at 9")).toBe(9 * 60);
    expect(exact("5:30")).toBe(17 * 60 + 30);
    expect(exact("17:45")).toBe(17 * 60 + 45);
    expect(exact("10 am")).toBe(10 * 60);
    expect(exact("at 7 in the morning")).toBe(7 * 60);
  });

  it("reads times said in words", () => {
    expect(exact("half past four")).toBe(16 * 60 + 30);
    expect(exact("quarter to ten")).toBe(9 * 60 + 45);
    expect(exact("quarter past six")).toBe(18 * 60 + 15);
    expect(exact("five thirty")).toBe(17 * 60 + 30);
    expect(exact("noon")).toBe(12 * 60);
    expect(exact("make it 6")).toBe(18 * 60);
  });

  it("only takes a lone number when the desk just asked for a time", () => {
    expect(exact("5")).toBeNull();
    expect(exact("5", true)).toBe(17 * 60);
    expect(exact("11", true)).toBe(11 * 60);
  });

  it("turns parts of the day into ranges", () => {
    expect(parseTime("in the morning")).toMatchObject({ kind: "range", from: 0, to: 720 });
    expect(parseTime("sometime in the afternoon")).toMatchObject({ kind: "range", from: 720, to: 1020 });
    expect(parseTime("anytime after 3")).toMatchObject({ kind: "range", from: 15 * 60 });
  });

  it("doesn't mistake dates, phone numbers or references for times", () => {
    expect(parseTime("the 30th")).toBeNull();
    expect(parseTime("my number is 416 555 0199", { bare: true })).toBeNull();
    expect(parseTime("LK-4821", { bare: true })).toBeNull();
    expect(parseTime("30/12", { bare: true })).toBeNull();
  });
});

describe("services", () => {
  const name = (t: string) => findService(t, services)?.name ?? null;
  it("matches names and the words callers use", () => {
    expect(name("I'd like a sports massage")).toBe("Sports massage");
    expect(name("can I get a massage")).toBe("Sports massage");
    expect(name("I need to see a physio")).toBe("Physio assessment");
    expect(name("my back pain is terrible")).toBe("Physio assessment");
    expect(name("do you do needles")).toBe("Dry needling");
    expect(name("could we do it over video")).toBe("Online video consult");
    expect(name("a follow-up please")).toBe("Follow-up session");
  });

  it("prefers a named service over a symptom", () => {
    expect(name("a massage for my back pain")).toBe("Sports massage");
    expect(name("I want to book")).toBeNull();
  });
});

describe("names", () => {
  it("finds names in common phrases", () => {
    expect(findName("my name is Priya Shah and my number is 416 555 0199")).toBe("Priya Shah");
    expect(findName("This is Tom calling")).toBe("Tom");
    expect(findName("it's under Priya", true)).toBe("Priya");
  });

  it("takes a bare name only when it was just asked for", () => {
    expect(findName("priya shah", true)).toBe("Priya Shah");
    expect(findName("sure, it's maria lopez", true)).toBe("Maria Lopez");
    expect(findName("priya shah")).toBeNull();
  });

  it("doesn't take ordinary words for names", () => {
    expect(findName("I'm looking to book a massage", true)).toBeNull();
    expect(findName("it's tomorrow", true)).toBeNull();
    expect(findName("yes please", true)).toBeNull();
  });
});

describe("phone numbers and references", () => {
  it("reads phone numbers in many formats", () => {
    expect(findPhone("416-555-0199")).toBe("4165550199");
    expect(findPhone("it's (416) 555 0199")).toBe("4165550199");
    expect(findPhone("+1 416 555 0199")).toBe("14165550199");
    expect(findPhone("four one six five five five zero one nine nine")).toBe("4165550199");
    expect(findPhone("four one six, double five five, oh one nine nine".replace(/,/g, ""))).toBe("4165550199");
    expect(findPhone("tomorrow at 5")).toBeNull();
    expect(formatPhone("14165550199")).toBe("416-555-0199");
    expect(samePhone("+1 (416) 555-0199", "4165550199")).toBe(true);
    expect(samePhone("4165550198", "4165550199")).toBe(false);
  });

  it("reads booking references", () => {
    expect(findRef("cancel LK-4821 please")).toBe("LK-4821");
    expect(findRef("it's lk 4821")).toBe("LK-4821");
    expect(findRef("L K four eight two one")).toBe("LK-4821");
    expect(findRef("4821")).toBeNull();
    expect(findRef("4821", "LK", true)).toBe("LK-4821");
  });
});

describe("intents", () => {
  it("tells apart what callers want", () => {
    expect(detectIntent("I'd like to book a sports massage")).toBe("book");
    expect(detectIntent("Do you have anything free tomorrow?")).toBe("book");
    expect(detectIntent("I need to move my appointment")).toBe("reschedule");
    expect(detectIntent("Can I cancel my booking?")).toBe("cancel");
    expect(detectIntent("What's your cancellation policy?")).toBe("question");
    expect(detectIntent("Do you take insurance?")).toBe("question");
    expect(detectIntent("Is parking available?")).toBe("question");
    expect(detectIntent("Can I speak to a real person?")).toBe("human");
    expect(detectIntent("yes please")).toBe("yes");
    expect(detectIntent("nope")).toBe("no");
    expect(detectIntent("no thanks, that's all")).toBe("goodbye");
    expect(detectIntent("Hello?")).toBe("greeting");
    expect(detectIntent("are you a robot")).toBe("smalltalk");
  });
});
