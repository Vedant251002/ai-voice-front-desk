"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { confirmationText, sendConfirmation } from "@/lib/desk/confirm";
import { chunkText } from "@/lib/desk/search";
import { fetchPage, PageError } from "@/lib/fetchPage";
import { appTimeZone } from "@/lib/desk/time";

export async function cancelBooking(form: FormData) {
  const id = Number(form.get("id"));
  const b = await prisma.booking.findUnique({ where: { id } });
  if (!b || b.status === "Cancelled") return;
  await prisma.booking.update({ where: { id }, data: { status: "Cancelled" } });
  const business = await prisma.business.findFirst();
  const body = confirmationText("cancelled", b, appTimeZone(), business?.name ?? "", business?.phone ?? "");
  const m = await prisma.message.create({ data: { to: b.phone, body, bookingId: b.id } });
  const status = await sendConfirmation({ to: b.phone, message: body, booking: { ref: b.ref, service: b.serviceName, start: b.start.toISOString(), status: "cancelled" } });
  if (status !== "Recorded") await prisma.message.update({ where: { id: m.id }, data: { status } });
  revalidatePath("/desk/bookings");
}

const CallbackStatus = z.enum(["Waiting", "Called", "Done"]);

export async function setCallbackStatus(form: FormData) {
  const status = CallbackStatus.safeParse(form.get("status"));
  if (!status.success) return;
  await prisma.callback.update({ where: { id: Number(form.get("id")) }, data: { status: status.data } });
  revalidatePath("/desk/callbacks");
  revalidatePath("/desk");
}

async function learn(title: string, text: string, url: string | null) {
  const chunks = chunkText(text);
  if (!chunks.length) throw new PageError("There is no text to learn from.");
  await prisma.source.create({ data: { title: title.slice(0, 200), url, text, chunks: { create: chunks } } });
}

export async function addText(form: FormData) {
  const parsed = z.object({ title: z.string().trim().min(1).max(200), text: z.string().trim().min(10).max(50_000) }).safeParse({ title: form.get("title"), text: form.get("text") });
  if (!parsed.success) redirect("/desk/knowledge?error=" + encodeURIComponent("Please give the page a title and at least a sentence of text."));
  await learn(parsed.data.title, parsed.data.text, null);
  revalidatePath("/desk/knowledge");
  redirect("/desk/knowledge?added=1");
}

export async function importUrl(form: FormData) {
  const url = String(form.get("url") ?? "").trim();
  let error = "";
  try {
    const page = await fetchPage(url);
    await learn(page.title || page.url, page.text.slice(0, 50_000), page.url);
  } catch (err) {
    error = err instanceof PageError ? err.message : "That page couldn't be read.";
  }
  revalidatePath("/desk/knowledge");
  redirect(error ? `/desk/knowledge?error=${encodeURIComponent(error)}` : "/desk/knowledge?added=1");
}

export async function deleteSource(form: FormData) {
  await prisma.source.delete({ where: { id: Number(form.get("id")) } }).catch(() => undefined);
  revalidatePath("/desk/knowledge");
}

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export async function saveSettings(form: FormData) {
  const parsed = z
    .object({ name: z.string().trim().min(1).max(120), spokenName: z.string().trim().min(1).max(160), greeting: z.string().trim().min(10).max(600), phone: z.string().trim().max(40) })
    .safeParse({ name: form.get("name"), spokenName: form.get("spokenName"), greeting: form.get("greeting"), phone: form.get("phone") });
  if (!parsed.success) redirect("/desk/settings?error=" + encodeURIComponent("Please fill in the business name and a greeting of at least a sentence."));
  const b = await prisma.business.findFirst();
  if (b) await prisma.business.update({ where: { id: b.id }, data: parsed.data });
  else await prisma.business.create({ data: parsed.data });
  revalidatePath("/", "layout");
  redirect("/desk/settings?saved=details");
}

export async function saveHours(form: FormData) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    weekday: d,
    closed: form.get(`closed-${d}`) === "on",
    open: String(form.get(`open-${d}`) ?? "09:00"),
    close: String(form.get(`close-${d}`) ?? "17:00"),
  }));
  // Check every day first, so a mistake saves nothing.
  if (days.some((d) => !d.closed && (!Time.safeParse(d.open).success || !Time.safeParse(d.close).success || d.open >= d.close))) {
    redirect("/desk/settings?error=" + encodeURIComponent("Each open day needs an opening time before its closing time."));
  }
  for (const d of days) await prisma.openingHours.upsert({ where: { weekday: d.weekday }, update: d, create: d });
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
  const parsed = ServiceForm.safeParse({ name: form.get("name"), minutes: form.get("minutes"), price: form.get("price"), keywords: form.get("keywords") ?? "" });
  if (!parsed.success) redirect("/desk/settings?error=" + encodeURIComponent("A service needs a name, a length in minutes and a price."));
  const id = Number(form.get("id"));
  const active = form.get("active") === "on";
  if (id) await prisma.service.update({ where: { id }, data: { ...parsed.data, active } });
  else await prisma.service.create({ data: { ...parsed.data, active: true, sort: await prisma.service.count() } });
  revalidatePath("/", "layout");
  redirect("/desk/settings?saved=services");
}
