# AI Voice Front Desk

**An AI receptionist for your business. It answers your phone and website calls, books appointments, answers questions and takes messages, day and night.**

Callers simply talk to it, as they would to a person at your front desk. It checks your calendar, offers free times, books the appointment, reads the details back, and sends the caller a confirmation text. You see every call, booking and message in your own dashboard.

The demo is set up for **Lakeside Physio & Sports Clinic**, a sample physiotherapy clinic. It suits any business that runs on appointments: clinics, dental and beauty practices, salons, repair shops and similar.

![A full booking call](docs/screenshots/demo.gif)

## What it does

- **Answers every call, at any hour.** Evenings, weekends and busy times are covered. In the demo data, more than a quarter of calls arrive while the clinic is closed.
- **Books appointments by conversation.** The caller can say things in their own words, such as "a massage on Monday after work" or "tomorrow at half past four". It asks for one missing detail at a time.
- **Never double-books.** It knows your opening hours and how long each service takes. When a time is taken or the clinic is closed, it offers the nearest free times instead.
- **Moves and cancels bookings safely.** The caller gives the booking reference, and the desk checks it against the phone number or name on the booking before changing anything. Late cancellations get a reminder of your cancellation policy.
- **Answers questions from your own information**, such as prices, insurance, parking, what to bring, location and accessibility. It can do this in the middle of a booking and then carry on where it left off.
- **Takes messages.** When a caller asks for a person, or when it cannot help, it takes their name, number and reason, and adds them to your call-back list.
- **Sends confirmation texts** whenever a booking is made, moved or cancelled.
- **Writes a short summary of every call**, for example: "Priya booked a Sports massage for Mon 28 Dec at 11 AM. Asked about parking."

## Screenshots

| | |
|---|---|
| ![The call screen](docs/screenshots/01-call-screen.png) **The call screen.** Callers talk to the glowing orb, or type instead. | ![While the desk speaks](docs/screenshots/02-call-speaking.png) **While the desk speaks.** Live captions appear, and the booking card fills in as details are given. |
| ![While the desk listens](docs/screenshots/03-call-listening.png) **While the desk listens.** The orb follows the caller's voice. | ![Booking confirmed](docs/screenshots/04-booking-confirmed.png) **Booking confirmed,** with its reference number and the confirmation text. |
| ![A question answered](docs/screenshots/05-question-answered.png) **A question answered** from the clinic's own information. | ![Dashboard overview](docs/screenshots/06-dashboard-overview.png) **Your dashboard:** calls, bookings, questions, after-hours calls and staff time saved. |
| ![All calls](docs/screenshots/07-calls.png) **Every call,** with its outcome and summary. | ![One call](docs/screenshots/08-call-detail.png) **One call:** the full conversation, the booking made and the text sent. |
| ![Bookings calendar](docs/screenshots/09-bookings-calendar.png) **The week's calendar,** with the bookings the desk made marked. | ![Call-backs](docs/screenshots/10-call-backs.png) **Call-backs** waiting for your team. |
| ![What it knows](docs/screenshots/11-what-it-knows.png) **What it knows:** add text or import a page from your website. | ![Settings](docs/screenshots/12-settings.png) **Settings:** greeting, opening hours and services. |

<p align="center"><img src="docs/screenshots/13-mobile.png" alt="The call screen on a phone" width="300"></p>

## Main features

**For callers**
- Talk naturally in the browser, or type instead on any device.
- Tap the orb to interrupt the desk while it is speaking.
- See live captions, a transcript and a booking card that fills in as they talk.
- Receive a confirmation text with a booking reference.

**For you, the business owner**
- An overview of calls today and this week, bookings made, questions answered, call-backs waiting, average call length, after-hours calls and estimated staff time saved.
- Charts of calls by hour and of call outcomes.
- A list of every call with its transcript and summary.
- A weekly calendar of bookings, with the option to cancel a booking.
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

