// Shapes shared by the conversation engine and the code around it.

export type ServiceInfo = { id: number; name: string; minutes: number; price: number; keywords: string[] };

/** Opening hours for one weekday (0 = Sunday), in minutes after midnight; null when closed. */
export type DayHours = { open: number; close: number } | null;

export type ExistingBooking = {
  id?: number;
  ref: string;
  serviceName: string;
  start: Date;
  end: Date;
  name: string;
  phone: string;
  status: "Confirmed" | "Cancelled";
};

export type KnowledgeAnswer = { text: string; topic: string };

export type DeskContext = {
  now: Date;
  tz: string;
  businessName: string;
  services: ServiceInfo[];
  /** Index 0 = Sunday … 6 = Saturday. */
  hours: DayHours[];
  bookings: ExistingBooking[];
  /** Answers a question from the clinic's pages, or null when they don't say. */
  answer: (question: string, previous: string) => KnowledgeAnswer | null | Promise<KnowledgeAnswer | null>;
  /** The number the caller is calling from, when the phone line gives it. */
  callerPhone?: string | null;
  minNoticeMinutes?: number;
  refPrefix?: string;
  random?: () => number;
};

export type Awaiting =
  | null
  | "service"
  | "date"
  | "time"
  | "pickAlt"
  | "name"
  | "phone"
  | "callerPhone"
  | "confirm"
  | "change"
  | "ref"
  | "verify"
  | "lookupPhone"
  | "lookupName"
  | "cancelConfirm"
  | "reason"
  | "callbackOffer"
  | "offerBook"
  | "anythingElse";

export type Draft = {
  serviceId?: number;
  serviceName?: string;
  day?: string;
  time?: number;
  name?: string;
  phone?: string;
};

export type Slot = { day: string; time: number };

export type DeskState = {
  mode: "idle" | "booking" | "reschedule" | "cancel" | "callback";
  awaiting: Awaiting;
  draft: Draft;
  /** Times offered to the caller to choose from. */
  offered: Slot[];
  /** The booking being moved or cancelled. */
  target?: { ref: string; verified: boolean; attempts: number; lookupPhone?: string };
  callback: { name?: string; phone?: string; reason?: string };
  /** What the caller has told us about themselves. */
  caller: { name?: string; phone?: string };
  misses: number;
  /** What to go back to asking after a side question or a declined offer. */
  resume?: Awaiting;
  /** A time range the caller asked for ("in the afternoon"), until a time is picked. */
  range?: { from: number; to: number; label: string };
  lastQuestion?: string;
  topics: string[];
  ended: boolean;
};

export type DeskEvent =
  | { type: "booking.created"; ref: string; serviceId?: number; serviceName: string; start: Date; end: Date; name: string; phone: string }
  | { type: "booking.rescheduled"; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string; previousStart: Date }
  | { type: "booking.cancelled"; ref: string; serviceName: string; start: Date; name: string; phone: string }
  | { type: "callback.requested"; name: string; phone: string; reason: string }
  | { type: "question.answered"; topic: string; question: string }
  | { type: "call.ended" };

export type StepResult = { reply: string; state: DeskState; events: DeskEvent[]; intent: string };

export function initialState(): DeskState {
  return { mode: "idle", awaiting: null, draft: {}, offered: [], callback: {}, caller: {}, misses: 0, topics: [], ended: false };
}
