// The kinds of business the front desk can answer for. Each profile is data:
// the business's details, services, opening hours and pages, the booking
// details it needs (a party size, an address, a stylist…), how its calendar
// fills up, and the words it uses. The conversation engine reads these, so a
// new kind of business is a new profile, not new code.
import type { ProfileKey, Rules } from "./types";

export type ServiceSeed = { name: string; minutes: number; price: number; keywords: string[] };
export type HoursSeed = ({ open: string; close: string } | null)[];

export type Profile = {
  key: ProfileKey;
  /** The kind of business, for the picker: "Clinic". */
  kind: string;
  /** One line for the picker: "Physio, dental, therapy". */
  examples: string;
  icon: string;
  /** Two accent colours as "r g b". */
  accent: [string, string];
  business: { name: string; spokenName: string; phone: string; address: string; refPrefix: string; minNoticeMinutes: number; greeting: string };
  services: ServiceSeed[];
  /** Index 0 = Sunday. */
  hours: HoursSeed;
  knowledge: { title: string; text: string }[];
  rules: Rules;
  /** Quick requests under the orb. "{ref}" is replaced by a real demo booking. */
  chips: string[];
  /** What the desk does, listed beside the call. */
  can: string[];
  /** Words the simulated callers in the demo data use. */
  demo: { services: string[]; questions: string[]; reasons: string[]; addresses?: string[]; times: string[] };
};

const ANY = ["no preference", "any", "anyone", "anybody", "whoever", "either", "doesn't matter", "does not matter", "don't mind", "do not mind", "not fussy", "whatever", "no", "none", "nope", "not really", "first available", "who ever"];
export const ANY_WORDS = ANY;

// ---------------------------------------------------------------- clinic

