# AI Voice Front Desk

**An AI receptionist for any business that runs on bookings. It answers your phone and website calls, books, moves and cancels appointments, reservations and visits, answers questions and takes messages, day and night.**

**Live demo:** coming soon

Callers simply talk to it, as they would to a person at your front desk. It checks your calendar, offers free times, makes the booking, reads the details back and sends the caller a confirmation text. You see every call, booking and message in your own dashboard.

It comes set up with five example businesses, so you can try it as one like yours:

| | Example business | What a booking needs |
|---|---|---|
| **Clinic** | Lakeside Physio & Sports Clinic | the treatment, day and time |
| **Salon & spa** | Silverleaf Salon & Spa | the service, and the stylist if the caller has a favourite |
| **Restaurant** | The Copper Fig | how many guests, day, time and a seating preference |
| **Home repair** | Keystone Home Repair | the job, the address and an arrival window, with emergency call-outs |
| **Professional office** | Harbourview Accounting & Tax | the type of consultation, and whether to meet in person or by video |

The same desk suits dental and beauty practices, barbers, spas, cafés, cleaners, electricians, garages, tutors, law offices, consultants and similar businesses.

![Choosing a restaurant and booking a table by conversation](docs/screenshots/demo.gif)

## What it does

- **Answers every call, at any hour.** Evenings, weekends and busy times are covered. In the demo data, about a quarter of calls arrive while the business is closed.
- **Books by conversation.** Callers say things in their own words, such as "a table for four on Saturday at seven", "a haircut with Maya on Friday afternoon" or "my kitchen tap is leaking, can someone come on Monday?". The desk asks for one missing detail at a time.
- **Follows the way your business works.** A clinic never double-books a room. A salon checks the stylist the caller asks for. A restaurant counts the seats already taken at each time. A repair service books arrival windows and has a limit on visits per window.
- **Offers other times when it's full.** When a time is taken, the business is closed or the room is full, it offers the nearest free times instead.
- **Handles emergencies and safety.** For a repair service, a burst pipe or a power cut is booked as an emergency call-out in the first free window, with its fee explained. Anyone who mentions a gas smell is told straight away to leave the building and call for help.
- **Passes on what it shouldn't handle alone.** Large groups, requests for a person and questions it can't answer become a call-back request for your team.
- **Moves and cancels bookings safely.** The caller gives the booking reference, and the desk checks it against the phone number or name on the booking before changing anything. Late cancellations get a reminder of your cancellation policy.
- **Answers questions from your own information**, such as prices, parking, menus and allergies, patch tests, documents to bring, warranties or service areas. It can do this in the middle of a booking and then carry on where it left off.
- **Sends confirmation texts** whenever a booking is made, moved or cancelled.
- **Writes a short summary of every call**, for example: "Ana booked a table for 4 (window seating) for Sat 2 Jan at 5:30 PM. Asked about parking."

## Screenshots

<p><img src="docs/screenshots/01-business-picker.png" alt="Choosing the kind of business on the call screen"></p>

**Choose a business, then call it.** The call screen opens on the clinic. The cards at the top switch to any of the other example businesses, each with its own name, colours, services and booking card.

| | |
|---|---|
| ![Restaurant, during the call](docs/screenshots/02-restaurant-mid-call.png) **Restaurant, during the call.** Saturday at 7 is full, so the desk offers the nearest times with enough seats. | ![Restaurant, booked](docs/screenshots/02-restaurant-confirmed.png) **Restaurant, booked:** guests, time, seating, reference and the confirmation text. |
| ![Home repair, during the call](docs/screenshots/03-repair-mid-call.png) **Home repair, during the call.** The desk asks for the address, then offers arrival windows. | ![Home repair, booked](docs/screenshots/03-repair-confirmed.png) **Home repair, booked** in an arrival window. |
| ![Salon, during the call](docs/screenshots/04-salon-mid-call.png) **Salon, during the call.** Maya is busy at 11, so the desk offers Maya's free times. | ![Salon, booked](docs/screenshots/04-salon-confirmed.png) **Salon, booked** with the stylist the caller asked for. |
| ![A question answered](docs/screenshots/05-office-question.png) **A question answered** from the accounting office's own pages. | ![The call list](docs/screenshots/08-calls.png) **Every call,** with its outcome and summary. |
| ![Restaurant dashboard](docs/screenshots/06-dashboard-restaurant.png) **The restaurant's dashboard:** calls, reservations, questions, after-hours calls and staff time saved. | ![Repair dashboard](docs/screenshots/07-dashboard-repair.png) **The repair service's dashboard.** The sidebar switches between businesses. |
| ![One call](docs/screenshots/09-call-detail.png) **One call:** the full conversation, the booking made and the text sent. | ![Restaurant calendar](docs/screenshots/10-calendar-restaurant.png) **The restaurant's week:** seats taken out of 40 at every half hour. |
| ![Repair calendar](docs/screenshots/11-calendar-repair.png) **The repair service's week:** visits in each arrival window, with emergencies marked. | ![Salon calendar](docs/screenshots/12-calendar-salon.png) **The salon's week,** with a column for each stylist. |
| ![Call-backs](docs/screenshots/13-call-backs.png) **Call-backs** waiting for your team. | ![What it knows](docs/screenshots/14-what-it-knows.png) **What it knows:** add text or import a page from your website. |
| ![Settings](docs/screenshots/15-settings.png) **Settings:** greeting, opening hours, services, and how bookings work for this kind of business. | ![A booking on a phone](docs/screenshots/16b-mobile-booking.png) **On a phone,** the booking card fills in below the call. |