Then open **http://localhost:3000** in **Google Chrome or Microsoft Edge** and press **Start call**. Allow the microphone when the browser asks. The owner's dashboard is at **http://localhost:3000/desk**.

### Demo notes

- Voice input works in Chrome, Edge and Safari. In browsers without it, such as Firefox, the page says so, and you can type instead while the desk still speaks its replies.
- The quick buttons under the orb start common requests, such as "Book a sports massage tomorrow at 5" or "Do you take insurance?".
- To try moving or cancelling, use the demo booking reference and phone number shown under the quick buttons.
- The demo data contains about three weeks of realistic calls. Each one is a real conversation with the desk, so the dashboard looks as it would after a few weeks of use. Running `npm run db:seed` again starts fresh.
- Confirmation texts are saved and shown in the dashboard. They are sent to callers only once a text message service is connected (see below).
- The demo clinic is in Toronto. To use another time zone, change `APP_TIME_ZONE` in `.env`.
- To protect the dashboard with a password, set `DASHBOARD_PASSWORD` in `.env`. The call screen stays open to callers.

## Connect a real phone number

The desk is ready to answer a real phone line. To do this you need an account with a phone provider such as Twilio, which is a paid service, and the app must be online at a public web address.

1. Buy a phone number from your provider (or move your existing number to it).
2. In the number's settings, set what happens when a call comes in to **your web address followed by `/api/phone`**, sent by HTTP POST.
3. Add your provider's auth token as `TWILIO_AUTH_TOKEN` and your public web address as `PUBLIC_URL` in `.env`. The desk then refuses any request that does not genuinely come from your provider.

Phone callers then talk to the same front desk. It recognises the number they are calling from and can offer to send the confirmation to it. Phone calls appear in the dashboard beside website calls.

**Confirmation texts:** to send them by SMS or WhatsApp, set `CONFIRMATION_WEBHOOK_URL` to an address that your text message provider (or an automation tool) gives you. Each confirmation is sent there with the phone number and the message.

**Smarter wording (optional):** if you set `AI_API_KEY`, an AI service rewords answers to questions so they sound even more natural. It never makes booking decisions, and the desk works fully without it.

## For developers

- **Stack:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Prisma with SQLite, zod and Vitest. No paid services are needed.
- **Conversation engine:** `src/lib/desk/` contains pure, tested modules. `parse.ts` extracts the service, date, time, name, phone number and booking reference. `intent.ts` detects intent. `engine.ts` holds the state machine `step(state, utterance, ctx)`, which returns `{ reply, state, events }` and checks availability. `knowledge.ts` and `search.ts` answer questions using BM25 ranking. `summary.ts` writes call summaries.
- **Storage and calls:** `store.ts` runs calls against the database. Bookings are checked again inside a transaction so that two callers cannot take the same time. `phone.ts` and `twilio.ts` provide the TwiML webhook and the `X-Twilio-Signature` check. `confirm.ts` handles confirmation texts.
- **Voice in the browser:** `src/components/call/` uses the Web Speech API for listening, `speechSynthesis` for speaking, and a Web Audio `AnalyserNode` to drive the canvas orb. `?demoState=speaking|listening|thinking` holds the orb in a state, for screenshots only.
- **APIs:** `POST /api/call` with `{action: "start" | "say" | "end"}`, and `POST /api/phone` (form-encoded `CallSid`, `SpeechResult`, `From`, `CallStatus`). Both have a simple in-memory rate limit.
- **Checks:** `npm test` (Vitest, using its own `test.db`), `npx tsc --noEmit`, `npm run lint` and `npm run build`.
- **Settings:** see `.env.example` (`DATABASE_URL`, `APP_TIME_ZONE`, `DASHBOARD_PASSWORD`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `TWILIO_AUTH_TOKEN`, `CONFIRMATION_WEBHOOK_URL`, `PUBLIC_URL`).
