// The demo business: Lakeside Physio & Sports Clinic. Used by the demo data
// and by the tests.

export const CLINIC = {
  name: "Lakeside Physio & Sports Clinic",
  spokenName: "Lakeside Physio and Sports Clinic",
  phone: "416-555-0100",
  address: "220 Lakeshore Boulevard West, Toronto",
  refPrefix: "LK",
  minNoticeMinutes: 60,
};

export const SERVICES = [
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
];

/** Index 0 = Sunday. Times as "HH:MM"; null when closed. */
export const HOURS: ({ open: string; close: string } | null)[] = [
  null,
  { open: "08:00", close: "19:00" },
  { open: "08:00", close: "19:00" },
  { open: "08:00", close: "19:00" },
  { open: "08:00", close: "19:00" },
  { open: "08:00", close: "19:00" },
  { open: "09:00", close: "13:00" },
];

export const GREETING = "Thanks for calling Lakeside Physio and Sports Clinic. I'm the virtual front desk, and I can book, move or cancel appointments or answer your questions. How can I help you today?";

export const KNOWLEDGE: { title: string; text: string }[] = [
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
];
