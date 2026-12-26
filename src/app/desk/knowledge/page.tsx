import { addText, deleteSource, importUrl } from "../actions";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Knowledge({ searchParams }: { searchParams: { error?: string; added?: string } }) {
  const sources = await prisma.source.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { chunks: true } } } });
  return (
    <div className="space-y-5">
      <div>
        <p className="label">The desk answers questions only from these pages</p>
        <h1 className="mt-1 text-2xl font-semibold">What it knows</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">Prices, services and opening hours come from Settings. Everything else callers ask about is answered from the pages below, in one or two sentences.</p>
      </div>
      {searchParams.error && <p className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{searchParams.error}</p>}
      {searchParams.added && <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">Added. The desk can answer from it straight away.</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid content-start gap-3 sm:grid-cols-2">
          {sources.map((s) => (
            <div key={s.id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{s.title}</p>
                <form action={deleteSource}>
                  <input type="hidden" name="id" value={s.id} />
                  <button className="rounded-lg px-2 py-0.5 text-xs text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300" aria-label={`Delete ${s.title}`}>
                    Delete
                  </button>
                </form>
              </div>
              <p className="mt-2 line-clamp-4 flex-1 text-sm text-slate-400">{s.text.replace(/^#.*$/gm, "").replace(/\s+/g, " ").trim()}</p>
              <p className="mt-3 truncate text-xs text-slate-500">
                {s._count.chunks} part{s._count.chunks === 1 ? "" : "s"}
                {s.url ? ` · from ${new URL(s.url).hostname}` : " · typed in"}
              </p>
            </div>
          ))}
          {!sources.length && <div className="card p-8 text-center text-slate-400 sm:col-span-2">Nothing yet. Add your first page.</div>}
        </div>
        <div className="space-y-5">
          <form action={addText} className="card space-y-3 p-5">
            <p className="label">Add text</p>
            <input name="title" className="input" placeholder="Title, e.g. Holiday hours" required maxLength={200} />
            <textarea name="text" className="input min-h-[140px]" placeholder={"Write it as you would say it.\nUse lines starting with # for headings."} required />
            <button className="btn-primary w-full">Add to what it knows</button>
          </form>
          <form action={importUrl} className="card space-y-3 p-5">
            <p className="label">Import a page from your website</p>
            <input name="url" type="url" className="input" placeholder="https://your-clinic.com/faq" required />
            <button className="btn-outline w-full">Import page</button>
            <p className="text-xs text-slate-500">Only public pages can be imported. Addresses inside private networks are refused.</p>
          </form>
        </div>
      </div>
    </div>
  );
}
