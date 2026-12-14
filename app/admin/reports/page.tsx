import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { statusReports } from "@/db/schema";
import { formatBytes } from "@/lib/format-bytes";

export const dynamic = "force-dynamic";

/** Report times are BAM's local time (the three slots are America/Indianapolis). */
const dateFmt = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Indianapolis",
});

type Row = {
  id: string;
  stamp: string;
  slot: string;
  subject: string;
  pdfBytes: number | null;
  epubBytes: number | null;
  emailSent: boolean;
  emailDetail: string | null;
  kindleSent: boolean;
  kindleDetail: string | null;
  createdAt: Date;
};

async function loadReports(): Promise<{ rows: Row[]; error: string | null }> {
  try {
    const rows = await getDb()
      .select({
        id: statusReports.id,
        stamp: statusReports.stamp,
        slot: statusReports.slot,
        subject: statusReports.subject,
        // Never the HTML here: the list needs sizes and flags, the summary link serves the body.
        pdfBytes: statusReports.pdfBytes,
        epubBytes: statusReports.epubBytes,
        emailSent: statusReports.emailSent,
        emailDetail: statusReports.emailDetail,
        kindleSent: statusReports.kindleSent,
        kindleDetail: statusReports.kindleDetail,
        createdAt: statusReports.createdAt,
      })
      .from(statusReports)
      .orderBy(desc(statusReports.createdAt))
      .limit(200);
    return { rows, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/relation .*status_reports.* does not exist/i.test(msg)) {
      return { rows: [], error: "The status_reports table is not in this database yet (migration 0013 runs on merge)." };
    }
    return { rows: [], error: `Could not read the reports (${err instanceof Error ? err.name : "unknown error"}).` };
  }
}

function Sent({ label, ok, detail }: { label: string; ok: boolean; detail: string | null }) {
  const notAsked = detail === "not requested";
  const tone = notAsked ? "text-slate-500" : ok ? "text-emerald-300" : "text-rose-300";
  const word = notAsked ? "not requested" : ok ? "sent" : "failed";
  return (
    <span className={tone} title={detail ?? undefined}>
      {label}: {word}
    </span>
  );
}

export default async function ReportsPage() {
  const { rows, error } = await loadReports();
  return (
    <main id="main" className="mx-auto w-full max-w-3xl min-w-0 flex-1 px-4 py-6 sm:py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Status reports</h1>
        <p className="mt-1 text-sm text-slate-400">
          Every report sent at 7 am, 1 pm and 7 pm (America/Indianapolis), newest first: the summary email with the PDF, and the
          EPUB to the Kindle. Written on the laptop from computed facts (plan 44); the PDF and EPUB stay in{" "}
          <span className="font-mono">plans/reports/status/</span>.
        </p>
      </header>

      {error ? (
        <p role="status" className="rounded-lg border border-amber-700 px-4 py-3 text-sm text-amber-200">
          {error}
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-slate-800 px-4 py-6 text-sm text-slate-400">
          No report has been sent yet. The first one is sent by hand (docs/01-operations.md, Status reports).
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg border border-slate-800 px-4 py-3">
              <a
                href={`/admin/reports/${r.id}/summary`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center font-semibold text-slate-100 hover:text-teal-300 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
              >
                {r.subject}
                <span className="sr-only"> (summary, opens in new tab)</span>
              </a>
              <p className="text-xs text-slate-400">
                {dateFmt.format(r.createdAt)} &middot; slot {r.slot} &middot; <span className="font-mono">{r.stamp}</span>
              </p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-400">PDF {formatBytes(r.pdfBytes) ?? "none"}</span>
                <span className="text-slate-400">EPUB {formatBytes(r.epubBytes) ?? "none"}</span>
                <Sent label="Email" ok={r.emailSent} detail={r.emailDetail} />
                <Sent label="Kindle" ok={r.kindleSent} detail={r.kindleDetail} />
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
