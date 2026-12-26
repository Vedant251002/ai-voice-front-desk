import Link from "next/link";
import { notFound } from "next/navigation";
import { CALLBACK_TONE, duration, OutcomePill, Pill } from "@/components/Pill";
import { prisma } from "@/lib/db";
import { profileFor } from "@/lib/desk/profiles";
import { appTimeZone, shortDay, spokenTime, toLocal } from "@/lib/desk/time";
import { bookingTitle, detailsOf, whenText } from "@/lib/desk/wording";

export const dynamic = "force-dynamic";

export default async function CallDetail({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) notFound();
  const call = await prisma.call.findUnique({
    where: { id },
    include: { business: true, turns: { orderBy: [{ at: "asc" }, { id: "asc" }] }, bookings: true, callbacks: true, messages: { orderBy: { id: "asc" } } },
  });
  if (!call) notFound();
  const rules = profileFor(call.business.kind).rules;
  const tz = appTimeZone();
  const at = (d: Date) => {
    const l = toLocal(d, tz);
    return `${shortDay(l.day)}, ${spokenTime(l.minutes)}`;
  };
  // Bookings this call moved or cancelled (made on earlier calls).
  const touched = await prisma.booking.findMany({ where: { messages: { some: { callId: id } }, NOT: { callId: id } } });
  const bookings = [...call.bookings, ...touched];

  return (
    <div className="space-y-5">
      <Link href={`/desk/calls?b=${call.business.slug}`} className="text-sm text-slate-400 hover:text-white">
        ← All calls for {call.business.name}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="label">
            {call.channel === "phone" ? "Phone call" : "Website call"} · {at(call.startedAt)}
            {call.afterHours ? " · after hours" : ""}
          </p>
          <h1 className="mt-1 text-2xl font-semibold">{call.callerName ?? "Unknown caller"}</h1>
          <p className="mt-1 text-sm text-slate-400">
            {call.callerPhone ?? "No number given"} · {duration(call.startedAt, call.endedAt)} long
          </p>
        </div>
        <OutcomePill outcome={call.outcome} />
      </div>

      <div className="card p-5">
        <p className="label">Summary</p>
        <p className="mt-2 text-lg text-slate-100">{call.summary ?? "This call is still going on."}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="card p-5">
          <p className="label">Transcript</p>
          <div className="mt-4 space-y-3">
            {call.turns.map((t) => (
              <div key={t.id} className={`flex ${t.role === "caller" ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[80%]">
                  <div className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${t.role === "caller" ? "rounded-br-md bg-gradient-to-br from-cyan-500/25 to-sky-600/20 text-cyan-50" : "rounded-bl-md bg-white/[0.06] text-slate-200"}`}>
                    {t.text || <span className="italic text-slate-500">(silence)</span>}
                  </div>
                  <p className={`mt-1 px-1 text-[11px] text-slate-500 ${t.role === "caller" ? "text-right" : ""}`}>
                    {t.role === "caller" ? "Caller" : "Front desk"} · {spokenTime(toLocal(t.at, tz).minutes)}
                    {t.intent && t.role === "caller" ? ` · ${t.intent}` : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-5">
          {bookings.map((b) => (
            <div key={b.id} className="card p-5">
              <div className="flex items-center justify-between">
                <p className="label">Booking</p>
                <Pill tone={b.status === "Cancelled" ? "rose" : "green"}>{b.status}</Pill>
              </div>
              <p className="mt-2 text-lg font-semibold">{bookingTitle(b, rules)}</p>
              <p className="text-sm text-slate-300">{whenText(b.start, tz, rules)}</p>
              {detailsOf(b).address && <p className="text-sm text-slate-400">{detailsOf(b).address}</p>}
              <p className="mt-2 text-sm text-slate-400">
                {b.name} · {b.phone.length === 10 ? `${b.phone.slice(0, 3)}-${b.phone.slice(3, 6)}-${b.phone.slice(6)}` : b.phone}
              </p>
              <p className="mt-3 font-mono text-sm tracking-wider text-fuchsia-300">{b.ref}</p>
            </div>
          ))}
          {call.messages.map((m) => (
            <div key={m.id} className="card p-5">
              <div className="flex items-center justify-between">
                <p className="label">Text message</p>
                <Pill tone={m.status === "Sent" ? "green" : m.status === "Failed" ? "rose" : "slate"}>{m.status === "Recorded" ? "Saved (no text service)" : m.status}</Pill>
              </div>
              <p className="mt-1 text-xs text-slate-500">to {m.to}</p>
              <div className="mt-3 rounded-2xl rounded-bl-md bg-slate-700/60 px-3.5 py-2.5 text-sm text-slate-100">{m.body}</div>
            </div>
          ))}
          {call.callbacks.map((c) => (
            <div key={c.id} className="card p-5">
              <div className="flex items-center justify-between">
                <p className="label">Call-back request</p>
                <Pill tone={CALLBACK_TONE[c.status] ?? "slate"}>{c.status}</Pill>
              </div>
              <p className="mt-2 font-medium">{c.name}</p>
              <p className="text-sm text-slate-400">{c.phone}</p>
              <p className="mt-2 text-sm text-slate-300">“{c.reason}”</p>
            </div>
          ))}
          {!bookings.length && !call.callbacks.length && !call.messages.length && <div className="card p-5 text-sm text-slate-400">Nothing was booked or noted on this call.</div>}
        </div>
      </div>
    </div>
  );
}