const clinic: Profile = {
  key: "clinic",
  kind: "Clinic",
  examples: "Physio, dental, therapy",
  icon: "heart",
  accent: ["217 70 239", "34 211 238"],
  business: {
    name: "Lakeside Physio & Sports Clinic",
    spokenName: "Lakeside Physio and Sports Clinic",
    phone: "416-555-0100",
    address: "220 Lakeshore Boulevard West, Toronto",
    refPrefix: "LK",
    minNoticeMinutes: 60,
    greeting: "Thanks for calling Lakeside Physio and Sports Clinic. I'm the virtual front desk, and I can book, move or cancel appointments or answer your questions. How can I help you today?",
  },
  services: [
    {
      name: "Physio assessment",
      minutes: 45,
      price: 80,
      keywords: ["assessment", "physio assessment", "physio", "physiotherapy", "physiotherapist", "initial assessment", "first visit", "new patient", "~back pain", "~neck pain", "~knee pain", "~shoulder pain", "~hip pain", "~ankle", "~sprain", "~injury", "~injured", "check up", "checkup", "~sore back", "~bad back"],
    },
    { name: "Follow-up session", minutes: 30, price: 60, keywords: ["follow up", "follow-up", "followup", "follow up session", "return visit", "second session", "next session", "review session", "treatment session"] },
    { name: "Sports massage", minutes: 60, price: 70, keywords: ["sports massage", "massage", "deep tissue", "rub down", "massage therapy"] },
    { name: "Dry needling", minutes: 30, price: 55, keywords: ["dry needling", "needling", "needles", "needle", "acupuncture"] },
    { name: "Online video consult", minutes: 30, price: 50, keywords: ["online", "video", "virtual", "zoom", "telehealth", "video call", "video consult", "online consult", "from home", "remote"] },
  ],
  hours: [null, { open: "08:00", close: "19:00" }, { open: "08:00", close: "19:00" }, { open: "08:00", close: "19:00" }, { open: "08:00", close: "19:00" }, { open: "08:00", close: "19:00" }, { open: "09:00", close: "13:00" }],
  knowledge: [
    {
      title: "Prices",
      text: `# Prices
A physio assessment is 45 minutes and costs $80. A follow-up session is 30 minutes and costs $60.
A sports massage is 60 minutes and costs $70. Dry needling is 30 minutes and costs $55. An online video consult is 30 minutes and costs $50.
All prices include tax. You pay at the end of each visit.
# Payment
We accept debit, Visa, Mastercard, American Express and Apple Pay. We don't accept cash or cheques.
# Gift cards
Gift cards for any amount are available at the front desk.`,
    },
    {
      title: "Insurance",
      text: `# Insurance
Yes, we take most insurance plans and can bill many of them directly, including Sun Life, Manulife, Canada Life, Green Shield and Blue Cross.
# Direct billing
Please bring your plan and member number to your first visit so we can bill your insurance directly.
If your plan isn't one we bill directly, we give you a receipt that you can send in for a refund.
Physiotherapy and massage are usually covered under extended health benefits.
# Referrals
You don't need a doctor's referral, but some insurance plans ask for one, so please check with your insurer.`,
    },
    {
      title: "Parking",
      text: `# Parking
Free parking is available behind the building for clinic patients, with two accessible spaces next to the back entrance.
Street parking on Lakeshore Boulevard is paid and limited to two hours.`,
    },
    {
      title: "What to bring and wear",
      text: `# What to bring to your first visit
Please bring your insurance details, a list of any medicines you take, and any scans or reports about your injury.
# What to wear
Wear loose, comfortable clothing such as shorts and a T-shirt so the physio can see and move the area being treated.`,
    },
    {
      title: "Cancellation policy",
      text: `# Cancellation policy
Please give us at least 24 hours' notice if you need to cancel or move an appointment.
Cancellations with less than 24 hours' notice, and missed appointments, are charged half the session price.
You can cancel or move an appointment any time by calling the front desk, day or night.`,
    },
    {
      title: "Your first visit",
      text: `# What happens at your first visit
Your first visit, or first appointment, is a 45 minute physio assessment. The physio asks about your injury and health, checks how you move, explains what is going on, and starts treatment the same day.
Please arrive 10 minutes early to fill in a short health form. You don't need a doctor's referral to see a physiotherapist.
# Who you will see
You will see one of our registered physiotherapists or registered massage therapists. They treat sports injuries, back and neck pain, and recovery after surgery.
# Children
We treat adults and children aged 6 and up. A parent or guardian must come with anyone under 16.`,
    },
    {
      title: "Location",
      text: `# Location
We're at 220 Lakeshore Boulevard West in Toronto, on the second floor, above the pharmacy.
The 509 streetcar stops right outside, and Union Station is a ten minute ride away.`,
    },
    {
      title: "Accessibility",
      text: `# Accessibility
The clinic is wheelchair accessible. There is a ramp at the back entrance and an elevator to the second floor.
Our treatment rooms and washroom are accessible, and service animals are welcome.`,
    },
  ],
  rules: {
    key: "clinic",
    step: 30,
    scheduling: { type: "single" },
    choices: [],
    words: {
      place: "the clinic",
      booking: "appointment",
      customer: "Patient",
      team: "The team is with patients right now",
      serviceAsk: "Which service would you like? We offer {list}.",
      serviceAgain: "Which service is it for? It can be {list}.",
      timeAsk: "What time works for you",
      canDo: "book, move or cancel an appointment, answer questions about the clinic, or take a message",
      topics: "prices, insurance, parking…",
      joke: "Why did the physio bring a ladder? To help with your step-ups! Now, how can I help you today?",
      lastStart: "the latest {service} can start is {time}",
      lateCancel: { hours: 24, text: "As it was less than 24 hours away, a late cancellation fee of half the session price may apply." },
      timeLabel: "Time",
    },
  },
  chips: ["Book a sports massage tomorrow at 5", "Do you take insurance?", "Move my appointment", "Cancel booking {ref}", "Is there parking?", "Can someone call me back?"],
  can: ["Books, moves and cancels appointments", "Checks the calendar and offers free times", "Answers questions about the clinic", "Takes messages for a call-back", "Texts a confirmation to the caller"],
  demo: {
    services: ["a sports massage", "massage", "a physio assessment", "physio for my back pain", "a follow up", "a follow-up session", "dry needling", "an online video consult", "physio for my knee", "a massage"],
    questions: [
      "Do you take insurance?", "Is there parking?", "Where are you located?", "What should I wear?", "How much is a sports massage?", "Do I need a doctor's referral?",
      "What are your opening hours?", "Is the clinic wheelchair accessible?", "What's your cancellation policy?", "Do you direct bill Sun Life?", "What should I bring to my first visit?",
      "How much does dry needling cost?", "Are you open on Saturday?", "What happens at the first visit?", "Do you take credit cards?",
    ],
    reasons: ["my invoice", "a receipt for my insurance", "my exercises after surgery", "whether physio can help my shoulder", "a gift card", "my child's sports injury", "booking a block of sessions", "my claim form"],
    times: ["5", "5pm", "at 10", "half past four", "9:30", "in the morning", "in the afternoon", "after 3", "11", "2pm", "quarter past six", "noon", "the earliest you have", "evening"],
  },
};

// ---------------------------------------------------------------- salon and spa

