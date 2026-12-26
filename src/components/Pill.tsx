export type Tone = "green" | "amber" | "sky" | "slate" | "rose" | "violet" | "fuchsia" | "cyan";

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const t = {
    green: "bg-emerald-500/10 text-emerald-300",
    amber: "bg-amber-500/10 text-amber-300",
    sky: "bg-sky-500/10 text-sky-300",
    slate: "bg-white/[0.06] text-slate-300",
    rose: "bg-rose-500/10 text-rose-300",
    violet: "bg-violet-500/10 text-violet-300",
    fuchsia: "bg-fuchsia-500/10 text-fuchsia-300",
    cyan: "bg-cyan-500/10 text-cyan-300",
  }[tone];
  return <span className={`pill ${t}`}>{children}</span>;
}

export const OUTCOME_TONE: Record<string, Tone> = { Booked: "green", Rescheduled: "cyan", Cancelled: "rose", Callback: "amber", Answered: "violet", "Hung up": "slate" };
/** Colours for charts, in the same order as the outcome list. */
export const OUTCOME_COLOR: Record<string, string> = { Booked: "#34d399", Rescheduled: "#22d3ee", Cancelled: "#fb7185", Callback: "#fbbf24", Answered: "#a78bfa", "Hung up": "#64748b" };
export const CALLBACK_TONE: Record<string, Tone> = { Waiting: "amber", Called: "sky", Done: "green" };

export function OutcomePill({ outcome }: { outcome: string | null }) {
  if (!outcome) return <Pill tone="fuchsia">Live</Pill>;
  return <Pill tone={OUTCOME_TONE[outcome] ?? "slate"}>{outcome}</Pill>;
}

export function ago(d: Date, now = new Date()) {
  const m = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function duration(start: Date, end: Date | null) {
  if (!end) return "—";
  const s = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
