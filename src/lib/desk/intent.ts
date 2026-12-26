// What the caller wants, from the words they used.
import { normalize } from "./parse";

export type Intent =
  | "book"
  | "reschedule"
  | "cancel"
  | "question"
  | "human"
  | "yes"
  | "no"
  | "goodbye"
  | "greeting"
  | "thanks"
  | "smalltalk"
  | "unknown";

const CANCEL = /\b(cancel|cancell?ing|call off|can't make it|cannot make it|won't make it|can not make it|not going to make it|unable to make it|scrap)\b/;
const POLICY = /\b(policy|policies|fee|fees|charge|charged|how much notice|notice|what happens|penalty|rules|refund)\b/;
const RESCHEDULE = /\b(reschedule|re-schedule|rebook|re-book|move|change|shift|push (it )?back|bring (it )?forward|postpone|different (time|day|date)|another (time|day|date)|earlier appointment|later appointment)\b/;
const MY_BOOKING = /\b(my|the|our|existing|current|an existing)\s+(appointment|booking|session|massage|visit|reservation|assessment|follow up|follow-up|table|consultation|meeting|haircut|appointment time)\b|\b(?!(?:at|to|on|in|by|or|is|it|me|my|be|up|of|so|no|am|pm|for|we|us)\b)[a-z]{2}[\s-]?\d|\bbooking reference\b|\breference\b/;
const BOOK = /\b(book|booking|appointment|schedule|reserve|make an appointment|come in|get in|see (someone|a physio|a therapist|the physio)|availability|available|slot|slots|opening|openings|anything (free|open|on)|any (time|times|space|spots?)|free (time|slot)|fit me in|squeeze me in|get seen|i need a|i'd like a|i would like a|can i get a|i want a|looking for a|table|reservation|reserve a|a visit|send someone|someone to come|someone come|can you come|come and (fix|look|have a look)|come out|come over|come round|technician|consultation|meeting with)\b/;
const QUESTION_START = /^(what|whats|what's|where|wheres|where's|when|how|hows|how's|why|which|who|is|are|do|does|did|can|could|will|would|should|may|have|has)\b/;
const KNOWLEDGE = /\b(insurance|insured|covered|cover|coverage|direct bill|direct billing|receipt|receipts|benefits|parking|park|price|prices|cost|costs|charge|how much|fee|fees|bring|wear|clothes|policy|address|location|located|where are you|directions|bus|subway|transit|wheelchair|accessible|accessibility|elevator|lift|stairs|hours|open|opening hours|close|closing|referral|doctor's note|first visit|first appointment|what to expect|how long|pay|payment|cash|card|credit|debit|qualified|registered|therapist|therapists|physiotherapist|team|who will i see|covid|mask|kids|children|child|pregnan\w*|hurt|painful|safe|side effects|website|email|phone number|fax|gift card|gift cards|miss|missed|late|no show|kids|teenager|who will i see|see who|menu|vegan|vegetarian|gluten|allergy|allergies|dress code|corkage|wine|walk-ins|walk ins|tasting|deposit|warranty|guarantee|licensed|quote|quotes|call-out|callout|service area|cover|patch test|products|stylist|stylists|documents|deadline|deadlines|confidential|cpa)\b/;
const HUMAN = /\b(human|real person|actual person|a person|someone (from|at) the|somebody|staff|member of (the )?(staff|team)|receptionist|speak (to|with)|talk (to|with)|manager|call me back|call back|callback|ring me back|have someone call|operator|leave a message|take a message|message for)\b/;
const YES = /^(that's perfect|that is perfect|that's great|works for me|that suits me|yes|yeah|yea|yep|yup|ya|sure|correct|that's correct|that is correct|that's right|that is right|right|please do|please|go ahead|go for it|do it|book it|book that|sounds good|sounds great|sounds perfect|perfect|ok|okay|alright|all right|absolutely|definitely|of course|that works|that'd be great|that would be great|great|lovely|confirm|confirmed|affirmative|exactly|uh huh|mm hmm|why not|fine|that's fine|good|yes please)\b/;
const NO = /^(no|nope|nah|not really|not quite|that's wrong|that is wrong|wrong|incorrect|negative|don't|do not|no thanks|no thank you|not now)\b/;
const GOODBYE = /\b(bye|goodbye|good bye|that's all|that is all|that's it|that is it|nothing else|no thanks|no thank you|that will be all|that'll be all|have a (good|great|nice) (day|one|evening|night)|i'm done|i am done|we're done|all good|all set|hang up|end (the )?call)\b/;
const GREETING = /^(hi|hello|hey|hiya|good (morning|afternoon|evening)|greetings|howdy)\b/;
const THANKS = /\b(thanks|thank you|cheers|much appreciated|appreciate it)\b/;
const SMALLTALK = /\b(how are you|how's it going|how is it going|who are you|what are you|are you (a )?(robot|bot|ai|real|human|machine|computer|person)|what's your name|what is your name|your name|nice to meet you|weather|joke|how's your day|how is your day)\b/;

const FILLERS = /^(?:(?:um+|uh+|er+|erm+|hmm+|so|well|oh|okay so|ok so|right so)\s+)+/;

export function detectIntent(text: string): Intent {
  const t = normalize(text).replace(/[.,]/g, " ").replace(/\s+/g, " ").trim().replace(FILLERS, "");
  if (!t) return "unknown";
  if (/\b(wrong number|dialled the wrong|dialed the wrong|called the wrong)\b/.test(t)) return "goodbye";
  if (GREETING.test(t) && t.split(" ").length <= 3 && !/\b(book|cancel|move)\b/.test(t)) return "greeting";
  if (/^(hello|hi|hey)( there)?$/.test(t)) return "greeting";
  const asksQuestion = QUESTION_START.test(t) || /\?\s*$/.test(text.trim());

  if (CANCEL.test(t) && !(POLICY.test(t) && asksQuestion) && !/\bcancellation policy\b/.test(t)) return "cancel";
  if (RESCHEDULE.test(t) && (MY_BOOKING.test(t) || /\b(reschedule|re-schedule|rebook|postpone)\b/.test(t))) return "reschedule";
  if (HUMAN.test(t) && !/\b(can i speak|speak) (english|french|spanish)\b/.test(t)) return "human";
  if (SMALLTALK.test(t) && !BOOK.test(t)) return "smalltalk";
  if (BOOK.test(t) && !(asksQuestion && KNOWLEDGE.test(t) && !/\b(book|booking|make an appointment|an appointment for|slot|slots|fit me in|availability)\b/.test(t))) return "book";
  if (asksQuestion || KNOWLEDGE.test(t)) return "question";
  if (NO.test(t)) return GOODBYE.test(t) && !/\b(no|nope),? (that's|that is) (wrong|not right)\b/.test(t) ? "goodbye" : "no";
  if (YES.test(t)) return "yes";
  if (GOODBYE.test(t)) return "goodbye";
  if (THANKS.test(t)) return "thanks";
  if (GREETING.test(t)) return "greeting";
  return "unknown";
}

/** Short yes or no, used when the desk has asked a yes-or-no question. */
export function yesNo(text: string): "yes" | "no" | null {
  const t = normalize(text).replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(no|nope|nah|not|don't|do not|negative|wrong|incorrect)\b/.test(t) || /\b(don't|do not) (book|do|cancel|move)\b/.test(t)) return "no";
  if (YES.test(t) || /\b(yes|yeah|yep|please do|go ahead|book it|sounds good|sounds great|that works|works for me|perfect|confirm)\b/.test(t)) return "yes";
  return null;
}

export function isGoodbye(text: string) {
  return GOODBYE.test(normalize(text));
}

/** Words that tell a caller wants to stop what they were doing. */
export function isAbort(text: string) {
  return /\b(never mind|nevermind|forget it|forget about it|don't worry|start over|scratch that|leave it)\b/.test(normalize(text));
}

export function asksForDetail(text: string) {
  return KNOWLEDGE.test(normalize(text));
}

/** "I don't know", "I don't have it". */
export function dontKnow(text: string) {
  return /\b(don't know|do not know|dont know|don't have|do not have|dont have|not sure|no idea|can't find|cannot find|lost it|forgot|don't remember|can't remember)\b/.test(normalize(text));
}