const salon: Profile = {
  key: "salon",
  kind: "Salon & spa",
  examples: "Hair, nails, beauty",
  icon: "scissors",
  accent: ["244 114 182", "251 191 36"],
  business: {
    name: "Silverleaf Salon & Spa",
    spokenName: "Silverleaf Salon and Spa",
    phone: "416-555-0140",
    address: "88 Queen Street East, Toronto",
    refPrefix: "SL",
    minNoticeMinutes: 60,
    greeting: "Thanks for calling Silverleaf Salon and Spa. I'm the virtual front desk. I can book, move or cancel appointments with any of our stylists, or answer your questions. How can I help you today?",
  },
  services: [
    { name: "Haircut and style", minutes: 60, price: 65, keywords: ["haircut", "hair cut", "cut and style", "cut", "trim", "women's cut", "ladies cut", "hair appointment", "restyle"] },
    { name: "Men's cut", minutes: 30, price: 35, keywords: ["men's cut", "mens cut", "men's haircut", "barber", "fade", "buzz cut", "beard trim", "short back and sides"] },
    { name: "Colour", minutes: 120, price: 130, keywords: ["colour", "color", "dye", "full colour", "roots", "root touch up", "grey coverage", "gray coverage"] },
    { name: "Highlights", minutes: 150, price: 160, keywords: ["highlights", "balayage", "foils", "lowlights", "ombre"] },
    { name: "Manicure", minutes: 45, price: 40, keywords: ["manicure", "nails", "gel nails", "shellac", "gel manicure", "nail appointment"] },
    { name: "Facial", minutes: 60, price: 85, keywords: ["facial", "skin treatment", "face treatment", "spa treatment", "skincare"] },
  ],
  hours: [{ open: "11:00", close: "17:00" }, null, { open: "10:00", close: "20:00" }, { open: "10:00", close: "20:00" }, { open: "10:00", close: "20:00" }, { open: "10:00", close: "20:00" }, { open: "09:00", close: "18:00" }],
  knowledge: [
    {
      title: "Prices",
      text: `# Prices
A haircut and style is $65 and a men's cut is $35. Colour starts at $130 and highlights or balayage start at $160, depending on hair length.
A manicure is $40 and a facial is $85. Prices include a blow-dry for hair services.
# Payment
We take debit, credit cards and Apple Pay. Tips can be added on the card machine.
# Gift cards
Gift cards for any amount or any service are available at reception and online.`,
    },
    {
      title: "Patch test",
      text: `# Patch test
New colour clients need a quick skin patch test at least 48 hours before their colour appointment, to check for any allergy to the dye.
The patch test is free, takes five minutes, and you can drop in any time we're open.`,
    },
    {
      title: "Cancellation policy",
      text: `# Cancellation policy
Please give us at least 24 hours' notice to cancel or move an appointment.
For colour and highlights, cancellations with less than 24 hours' notice are charged half the service price. Missed appointments are charged in full.`,
    },
    {
      title: "Before your visit",
      text: `# Before your visit
Please arrive five minutes early. For colour, come with dry, unwashed hair if you can, and bring photos of looks you like.
# Children
Kids' cuts for children under 12 are $25.`,
    },
    {
      title: "Our stylists",
      text: `# Our stylists
Our senior stylists are Maya, Jordan and Elena. Maya specialises in colour and balayage, Jordan in short cuts and men's styling, and Elena in curly hair and facials.
You can ask for any of them by name when you book.`,
    },
    {
      title: "Location and parking",
      text: `# Location
We're at 88 Queen Street East in Toronto, two blocks east of Yonge Street, at street level.
# Parking
The nearest parking is a Green P car park on Church Street, a two minute walk away. There's also paid street parking nearby on Queen Street.`,
    },
    {
      title: "Products",
      text: `# Products
We use and sell sulphate-free, cruelty-free hair and skin products. Your stylist can recommend products for your hair at the end of your visit.`,
    },
  ],
  rules: {
    key: "salon",
    step: 30,
    scheduling: { type: "staff", slot: "stylist" },
    choices: [
      {
        key: "stylist",
        label: "Stylist",
        icon: "user",
        options: [
          { value: "Maya", keywords: ["maya"] },
          { value: "Jordan", keywords: ["jordan"] },
          { value: "Elena", keywords: ["elena"] },
        ],
        anyValue: "Any stylist",
        cue: true,
        when: "before",
        phrase: "with {v}",
        prompt: "Do you have a favourite stylist? We have Maya, Jordan and Elena, or anyone is fine.",
        again: "Would you like Maya, Jordan or Elena, or is anyone fine?",
      },
    ],
    words: {
      place: "the salon",
      booking: "appointment",
      customer: "Client",
      team: "The team is with clients right now",
      serviceAsk: "Which service would you like? We offer {list}.",
      serviceAgain: "Which service is it for? It can be {list}.",
      timeAsk: "What time works for you",
      canDo: "book, move or cancel an appointment, answer questions about the salon, or take a message",
      topics: "prices, patch tests, parking…",
      joke: "Why did the hairdresser win the race? She knew a shortcut! Now, how can I help you today?",
      lastStart: "the latest {service} can start is {time}",
      lateCancel: { hours: 24, text: "As it was less than 24 hours away, a late cancellation fee may apply for colour services." },
      timeLabel: "Time",
    },
  },
  chips: ["Book a haircut with Maya on Friday at 2", "How much are highlights?", "Do I need a patch test?", "Move my appointment", "Cancel booking {ref}", "Is there parking nearby?"],
  can: ["Books, moves and cancels appointments", "Finds a time with the stylist the caller asks for", "Answers questions about prices and patch tests", "Takes messages for a call-back", "Texts a confirmation to the caller"],
  demo: {
    services: ["a haircut", "a cut and style", "a men's cut", "colour", "a root touch up", "highlights", "balayage", "a manicure", "gel nails", "a facial"],
    questions: [
      "How much are highlights?", "Do I need a patch test?", "Is there parking nearby?", "Where are you?", "What's your cancellation policy?", "Do you do kids' cuts?",
      "Are you open on Sunday?", "Which stylist is best for colour?", "Do you sell hair products?", "Do you take credit cards?", "How much is a facial?",
    ],
    reasons: ["a colour correction", "a bridal party booking", "a gift card", "my last appointment", "a product I bought"],
    times: ["2", "at 11", "3pm", "in the morning", "in the afternoon", "after 4", "noon", "the earliest you have", "evening", "half past one"],
  },
};

