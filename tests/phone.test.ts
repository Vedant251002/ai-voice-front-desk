// The phone line: TwiML replies, signatures and whole calls through /api/phone.
import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/phone/route";
import { prisma } from "@/lib/db";
import { handlePhone } from "@/lib/desk/phone";
import { escapeXml, twilioSignature, twiml, validTwilioSignature } from "@/lib/desk/twilio";
import { zonedToUtc } from "@/lib/desk/time";

// Tuesday 4 March 2031, 10:00 in Toronto: well clear of the demo data's dates.
const NOW = zonedToUtc("2031-03-04", 10 * 60, "America/Toronto");
const later = (s: number) => new Date(NOW.getTime() + s * 1000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("TwiML", () => {
  it("speaks, then listens for speech and posts back", () => {
    expect(twiml("Hello")).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna-Neural">Hello</Say><Gather input="speech" action="/api/phone" method="POST" speechTimeout="auto" language="en-US" actionOnEmptyResult="true"/></Response>',
    );
    expect(twiml("Bye", { hangup: true })).toMatch(/<Say[^>]*>Bye<\/Say><Hangup\/><\/Response>$/);
  });

  it("escapes text so it can't break the XML", () => {
    expect(escapeXml(`Tom & Jerry's <b>"quote"</b>`)).toBe("Tom &amp; Jerry&apos;s &lt;b&gt;&quot;quote&quot;&lt;/b&gt;");
    const out = twiml("A & B < C");
    expect(out).toContain("A &amp; B &lt; C");
    expect(out).not.toMatch(/A & B/);
  });
});

describe("Twilio signatures", () => {
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };

  it("matches Twilio's published example", () => {
    expect(twilioSignature("12345", url, params)).toBe("0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
    expect(validTwilioSignature("12345", "0/KCTR6DLpKmkAf8muzZqo1nDgQ=", url, params)).toBe(true);
  });

  it("rejects a wrong or missing signature, or changed fields", () => {
    expect(validTwilioSignature("12345", "bad", url, params)).toBe(false);
    expect(validTwilioSignature("12345", null, url, params)).toBe(false);
    expect(validTwilioSignature("12345", "0/KCTR6DLpKmkAf8muzZqo1nDgQ=", url, { ...params, Digits: "9999" })).toBe(false);
  });

  it("the webhook refuses unsigned requests when a token is set", async () => {
    process.env.TWILIO_AUTH_TOKEN = "secret-token";
    process.env.PUBLIC_URL = "https://desk.example.com";
    try {
      const body = new URLSearchParams({ CallSid: "CAsig1", From: "+14165550101" });
      const bad = await POST(new NextRequest("http://localhost:3900/api/phone", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } }));
      expect(bad.status).toBe(403);
      const sig = twilioSignature("secret-token", "https://desk.example.com/api/phone", { CallSid: "CAsig1", From: "+14165550101" });
      const good = await POST(new NextRequest("http://localhost:3900/api/phone", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig } }));
      expect(good.status).toBe(200);
      expect(good.headers.get("content-type")).toContain("text/xml");
      expect(await good.text()).toContain("<Gather");
    } finally {
      process.env.TWILIO_AUTH_TOKEN = "";
      process.env.PUBLIC_URL = "";
    }
  });
});

describe("a phone call from start to finish", () => {
  it("greets, books with the caller's own number, texts a confirmation and ends", async () => {
    const sid = "CAtest0001";
    const from = "+14165550142";
    const say = (SpeechResult: string, s: number) => handlePhone({ CallSid: sid, From: from, SpeechResult }, later(s));

    const hello = await handlePhone({ CallSid: sid, From: from, CallStatus: "ringing" }, NOW);
    expect(hello).toMatch(/<Say[^>]*>.*How can I help you today\?<\/Say><Gather input="speech"/);

    expect(await say("I'd like to book a sports massage tomorrow at 2pm", 10)).toContain("2 PM tomorrow, Wednesday, March 5 is free");
    expect(await say("It's Alex Morgan", 20)).toContain("Shall I use the number you&apos;re calling from, ending in 0 1 4 2?");
    const confirm = await say("yes", 30);
    expect(confirm).toContain("for Alex Morgan, and I&apos;ll text 4 1 6, 5 5 5, 0 1 4 2. Shall I book it?");
    const booked = await say("yes please", 40);
    expect(booked).toMatch(/Your reference is L K, \d \d \d \d\./);
    const bye = await say("no thanks, bye", 50);
    expect(bye).toMatch(/Have a lovely day!<\/Say><Hangup\/>/);

    const call = await prisma.call.findUniqueOrThrow({ where: { externalId: sid }, include: { turns: true, bookings: true, messages: true } });
    expect(call.channel).toBe("phone");
    expect(call.callerPhone).toBe("416-555-0142");
    expect(call.outcome).toBe("Booked");
    expect(call.summary).toBe("Alex booked a Sports massage for Wed 5 Mar at 2 PM.");
    expect(call.endedAt).not.toBeNull();
    expect(call.turns).toHaveLength(11);
    expect(call.bookings).toHaveLength(1);
    expect(call.bookings[0]).toMatchObject({ serviceName: "Sports massage", name: "Alex Morgan", phone: "4165550142", status: "Confirmed" });
    expect(call.messages[0].body).toMatch(/^Lakeside Physio & Sports Clinic: you're booked for a Sports massage on Wed 5 Mar at 2 PM\. Ref LK-\d{4}\./);
    expect(call.messages[0].status).toBe("Recorded");
  });

  it("hangs up after repeated silence and closes the call when the line drops", async () => {
    const sid = "CAtest0002";
    await handlePhone({ CallSid: sid, From: "+14165550111" }, NOW);
    expect(await handlePhone({ CallSid: sid, SpeechResult: "" }, later(5))).toContain("Sorry, I didn&apos;t hear anything.");
    await handlePhone({ CallSid: sid, SpeechResult: "" }, later(10));
    expect(await handlePhone({ CallSid: sid, SpeechResult: "" }, later(15))).toMatch(/hang up now.*<Hangup\/>/);
    const ended = await prisma.call.findUniqueOrThrow({ where: { externalId: sid } });
    expect(ended.outcome).toBe("Hung up");

    const sid3 = "CAtest0003";
    await handlePhone({ CallSid: sid3, From: "+14165550112" }, NOW);
    await handlePhone({ CallSid: sid3, SpeechResult: "Is there parking?" }, later(5));
    expect(await handlePhone({ CallSid: sid3, CallStatus: "completed" }, later(9))).toBe('<?xml version="1.0" encoding="UTF-8"?><Response/>');
    const c3 = await prisma.call.findUniqueOrThrow({ where: { externalId: sid3 } });
    expect(c3.outcome).toBe("Answered");
    expect(c3.summary).toBe("The caller asked about parking.");
  });
});
