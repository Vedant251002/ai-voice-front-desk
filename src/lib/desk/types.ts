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
  /** Guests at the table (restaurants). */
  partySize?: number | null;
  /** Other booking details: address, stylist, seating, meeting type, priority. */
  details?: Record<string, string>;
};

// ---------------------------------------------------------------- business rules

export type ProfileKey = "clinic" | "salon" | "restaurant" | "repair" | "office";

/** A detail chosen from a short list, such as a stylist, a seating area or a meeting type. */
export type ChoiceSlot = {
  key: string;
  label: string;
  icon: string;
  options: { value: string; keywords: string[]; phrase?: string }[];
  /** When set, the detail is optional and this is the value for "no preference". */
  anyValue?: string;
  /** The option words only count after "with" or "by", unless the desk has just asked. */
  cue?: boolean;
  /** Asked before the day ("before") or once a time is found ("after"). */
  when: "before" | "after";
  /** How it reads in the summary: "with {v}", "{v} seating". */
  phrase: string;
  prompt: string;
  again: string;
};

export type Scheduling =
  /** One booking at a time (a single room or practitioner). */
  | { type: "single" }
  /** Several staff; the caller may ask for one by name (the choice slot named here). */
  | { type: "staff"; slot: string }
  /** Tables: the guests seated at any moment may not exceed the number of covers. */
  | { type: "covers"; maxCovers: number }
  /** Arrival windows, with a number of visits each window can take. */
  | { type: "windows"; windows: { from: number; to: number }[]; perWindow: number };

export type Words = {
  /** "the clinic", "the restaurant", "our office". */
  place: string;
  /** "appointment", "reservation", "visit", "consultation". */
  booking: string;
  /** The person booking, in the dashboard: "Patient", "Guest". */
  customer: string;
  /** Said before taking a message: "The team is with patients right now". */
  team: string;
  /** Asking which service; "{list}" is the list of services. */
  serviceAsk: string;
  serviceAgain: string;
  /** "What time works for you", "Which arrival window suits you". */
  timeAsk: string;
  /** "book, move or cancel an appointment, answer questions about the clinic, or take a message". */
  canDo: string;
  /** Examples of questions it answers, for the dashboard. */
  topics: string;
  joke: string;
  /** "the latest {service} can start is {time}". */
  lastStart: string;
  /** Said when a booking is cancelled at short notice. */
  lateCancel?: { hours: number; text: string };
  /** The name for the time of a booking on the card: "Time", "Arrival window". */
  timeLabel: string;
};

export type Rules = {
  key: ProfileKey;
  /** Minutes between the start times offered. */
  step: number;
  scheduling: Scheduling;
  /** Restaurants: how many guests, up to a largest table. */
  party?: { max: number; label: string; prompt: string; again: string; largeGroup: string };
  /** Home visits: the address is asked for. */
  address?: { prompt: string; again: string };
  choices: ChoiceSlot[];
  /** Words that make a visit an emergency call-out, and its fee. */
  urgent?: { keywords: string[]; fee: number; label: string; lead: string };
  /** Safety advice said straight away when these words come up. */
  safety?: { pattern: string; text: string }[];
  /** Prices are answered from the business's pages rather than the service list. */
  pricesFromPages?: boolean;
  words: Words;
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
  /** The kind of business and its booking rules. The physio clinic's rules when left out. */
  rules?: Rules;
};

export type Awaiting =
  | null
  | "service"
  | "party"
  | "address"
  | "choice"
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
  party?: number;
  address?: string;
  /** Choice details (stylist, seating, meeting type) and the priority of a visit. */
  extras?: Record<string, string>;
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
  /** The choice detail being asked for, when awaiting "choice". */
  choiceKey?: string;
  /** What a call-back offered by the desk is about ("a booking for a group of 14"). */
  note?: string;
  /** One-off things already said in this call (such as the emergency fee). */
  said?: string[];
  topics: string[];
  ended: boolean;
};

export type DeskEvent =
  | { type: "booking.created"; ref: string; serviceId?: number; serviceName: string; start: Date; end: Date; name: string; phone: string; partySize?: number; details?: Record<string, string> }
  | { type: "booking.rescheduled"; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string; previousStart: Date; details?: Record<string, string> }
  | { type: "booking.cancelled"; ref: string; serviceName: string; start: Date; name: string; phone: string; partySize?: number }
  | { type: "callback.requested"; name: string; phone: string; reason: string }
  | { type: "question.answered"; topic: string; question: string }
  | { type: "call.ended" };

export type StepResult = { reply: string; state: DeskState; events: DeskEvent[]; intent: string };

export function initialState(): DeskState {
  return { mode: "idle", awaiting: null, draft: {}, offered: [], callback: {}, caller: {}, misses: 0, topics: [], ended: false };
}