// ---------------------------------------------------------------- restaurant

const restaurant: Profile = {
  key: "restaurant",
  kind: "Restaurant",
  examples: "Tables, groups, events",
  icon: "utensils",
  accent: ["251 146 60", "250 204 21"],
  business: {
    name: "The Copper Fig",
    spokenName: "The Copper Fig",
    phone: "416-555-0160",
    address: "415 Ossington Avenue, Toronto",
    refPrefix: "CF",
    minNoticeMinutes: 30,
    greeting: "Thanks for calling The Copper Fig. I'm the virtual host. I can book, move or cancel a table, or answer questions about the menu and the restaurant. How can I help?",
  },
  services: [{ name: "Table", minutes: 90, price: 0, keywords: ["table", "dinner", "lunch", "brunch"] }],
  hours: [{ open: "11:00", close: "21:00" }, null, { open: "17:00", close: "22:00" }, { open: "17:00", close: "22:00" }, { open: "17:00", close: "22:00" }, { open: "12:00", close: "23:00" }, { open: "12:00", close: "23:00" }],
  knowledge: [
    {
      title: "Menu and prices",
      text: `# Menu and prices
Our menu changes with the seasons. Starters are $12 to $18 and mains are $24 to $38.
The chef's tasting menu is $85 per person, with wine pairing for $55 more.
# Brunch
Sunday brunch runs from 11 AM to 3 PM, with dishes from $16 to $24.`,
    },
    {
      title: "Dietary needs",
      text: `# Dietary needs and allergies
We always have vegetarian, vegan and gluten-free dishes, and the kitchen can adapt most dishes.
Please tell us about any allergies when you book and again to your server. Our kitchen handles nuts, so we can't promise any dish is completely nut-free.`,
    },
    {
      title: "Large groups and private dining",
      text: `# Large groups
We can seat up to 10 guests at one table. For larger groups, our private room seats up to 24 with a set menu, and our events team arranges it personally.
Groups of 8 or more are asked for a credit card to hold the booking.`,
    },
    {
      title: "Cancellation policy",
      text: `# Cancellation policy
Please let us know at least 4 hours ahead if your plans change, so we can offer the table to someone else.
For groups of 8 or more, cancellations with less than 24 hours' notice are charged $20 per guest.
# Late arrivals
We hold tables for 15 minutes after the booking time.`,
    },
    {
      title: "Location and parking",
      text: `# Location
We're at 415 Ossington Avenue, just south of Dundas Street West. The Dundas streetcar stops at the corner.
# Parking
There's paid street parking on Ossington and a Green P car park on Argyle Street.`,
    },
    {
      title: "Children, dress code and wine",
      text: `# Children
Children are very welcome. We have high chairs and a kids' menu.
# Dress code
There's no dress code, smart casual is perfect.
# Corkage
You're welcome to bring your own wine for a corkage fee of $25 per bottle.`,
    },
    {
      title: "Walk-ins",
      text: `# Walk-ins
We keep the bar and some tables for walk-ins every evening, but booking ahead is best on Fridays and Saturdays.`,
    },
    {
      title: "Accessibility",
      text: `# Accessibility
The dining room and washrooms are step-free and wheelchair accessible.`,
    },
  ],
  rules: {
    key: "restaurant",
    step: 30,
    scheduling: { type: "covers", maxCovers: 40 },
    pricesFromPages: true,
    party: {
      max: 10,
      label: "Guests",
      prompt: "How many people is the table for?",
      again: "How many guests will there be? For example, a table for four.",
      largeGroup: "For groups of more than 10, our events team arranges the booking personally, with our private room and a set menu.",
    },
    choices: [
      {
        key: "seating",
        label: "Seating",
        icon: "sparkle",
        options: [
          { value: "Dining room", keywords: ["dining room", "main room", "inside", "indoors", "a booth", "booth"] },
          { value: "Window", keywords: ["window", "by the window", "window table"] },
          { value: "Bar", keywords: ["bar", "at the bar", "bar seats", "bar seating"] },
          { value: "Chef's counter", keywords: ["chef's counter", "chefs counter", "counter", "kitchen counter", "open kitchen"] },
        ],
        anyValue: "No preference",
        when: "after",
        phrase: "{v} seating",
        prompt: "Do you have a seating preference? We have the dining room, window tables, the bar and the chef's counter.",
        again: "Would you like the dining room, a window table, the bar or the chef's counter, or no preference?",
      },
    ],
    words: {
      place: "the restaurant",
      booking: "reservation",
      customer: "Guest",
      team: "Our hosts are busy with guests right now",
      serviceAsk: "Would you like to book a table?",
      serviceAgain: "Would you like to book a table?",
      timeAsk: "What time would you like the table",
      canDo: "book, move or cancel a table, answer questions about the menu and the restaurant, or take a message",
      topics: "menu, dietary needs, parking…",
      joke: "Why did the tomato blush? It saw the salad dressing! Now, how can I help you today?",
      lastStart: "the last table is at {time}",
      lateCancel: { hours: 4, text: "As it's less than 4 hours away, thank you for letting us know, it helps us offer the table to someone else." },
      timeLabel: "Time",
    },
  },
  chips: ["A table for 4 on Saturday at 7", "Do you have vegan options?", "Can I bring my own wine?", "Move my reservation", "Cancel booking {ref}", "A table for 14 on Friday"],
  can: ["Books, moves and cancels tables", "Checks how many seats are free at each time", "Answers questions about the menu and allergies", "Passes large groups to the events team", "Texts a confirmation to the guest"],
  demo: {
    services: ["a table", "a table for two", "a table for 4", "dinner for 6", "a table for 3", "a reservation for 2", "a table for five", "brunch for 4", "a table for 8", "a table for 2"],
    questions: [
      "Do you have vegan options?", "Can I bring my own wine?", "Is there parking?", "Do you have a kids menu?", "What's on the tasting menu?", "Are you open on Monday?",
      "Do you take walk-ins?", "Is there a dress code?", "Can you handle a nut allergy?", "What time is brunch?", "Is it wheelchair accessible?",
    ],
    reasons: ["a birthday party for 20", "a private dining booking", "a lost jacket", "a gift card", "my bill from last night"],
    times: ["7", "at 7pm", "8", "half past six", "7:30", "6pm", "at 8:30", "in the evening", "after 7", "the earliest you have"],
  },
};

