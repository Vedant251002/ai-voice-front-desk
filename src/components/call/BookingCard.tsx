"use client";

// The live booking card: each detail lights up as the caller gives it, then
// the card turns into a confirmed booking with its reference number. Which
// details it shows (service or guests, address, stylist, arrival window…)
// follow the kind of business.
import { Icon } from "@/components/Icons";
import type { CardField } from "@/lib/desk/profiles";
import type { Card } from "@/lib/desk/store";

function valueOf(card: Card, key: string): string | undefined {
  if (key.startsWith("extras.")) return card.extras?.[key.slice(7)];
  const v = card[key as keyof Card];
  return typeof v === "string" ? v : undefined;
}

export function BookingCard({ card, fields }: { card: Card; fields: CardField[] }) {
  const final = card.status === "confirmed" || card.status === "rescheduled";
  const cancelled = card.status === "cancelled";
  const counted = fields.filter((f) => !f.optional);
  const filled = counted.filter((f) => valueOf(card, f.key)).length;
  const shown = fields.filter((f) => !f.optional || valueOf(card, f.key));
  const title = final ? (card.status === "rescheduled" ? "Booking moved" : "Booking confirmed") : cancelled ? "Booking cancelled" : card.status === "collecting" ? "Booking in progress" : "Live booking card";

  return (
    <div data-testid="booking-card" data-status={card.status} className={`card overflow-hidden p-5 transition-shadow duration-700 ${final ? "shadow-[0_0_50px_-12px] shadow-emerald-400/50" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="label">{card.status === "empty" ? "Waiting for a booking" : "Live"}</p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
        </div>
        {final ? (
          <span className="confirm-pop flex h-10 w-10 items-center justify-center rounded-full bg-emerald-400/15 text-xl text-emerald-300 ring-1 ring-emerald-400/50">
            <Icon name="check" className="h-5 w-5" />
          </span>
        ) : cancelled ? (
          <span className="confirm-pop flex h-10 w-10 items-center justify-center rounded-full bg-rose-400/15 text-xl text-rose-300 ring-1 ring-rose-400/40">
            <Icon name="x" className="h-5 w-5" />
          </span>
        ) : (
          <span className="text-xs tabular-nums text-slate-400">
            {filled}/{counted.length}
          </span>
        )}
      </div>

      {!final && !cancelled && (
        <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="accent-bar h-full rounded-full transition-all duration-700" style={{ width: `${(filled / Math.max(1, counted.length)) * 100}%` }} />
        </div>
      )}

      <dl className="mt-4 space-y-2">
        {shown.map((f) => {
          const value = valueOf(card, f.key);
          const extra = f.key === "service" && value && !card.party ? [card.minutes ? `${card.minutes} min` : "", card.price ? `$${card.price}` : ""].filter(Boolean).join(" · ") : "";
          const urgent = f.key === "extras.priority" && value;
          return (
            <div key={`${f.key}:${value ?? ""}`} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${value ? (urgent ? "field-in bg-rose-500/10 ring-1 ring-rose-400/30" : "field-in bg-white/[0.05]") : "border border-dashed border-white/10"}`}>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm ${value ? "accent-chip text-white" : "bg-white/[0.04] text-slate-500"}`}>
                <Icon name={f.icon} />
              </span>
              <div className="min-w-0 flex-1">
                <dt className="text-[11px] uppercase tracking-wider text-slate-500">{f.label}</dt>
                <dd className={`truncate text-sm ${value ? "font-medium text-slate-100" : "text-slate-500"}`}>{value ? value : <span className={card.status === "collecting" ? "shimmer inline-block w-24 rounded" : ""}>&nbsp;—</span>}</dd>
              </div>
              {extra && <span className="shrink-0 text-xs text-slate-400">{extra}</span>}
            </div>
          );
        })}
      </dl>

      {(final || cancelled || card.ref) && (
        <div key={`${card.status}:${card.ref}`} className={`rise mt-4 flex items-center justify-between rounded-xl px-4 py-3 ${final ? "bg-emerald-400/10 ring-1 ring-emerald-400/30" : cancelled ? "bg-rose-400/10 ring-1 ring-rose-400/25" : "bg-white/[0.04]"}`}>
          <span className="text-xs uppercase tracking-wider text-slate-400">Reference</span>
          <span data-testid="booking-ref" className={`font-mono text-lg font-semibold tracking-wider ${final ? "text-emerald-300" : cancelled ? "text-rose-300 line-through" : "text-slate-200"}`}>
            {card.ref}
          </span>
        </div>
      )}
    </div>
  );
}

export function TextPreview({ message, business }: { message: { to: string; body: string }; business: string }) {
  return (
    <div key={message.body} className="card rise p-5">
      <div className="flex items-center justify-between">
        <p className="label">Confirmation text</p>
        <span className="text-xs text-slate-500">to {message.to}</span>
      </div>
      <div className="mt-3 rounded-2xl bg-black/30 p-3">
        <p className="mb-2 text-center text-[11px] text-slate-500">{business} · now</p>
        <div className="max-w-[92%] rounded-2xl rounded-bl-md bg-gradient-to-br from-slate-700/80 to-slate-800/80 px-3.5 py-2.5 text-sm leading-snug text-slate-100 shadow-lg">{message.body}</div>
        <p className="mt-1.5 pl-1 text-[11px] text-slate-500">Goes out through your text message provider once one is connected.</p>
      </div>
    </div>
  );
}
