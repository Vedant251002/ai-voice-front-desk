// A plain-English summary of a call and its outcome, written by built-in code
// from what happened during the call.
import { firstName } from "./parse";
import { rulesFor } from "./profiles";
import type { DeskEvent, Rules } from "./types";
import { detailPhrases, detailSuffix, whatText, whenText } from "./wording";

export const OUTCOMES = ["Booked", "Rescheduled", "Cancelled", "Callback", "Answered", "Hung up"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export function outcomeOf(events: DeskEvent[]): Outcome {
  const types = new Set(events.map((e) => e.type));
  if (types.has("booking.created")) return "Booked";
  if (types.has("booking.rescheduled")) return "Rescheduled";
  if (types.has("booking.cancelled")) return "Cancelled";
  if (types.has("callback.requested")) return "Callback";
  if (types.has("question.answered")) return "Answered";
  return "Hung up";
}


function topicList(topics: string[]) {
  const t = topics.map((x) => x.toLowerCase());
  if (t.length <= 1) return t.join("");
  return `${t.slice(0, -1).join(", ")} and ${t[t.length - 1]}`;
}

export function summarize(events: DeskEvent[], opts: { callerName?: string | null; tz: string; rules?: Rules }): string {
  const rules = opts.rules ?? rulesFor("clinic");
  const when = (d: Date) => whenText(d, opts.tz, rules);
  const who = firstName(opts.callerName) || "The caller";
  const parts: string[] = [];
  for (const e of events) {
    if (e.type === "booking.created") {
      const extra = detailPhrases(e, rules).filter((p) => !p.startsWith("at "));
      parts.push(`booked ${whatText(e)}${detailSuffix(extra)} for ${when(e.start)}`);
    }
    if (e.type === "booking.rescheduled") parts.push(`moved ${e.ref} (${e.serviceName}) to ${when(e.start)}`);
    if (e.type === "booking.cancelled") parts.push(`cancelled ${e.ref} (${e.partySize ? `table for ${e.partySize}` : e.serviceName}, ${when(e.start)})`);
    if (e.type === "callback.requested") parts.push(`asked for a call-back about ${e.reason.replace(/^(my|the)\s/i, (m) => (m.toLowerCase() === "my " ? "their " : "the "))}`);
  }
  const topics = [...new Set(events.filter((e) => e.type === "question.answered").map((e) => (e as { topic: string }).topic))];
  let s = parts.length ? `${who} ${parts.join(", then ")}.` : "";
  if (topics.length) s += `${s ? " Asked" : `${who} asked`} about ${topicList(topics)}.`;
  if (!s) s = `${who} hung up without making a request.`;
  return s.trim();
}