// ---------------------------------------------------------------- home repair

const repair: Profile = {
  key: "repair",
  kind: "Home repair",
  examples: "Plumbing, electrical, handyman",
  icon: "wrench",
  accent: ["56 189 248", "52 211 153"],
  business: {
    name: "Keystone Home Repair",
    spokenName: "Keystone Home Repair",
    phone: "416-555-0180",
    address: "Serving Toronto, East York, North York, Etobicoke and Scarborough",
    refPrefix: "KH",
    minNoticeMinutes: 60,
    greeting: "Thanks for calling Keystone Home Repair. I'm the virtual dispatcher. I can book a plumber, an electrician or a handyman to visit, move or cancel a visit, or answer your questions. How can I help?",
  },
  services: [
    { name: "Plumbing visit", minutes: 240, price: 89, keywords: ["plumber", "plumbing", "leak", "leaking", "leaky", "dripping", "drip", "tap", "faucet", "toilet", "clog", "clogged", "blocked", "drain", "sink", "pipe", "pipes", "water heater", "hot water", "burst pipe", "shower"] },
    { name: "Electrical visit", minutes: 240, price: 99, keywords: ["electrician", "electrical", "outlet", "socket", "plug", "light fixture", "lights", "light switch", "switch", "breaker", "fuse", "wiring", "ceiling fan", "no power", "sparking", "light fixtures", "fixture", "fixtures", "electrical panel"] },
    { name: "Handyman visit", minutes: 240, price: 79, keywords: ["handyman", "shelf", "shelves", "tv mount", "mount a tv", "furniture assembly", "assemble", "door", "drywall", "hole in the wall", "painting", "caulking", "odd jobs", "small jobs"] },
    { name: "Appliance install", minutes: 240, price: 99, keywords: ["appliance", "install", "installation", "dishwasher", "washing machine", "washer", "dryer", "stove", "range hood", "fridge"] },
  ],
  hours: [null, { open: "08:00", close: "16:00" }, { open: "08:00", close: "16:00" }, { open: "08:00", close: "16:00" }, { open: "08:00", close: "16:00" }, { open: "08:00", close: "16:00" }, { open: "08:00", close: "12:00" }],
  knowledge: [
    {
      title: "Prices",
      text: `# Call-out fee
The call-out fee for a visit covers travel and the first 30 minutes of work. The call-out fee is $89 for plumbing, $99 for electrical, $79 for a handyman and $99 for an appliance install.
After the first 30 minutes, work is charged at $95 an hour, plus parts.
# Quotes
For bigger jobs the technician gives you a written quote before starting, and you only pay the call-out fee if you decide not to go ahead.
# Emergencies
An emergency visit for a burst pipe, flooding or a loss of power is $149, and we come in the first free window, often the same day.`,
    },
    {
      title: "Arrival windows",
      text: `# Arrival windows
We book visits in arrival windows: 8 AM to 12 PM or 12 PM to 4 PM on weekdays, and 8 AM to 12 PM on Saturdays.
The technician texts you about 30 minutes before they arrive.`,
    },
    {
      title: "Service area",
      text: `# Service area
We cover Toronto, East York, North York, Etobicoke and Scarborough. Outside those areas we add a $30 travel charge.`,
    },
    {
      title: "Emergencies and safety",
      text: `# Gas
If you smell gas, leave the building straight away and call your gas company's emergency line or 911. Don't use light switches or phones inside.
# Water leaks
For a burst pipe or a bad leak, turn off the main water valve, which is usually where the water pipe comes into the house, often in the basement.
# Sparks or burning smells
If an outlet sparks or smells of burning, switch off that circuit at the breaker panel if it's safe to do so, and don't use the outlet.`,
    },
    {
      title: "Warranty and licences",
      text: `# Warranty
Yes, we give a one-year workmanship warranty on all our work. Parts carry the maker's warranty.
# Licensed and insured
Our plumbers and electricians are licensed, and every technician is fully insured.`,
    },
    {
      title: "Cancellation policy",
      text: `# Cancellation policy
You can cancel or move a visit free of charge up to 2 hours before your arrival window starts.
If the technician is already on the way, a $49 fee may apply.`,
    },
    {
      title: "Payment",
      text: `# Payment
You pay when the job is finished, by debit, credit card or e-transfer. We email you an itemised invoice.`,
    },
    {
      title: "Before the visit",
      text: `# Before the visit
Someone over 18 needs to be at home for the visit. Please clear the area around the problem, and keep pets in another room.`,
    },
  ],
  rules: {
    key: "repair",
    step: 30,
    scheduling: { type: "windows", windows: [{ from: 8 * 60, to: 12 * 60 }, { from: 12 * 60, to: 16 * 60 }], perWindow: 4 },
    pricesFromPages: true,
    address: { prompt: "What's the address for the visit?", again: "Could you tell me the street address, with the house number? For example, 42 Maple Avenue." },
    choices: [],
    urgent: {
      keywords: ["emergency", "urgent", "urgently", "burst", "flooding", "flooded", "flood", "water everywhere", "no heat", "no power", "sparking", "sparks", "burning smell", "overflowing", "asap", "right away", "as soon as possible"],
      fee: 149,
      label: "Emergency call-out",
      lead: "I'm sorry to hear that. I'll book it as an emergency call-out, which is $149, and find you the first free window.",
    },
    safety: [
      { pattern: "\\b(smell (of )?gas|gas (leak|smell)|smells like gas)\\b", text: "If you smell gas, please leave the building now and call your gas company's emergency line or 911. Don't use light switches or phones inside." },
    ],
    words: {
      place: "our office",
      booking: "visit",
      customer: "Customer",
      team: "Our technicians are out on jobs right now",
      serviceAsk: "What do you need help with? We do {list}.",
      serviceAgain: "What kind of job is it? It can be {list}.",
      timeAsk: "Which arrival window suits you",
      canDo: "book, move or cancel a visit from a plumber, electrician or handyman, answer questions, or take a message",
      topics: "prices, warranty, service area…",
      joke: "Why did the plumber retire? He was drained! Now, how can I help you today?",
      lastStart: "our last arrival window starts at {time}",
      lateCancel: { hours: 2, text: "As it's less than 2 hours before your window, a $49 fee may apply if the technician is already on the way." },
      timeLabel: "Arrival window",
    },
  },
  chips: ["My kitchen tap is leaking, can someone come Monday?", "I have a burst pipe, it's an emergency", "How much is the call-out fee?", "Move my visit", "Cancel booking {ref}", "Do you cover Scarborough?"],
  can: ["Books plumbers, electricians and handymen", "Offers arrival windows with a free technician", "Treats burst pipes and power cuts as emergencies", "Gives safety advice straight away", "Texts a confirmation to the customer"],
  demo: {
    services: ["a plumber, my tap is leaking", "my toilet is clogged", "an electrician", "an outlet stopped working", "a handyman to mount a TV", "someone to fix a door", "a dishwasher install", "my sink is blocked", "a water heater repair", "new light fixtures"],
    questions: [
      "How much is the call-out fee?", "Do you cover Scarborough?", "Are your electricians licensed?", "Do you give a warranty?", "What are the arrival windows?", "Can I pay by e-transfer?",
      "Do you work on Sundays?", "Do I need to be home?", "Do you give quotes?", "What's your cancellation policy?",
    ],
    reasons: ["a quote for a bathroom renovation", "my invoice", "a warranty repair", "a commercial job", "the technician's arrival time"],
    addresses: ["42 Maple Avenue", "18 Birch Crescent", "7 Elm Street", "233 Queen Street East", "90 Pape Avenue", "15 Oak Drive", "301 Danforth Road", "64 Willow Lane"],
    times: ["in the morning", "in the afternoon", "the morning window", "the afternoon", "the earliest you have", "8 to 12", "after 12", "morning"],
  },
};