<p align="center"><img src="docs/screenshots/16-mobile.png" alt="The call screen on a phone" width="300"></p>

## Main features

**For callers**
- Talk naturally in the browser, or type instead on any device.
- Tap the glowing orb to interrupt the desk while it is speaking.
- See live captions, a transcript and a booking card that fills in as they talk.
- Receive a confirmation text with a booking reference.

**For you, the business owner**
- An overview of calls today and this week, bookings made, questions answered, call-backs waiting, average call length, after-hours calls and estimated staff time saved.
- Charts of calls by hour and of call outcomes.
- A list of every call with its transcript and summary.
- A weekly calendar drawn the way your business fills up: appointments by time, stylists side by side, seats per time slot, or visits per arrival window. Bookings can be cancelled from here.
- A call-back list that you can mark as Called or Done.
- Pages of information the desk answers from, which you can add to at any time.
- Settings for your greeting, opening hours, services, prices and the other words callers use for each service.
- Optional password protection for the dashboard.

## How to try it

You need [Node.js](https://nodejs.org) version 18 or newer.

```bash
npm install
cp .env.example .env
npx prisma db push
npm run db:seed
npm run dev
```

Then open **http://localhost:3000** in **Google Chrome or Microsoft Edge**, choose a business at the top and press **Start call**. Allow the microphone when the browser asks. The owner's dashboard is at **http://localhost:3000/desk**.

### Demo notes

- Voice input works in Chrome, Edge and Safari, including Safari on iPhone and iPad. In browsers without it, such as Firefox, the page says so, and you can type instead while the desk still speaks its replies. On an iPhone without voice input, the page suggests the keyboard's own microphone key.
- The quick buttons under the orb start common requests for each business, such as "A table for 4 on Saturday at 7" or "I have a burst pipe, it's an emergency".
- To try moving or cancelling, use the demo booking reference and phone number shown under the quick buttons.
- The demo data contains about three weeks of realistic calls for each business. Each one is a real conversation with the desk, so the dashboard looks as it would after a few weeks of use. Running `npm run db:seed` again starts fresh.
- Confirmation texts are saved and shown in the dashboard. They are sent to callers only once a text message service is connected (see below).
- The example businesses are in Toronto. To use another time zone, change `APP_TIME_ZONE` in `.env`.
- To protect the dashboard with a password, set `DASHBOARD_PASSWORD` in `.env`. The call screen stays open to callers.

## Put it online for free

The app can run on **Vercel** (free Hobby plan) with a free **Neon** database. Neither needs a credit card.

1. Sign in at **vercel.com** and choose **Add New → Project**. Import this GitHub repository.
2. Before the first deploy, open **Storage** and add **Neon Postgres** to the project. This creates the database and adds its addresses to the project for you.
3. Under **Settings → Environment Variables**, add:
   - `DEMO_MODE` = `1`, so visitors can look around the dashboard but cannot change anything;
   - `CRON_SECRET` = any long random text, which protects the daily reset of the demo data;
   - any of your own settings from `.env.example` that you use, such as `DASHBOARD_PASSWORD` or `APP_TIME_ZONE`.
4. Press **Deploy**. The first deploy creates the tables and fills them with the demo businesses.

The demo data resets itself once a day, so the dates always look current and anything visitors booked is cleared. In demo mode, callers can still make, move and cancel bookings on the call screen, with a limit on how many each visitor can make in an hour.

## Connect a real phone number

The desk is ready to answer a real phone line. To do this you need an account with a phone provider such as Twilio, which is a paid service, and the app must be online at a public web address.

1. Buy a phone number from your provider (or move your existing number to it).
2. In the number's settings, set what happens when a call comes in to **your web address followed by `/api/phone`**, sent by HTTP POST. To answer as one of the other businesses, add its name, for example `/api/phone?b=salon` (the names are `clinic`, `salon`, `restaurant`, `repair` and `office`).
3. Add your provider's auth token as `TWILIO_AUTH_TOKEN` and your public web address as `PUBLIC_URL`. The desk then refuses any request that does not genuinely come from your provider.

Phone callers then talk to the same front desk. It recognises the number they are calling from and can offer to send the confirmation to it. Phone calls appear in the dashboard beside website calls.

**Confirmation texts:** to send them by SMS or WhatsApp, set `CONFIRMATION_WEBHOOK_URL` to an address that your text message provider (or an automation tool) gives you. Each confirmation is sent there with the phone number and the message.

**Smarter wording (optional):** if you set `AI_API_KEY`, an AI service rewords answers to questions so they sound even more natural. It never makes booking decisions, and the desk works fully without it.

## For developers

- **Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Prisma (SQLite locally, Postgres when hosted), zod and Vitest. No paid services are needed.
- **Business profiles:** `src/lib/desk/profiles.ts` describes each kind of business as data: services, hours, pages, quick requests, the booking details it collects (party size, address, choice slots such as a stylist or meeting type, urgency), how capacity works (`single`, `staff`, `covers`, `windows`) and its wording. A new kind of business is a new profile. Several businesses share one database, each row carrying `businessId`; `?b=<slug>` and a cookie choose the one shown.
- **Conversation engine:** `src/lib/desk/` holds pure, tested modules. `parse.ts` extracts services, dates, times, party sizes, addresses, choices, names, phone numbers and references. `intent.ts` detects intent. `engine.ts` is the state machine `step(state, utterance, ctx)`, returning `{ reply, state, events }`, with the capacity checks. `knowledge.ts` and `search.ts` answer questions with BM25 ranking. `summary.ts`, `confirm.ts` and `wording.ts` write summaries and texts.
- **Storage and calls:** `store.ts` runs calls against the database; all call state lives there, so any server instance can take the next turn. Bookings are re-checked against capacity inside a serializable transaction. `phone.ts` and `twilio.ts` provide the TwiML webhook and the `X-Twilio-Signature` check.
- **Voice in the browser:** `src/components/call/voice.ts` uses the Web Speech API for listening, `speechSynthesis` for speaking and a Web Audio analyser for the orb, with iOS Safari handling (speech and audio unlocked inside the tap, no second microphone stream beside recognition, tap-to-talk fallback). `?demoState=speaking|listening|thinking` holds the orb in a state, for screenshots only.
- **Database:** `scripts/prepare-db.mjs` uses `prisma/schema.prisma` (SQLite) or, when `DATABASE_URL` starts with `postgres`, writes `prisma/postgres/schema.prisma` and uses that (`directUrl` from `DATABASE_URL_UNPOOLED` when set). `npm run vercel-build` generates the client, pushes the schema, seeds only an empty database, then builds. `src/lib/desk/demoData.ts` seeds all five businesses with batched inserts in a few seconds.
- **Public demo:** `DEMO_MODE=1` refuses every dashboard change on the server and shows a banner. `/api/cron/reset-demo` (daily, see `vercel.json`) needs `Authorization: Bearer $CRON_SECRET`. Public endpoints have in-memory per-instance rate limits, request size limits, and per-visitor hourly limits on calls and bookings kept in the `Quota` table.
- **APIs:** `POST /api/call` with `{action: "start", business} | {action: "say", callId, text} | {action: "end", callId}`, and `POST /api/phone[?b=slug]` (form-encoded `CallSid`, `SpeechResult`, `From`, `CallStatus`).
- **Checks:** `npm test` (Vitest on SQLite; set `TEST_DATABASE_URL=postgresql://…` to run the same tests on Postgres), `npx tsc --noEmit`, `npm run lint` and `npm run build`.
- **Settings:** see `.env.example`.
