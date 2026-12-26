import { saveHours, saveService, saveSettings } from "../actions";
import { prisma } from "@/lib/db";
import { appTimeZone, WEEKDAYS } from "@/lib/desk/time";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: { error?: string; saved?: string } }) {
  const [business, hours, services] = await Promise.all([prisma.business.findFirst(), prisma.openingHours.findMany(), prisma.service.findMany({ orderBy: [{ sort: "asc" }, { id: "asc" }] })]);
  return (
    <div className="space-y-6">
      <div>
        <p className="label">How the desk introduces itself and what it can book</p>
        <h1 className="mt-1 text-2xl font-semibold">Settings</h1>
      </div>
      {searchParams.error && <p className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{searchParams.error}</p>}
      {searchParams.saved && <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">Saved. New calls use it straight away.</p>}

      <div className="grid gap-5 lg:grid-cols-2">
        <form action={saveSettings} className="card space-y-3 p-5">
          <p className="label">Business</p>
          <label className="block text-sm text-slate-300">
            Name
            <input name="name" className="input mt-1" defaultValue={business?.name} required />
          </label>
          <label className="block text-sm text-slate-300">
            Name as spoken
            <input name="spokenName" className="input mt-1" defaultValue={business?.spokenName} required />
          </label>
          <label className="block text-sm text-slate-300">
            Phone number shown in texts
            <input name="phone" className="input mt-1" defaultValue={business?.phone} />
          </label>
          <label className="block text-sm text-slate-300">
            Greeting
            <textarea name="greeting" className="input mt-1 min-h-[96px]" defaultValue={business?.greeting} required />
          </label>
          <button className="btn-primary">Save details</button>
        </form>

        <form action={saveHours} className="card p-5">
          <p className="label">Opening hours</p>
          <p className="mt-1 text-xs text-slate-500">Time zone: {appTimeZone()} (set APP_TIME_ZONE to change it)</p>
          <div className="mt-3 space-y-2">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const h = hours.find((x) => x.weekday === d);
              return (
                <div key={d} className="flex items-center gap-3 text-sm">
                  <span className="w-24 text-slate-300">{WEEKDAYS[d]}</span>
                  <input type="time" name={`open-${d}`} defaultValue={h?.open ?? "09:00"} className="input w-auto py-1.5" aria-label={`${WEEKDAYS[d]} opens`} />
                  <span className="text-slate-500">to</span>
                  <input type="time" name={`close-${d}`} defaultValue={h?.close ?? "17:00"} className="input w-auto py-1.5" aria-label={`${WEEKDAYS[d]} closes`} />
                  <label className="ml-auto flex items-center gap-2 text-slate-400">
                    <input type="checkbox" name={`closed-${d}`} defaultChecked={h?.closed ?? false} className="accent-fuchsia-500" /> Closed
                  </label>
                </div>
              );
            })}
          </div>
          <button className="btn-primary mt-4">Save hours</button>
        </form>
      </div>

      <div className="card p-5">
        <p className="label">Services the desk can book</p>
        <p className="mt-1 text-xs text-slate-500">Other words callers use (comma separated) help the desk understand them, e.g. “massage, deep tissue”. Start a word with ~ for a symptom such as “~back pain”.</p>
        <div className="mt-4 space-y-3">
          {[...services, null].map((s) => (
            <form key={s?.id ?? "new"} action={saveService} className="grid items-center gap-2 rounded-xl bg-white/[0.03] p-3 md:grid-cols-[1.3fr_90px_90px_2fr_auto_auto]">
              <input type="hidden" name="id" value={s?.id ?? ""} />
              <input name="name" className="input" defaultValue={s?.name} placeholder="New service name" required aria-label="Service name" />
              <label className="relative">
                <input name="minutes" type="number" min={5} max={480} className="input pr-10" defaultValue={s?.minutes ?? 30} aria-label="Minutes" />
                <span className="absolute right-3 top-2 text-xs text-slate-500">min</span>
              </label>
              <label className="relative">
                <span className="absolute left-3 top-2 text-xs text-slate-500">$</span>
                <input name="price" type="number" min={0} className="input pl-6" defaultValue={s?.price ?? 0} aria-label="Price" />
              </label>
              <input name="keywords" className="input" defaultValue={s?.keywords} placeholder="Other words callers use" aria-label="Other words" />
              {s ? (
                <label className="flex items-center gap-2 text-sm text-slate-400">
                  <input type="checkbox" name="active" defaultChecked={s.active} className="accent-fuchsia-500" /> Bookable
                </label>
              ) : (
                <span />
              )}
              <button className={s ? "btn-outline" : "btn-primary"}>{s ? "Save" : "Add"}</button>
            </form>
          ))}
        </div>
      </div>

      <div className="card p-5">
        <p className="label">Voice</p>
        <p className="mt-2 max-w-3xl text-sm text-slate-300">{business?.voiceNote}</p>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">For the most natural voice on the website, callers should use Chrome or Edge. Phone numbers and booking references are read out digit by digit.</p>
      </div>
    </div>
  );
}