// ---------------------------------------------------------------- accounting office

const office: Profile = {
  key: "office",
  kind: "Professional office",
  examples: "Accounting, legal, advisers",
  icon: "briefcase",
  accent: ["129 140 248", "45 212 191"],
  business: {
    name: "Harbourview Accounting & Tax",
    spokenName: "Harbourview Accounting and Tax",
    phone: "416-555-0120",
    address: "155 Wellington Street West, Suite 2100, Toronto",
    refPrefix: "HA",
    minNoticeMinutes: 120,
    greeting: "Thank you for calling Harbourview Accounting and Tax. I'm the virtual receptionist. I can book, move or cancel a consultation, in person or by video, or answer your questions. How may I help?",
  },
  services: [
    { name: "Free intro call", minutes: 15, price: 0, keywords: ["intro call", "introductory call", "free consultation", "free call", "quick chat", "discovery call", "introduction", "new client", "first meeting"] },
    { name: "Personal tax return", minutes: 45, price: 150, keywords: ["tax return", "taxes", "personal tax", "income tax", "file my taxes", "filing", "t4", "my return", "tax"] },
    { name: "Small business consultation", minutes: 60, price: 220, keywords: ["small business", "business", "incorporation", "incorporate", "startup", "self employed", "self-employed", "sole proprietor", "corporate tax", "hst", "incorporating"] },
    { name: "Bookkeeping review", minutes: 30, price: 120, keywords: ["bookkeeping", "books", "quickbooks", "payroll", "accounts", "reconciliation"] },
    { name: "Estate and trust planning", minutes: 60, price: 250, keywords: ["estate", "trust", "will", "inheritance", "estate planning", "executor"] },
  ],
  hours: [null, { open: "09:00", close: "17:00" }, { open: "09:00", close: "17:00" }, { open: "09:00", close: "17:00" }, { open: "09:00", close: "17:00" }, { open: "09:00", close: "16:00" }, null],
  knowledge: [
    {
      title: "Fees",
      text: `# Fees
The first 15 minute intro call is free. A personal tax return consultation is $150, a small business consultation is $220, a bookkeeping review is $120, and estate and trust planning is $250.
If we prepare your return for you, the consultation fee is taken off the preparation fee.
# Payment
We send an invoice by email, payable by credit card, e-transfer or cheque within 30 days.`,
    },
    {
      title: "What to bring",
      text: `# What to bring
For a personal tax return, please bring your T4 and other tax slips, receipts for donations and medical expenses, last year's notice of assessment, and photo ID.
For a business consultation, bring your recent financial statements or bookkeeping file, and your business number if you have one.`,
    },
    {
      title: "Video meetings",
      text: `# Video meetings
Video consultations use a secure link that we email you the day before. You can join from a computer or phone, with no software to install.
You can upload documents securely through our client portal before the meeting.`,
    },
    {
      title: "Location and parking",
      text: `# Location
We're at 155 Wellington Street West, Suite 2100, connected to the PATH and a five minute walk from Union Station.
# Parking
Paid underground parking is available in the building, and we validate up to two hours.`,
    },
    {
      title: "Deadlines",
      text: `# Tax deadlines
Personal tax returns are due on April 30. If you or your spouse are self-employed, the return is due on June 15, but any tax owed is still due on April 30.
Book early in March and April, as those months fill up quickly.`,
    },
    {
      title: "Confidentiality",
      text: `# Confidentiality
Your information and everything you share with us is kept strictly confidential. Yes, our accountants are CPAs, Chartered Professional Accountants, and follow the CPA code of conduct.`,
    },
    {
      title: "Cancellation policy",
      text: `# Cancellation policy
Please give at least 24 hours' notice to cancel or move a consultation. With less notice, the consultation fee may still be charged.`,
    },
  ],
  rules: {
    key: "office",
    step: 30,
    scheduling: { type: "single" },
    choices: [
      {
        key: "mode",
        label: "Meeting",
        icon: "video",
        options: [
          { value: "In person", keywords: ["in person", "in-person", "face to face", "at your office", "at the office", "come in", "come to the office", "visit the office"], phrase: "in person" },
          { value: "Video call", keywords: ["video", "zoom", "teams", "online", "virtual", "virtually", "remotely", "from home", "video call"], phrase: "by video call" },
        ],
        when: "before",
        phrase: "{v}",
        prompt: "Would you like to meet in person at our office, or by video call?",
        again: "Should it be in person or by video call?",
      },
    ],
    words: {
      place: "the office",
      booking: "consultation",
      customer: "Client",
      team: "Our accountants are with clients right now",
      serviceAsk: "What type of consultation would you like? We offer {list}.",
      serviceAgain: "Which type of consultation is it? It can be {list}.",
      timeAsk: "What time works for you",
      canDo: "book, move or cancel a consultation, answer questions about our services, or take a message",
      topics: "fees, documents, deadlines…",
      joke: "Why don't accountants read novels? Because the only numbers in them are page numbers! Now, how can I help you today?",
      lastStart: "the latest {service} can start is {time}",
      lateCancel: { hours: 24, text: "As it was less than 24 hours away, the consultation fee may still be charged." },
      timeLabel: "Time",
    },
  },
  chips: ["Book a tax return consultation by video on Tuesday at 10", "What should I bring for my taxes?", "How much is a business consultation?", "Move my consultation", "Cancel booking {ref}", "When is the tax deadline?"],
  can: ["Books, moves and cancels consultations", "Arranges in-person or video meetings", "Answers questions about fees and documents", "Takes messages for the accountants", "Texts a confirmation to the client"],
  demo: {
    services: ["a tax return consultation", "help with my taxes", "a small business consultation", "a free intro call", "a bookkeeping review", "estate planning", "a meeting about incorporating", "my personal tax return"],
    questions: [
      "What should I bring for my taxes?", "How much is a business consultation?", "When is the tax deadline?", "Is there parking?", "How do video meetings work?", "Are you CPAs?",
      "Is my information confidential?", "Do you take e-transfer?", "Are you open on Saturday?", "What's your cancellation policy?",
    ],
    reasons: ["a CRA letter I received", "my invoice", "documents for my return", "payroll for my company", "a reassessment"],
    times: ["10", "at 11", "2pm", "in the morning", "in the afternoon", "after 3", "the earliest you have", "half past nine", "noon"],
  },
};

