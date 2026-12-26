"use server";

// Changes the owner makes in the dashboard. Each one works on the business
// being shown. In public demo mode (DEMO_MODE=1) every change is refused here
// on the server, with a message shown on the page, not just hidden buttons.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { DEMO_REFUSAL, isDemo, visitorIp } from "@/lib/demo";
import { allow } from "@/lib/limit";
import { confirmationText, sendConfirmation } from "@/lib/desk/confirm";
import { chunkText } from "@/lib/desk/search";
import { rulesOfBusiness } from "@/lib/desk/store";
import { fetchPage, PageError } from "@/lib/fetchPage";
import { appTimeZone } from "@/lib/desk/time";

const fail = (path: string, message: string): never => redirect(`${path}?error=${encodeURIComponent(message)}`);

/** Every change goes through here first: demo mode, a per-visitor limit, and the business it's for. */
async function guard(path: string, form: FormData) {
  if (isDemo()) fail(path, DEMO_REFUSAL);
  // In-memory, so it counts per server instance; enough to stop a flood from one page.
  if (!allow(`action:${visitorIp(headers())}`, 30, 60_000)) fail(path, "Too many changes at once. Please wait a moment and try again.");
  const business = await currentBusiness(String(form.get("b") ?? "") || null);
  if (!business) return fail(path, "There is no business to change yet.");
  return business;
}

const Id = z.coerce.number().int().positive();

export async function cancelBooking(form: FormData) {
  const business = await guard("/desk/bookings", form);
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return;
  const b = await prisma.booking.findFirst({ where: { id: id.data, businessId: business.id } });
  if (!b || b.status === "Cancelled") return;
  await prisma.booking.update({ where: { id: b.id }, data: { status: "Cancelled" } });
  const body = confirmationText("cancelled", b, appTimeZone(), business.name, business.phone, rulesOfBusiness(business));
  const m = await prisma.message.create({ data: { businessId: business.id, to: b.phone, body, bookingId: b.id } });
  const status = await sendConfirmation({ to: b.phone, message: body, booking: { ref: b.ref, service: b.serviceName, start: b.start.toISOString(), status: "cancelled" } });
  if (status !== "Recorded") await prisma.message.update({ where: { id: m.id }, data: { status } });
  revalidatePath("/desk/bookings");
}

const CallbackStatus = z.enum(["Waiting", "Called", "Done"]);

export async function setCallbackStatus(form: FormData) {
  const business = await guard("/desk/callbacks", form);
  const status = CallbackStatus.safeParse(form.get("status"));
  const id = Id.safeParse(form.get("id"));
  if (!status.success || !id.success) return;
  await prisma.callback.updateMany({ where: { id: id.data, businessId: business.id }, data: { status: status.data } });
  revalidatePath("/desk/callbacks");
  revalidatePath("/desk");
}

async function learn(businessId: number, title: string, text: string, url: string | null) {
  const chunks = chunkText(text);
  if (!chunks.length) throw new PageError("There is no text to learn from.");
  await prisma.source.create({ data: { businessId, title: title.slice(0, 200), url, text, chunks: { create: chunks } } });
}

export async function addText(form: FormData) {
  const business = await guard("/desk/knowledge", form);
  const parsed = z.object({ title: z.string().trim().min(1).max(200), text: z.string().trim().min(10).max(50_000) }).safeParse({ title: form.get("title"), text: form.get("text") });
  if (!parsed.success) fail("/desk/knowledge", "Please give the page a title and at least a sentence of text.");
  else await learn(business.id, parsed.data.title, parsed.data.text, null);
  revalidatePath("/desk/knowledge");
  redirect("/desk/knowledge?added=1");
}

export async function importUrl(form: FormData) {
  const business = await guard("/desk/knowledge", form);
  const url = z.string().trim().max(2000).safeParse(form.get("url") ?? "");
  let error = "";
  try {
    if (!url.success) throw new PageError("That address is too long.");
    const page = await fetchPage(url.data);
    await learn(business.id, page.title || page.url, page.text.slice(0, 50_000), page.url);
  } catch (err) {
    error = err instanceof PageError ? err.message : "That page couldn't be read.";
  }
  revalidatePath("/desk/knowledge");
  redirect(error ? `/desk/knowledge?error=${encodeURIComponent(error)}` : "/desk/knowledge?added=1");
}

export async function deleteSource(form: FormData) {
  const business = await guard("/desk/knowledge", form);
  const id = Id.safeParse(form.get("id"));
  if (id.success) await prisma.source.deleteMany({ where: { id: id.data, businessId: business.id } });
  revalidatePath("/desk/knowledge");
}

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function saveSettings(form: FormData) {
  const business = await guard("/desk/settings", form);
  const parsed = z
    .object({ name: z.string().trim().min(1).max(120), spokenName: z.string().trim().min(1).max(160), greeting: z.string().trim().min(10).max(600), phone: z.string().trim().max(40) })
    .safeParse({ name: form.get("name"), spokenName: form.get("spokenName"), greeting: form.get("greeting"), phone: form.get("phone") });
  if (!parsed.success) fail("/desk/settings", "Please fill in the business name and a greeting of at least a sentence.");
  else await prisma.business.update({ where: { id: business.id }, data: parsed.data });
  revalidatePath("/", "layout");
  redirect("/desk/settings?saved=details");
}

export async function saveHours(form: FormData) {
  const business = await guard("/desk/settings", form);
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    weekday: d,
    closed: form.get(`closed-${d}`) === "on",
    open: String(form.get(`open-${d}`) ?? "09:00"),
    close: String(form.get(`close-${d}`) ?? "17:00"),
  }));
  // Check every day first, so a mistake saves nothing.
  if (days.some((d) => !d.closed && (!Time.safeParse(d.open).success || !Time.safeParse(d.close).success || d.open >= d.close))) {
    fail("/desk/settings", "Each open day needs an opening time before its closing time.");
  }
  await prisma.$transaction(
    days.map((d) => prisma.openingHours.upsert({ where: { businessId_weekday: { businessId: business.id, weekday: d.weekday } }, update: d, create: { ...d, businessId: business.id } })),
  );
  revalidatePath("/", "layout");
  redirect("/desk/settings?saved=hours");
}

const ServiceForm = z.object({
  name: z.string().trim().min(1).max(80),
  minutes: z.coerce.number().int().min(5).max(480),
  price: z.coerce.number().int().min(0).max(100_000),
  keywords: z.string().trim().max(1000),
});

export async function saveService(form: FormData) {
  const business = await guard("/desk/settings", form);
  const parsed = ServiceForm.safeParse({ name: form.get("name"), minutes: form.get("minutes"), price: form.get("price"), keywords: form.get("keywords") ?? "" });
  if (!parsed.success) return fail("/desk/settings", "A service needs a name, a length in minutes and a price.");
  const id = Number(form.get("id"));
  const active = form.get("active") === "on";
  if (id) await prisma.service.updateMany({ where: { id, businessId: business.id }, data: { ...parsed.data, active } });
  else await prisma.service.create({ data: { ...parsed.data, businessId: business.id, active: true, sort: await prisma.service.count({ where: { businessId: business.id } }) } });
  revalidatePath("/", "layout");
  redirect("/desk/settings?saved=services");
}