export const PROFILES: Profile[] = [clinic, salon, restaurant, repair, office];
export const DEFAULT_PROFILE: ProfileKey = "clinic";

export function profileFor(key: string | null | undefined): Profile {
  return PROFILES.find((p) => p.key === key) ?? clinic;
}

export function rulesFor(key: string | null | undefined): Rules {
  return profileFor(key).rules;
}

export type CardField = { key: string; label: string; icon: string; optional?: boolean };

/** The rows of the live booking card, in order, for a kind of business. */
export function cardFields(rules: Rules): CardField[] {
  const out: CardField[] = [];
  if (rules.party) out.push({ key: "party", label: rules.party.label, icon: "users" });
  else out.push({ key: "service", label: rules.key === "repair" ? "Job" : rules.key === "office" ? "Consultation" : "Service", icon: "sparkle" });
  if (rules.address) out.push({ key: "address", label: "Address", icon: "home" });
  for (const c of rules.choices.filter((c) => c.when === "before")) out.push({ key: `extras.${c.key}`, label: c.label, icon: c.icon });
  out.push({ key: "day", label: "Day", icon: "calendar" });
  out.push({ key: "time", label: rules.words.timeLabel, icon: "clock" });
  for (const c of rules.choices.filter((c) => c.when === "after")) out.push({ key: `extras.${c.key}`, label: c.label, icon: c.icon });
  if (rules.urgent) out.push({ key: "extras.priority", label: "Priority", icon: "bolt", optional: true });
  out.push({ key: "name", label: "Name", icon: "user" });
  out.push({ key: "phone", label: "Phone", icon: "phone" });
  return out;
}
