#!/usr/bin/env node
/**
 * io.mjs: the deterministic steps around a status report (plan 44), so the skill's model only
 * writes. Run from the witus repo root.
 *
 *   node scripts/status-report/io.mjs check   --stamp <stamp>   the report and summary pass the rules
 *   node scripts/status-report/io.mjs payload --stamp <stamp> [--legs email,kindle]
 *                                                               builds <stamp>-payload.json for send.sh
 *   node scripts/status-report/io.mjs header                    prints the Authorization line for curl
 *                                                               (stdout must be a pipe, never a screen)
 *   node scripts/status-report/io.mjs record  --stamp <stamp> --response <file> --http <code>
 *                                                               after a send: state.json and the run log
 *   node scripts/status-report/io.mjs skip    --stamp <stamp> --reason "<text>"
 *                                                               an empty delta: one log line, no send
 *   node scripts/status-report/io.mjs due-slot                  prints the slot to run now, or nothing
 *   node scripts/status-report/io.mjs dir                       prints the report folder (absolute)
 *
 * Files, all in plans/reports/status/ of the witus checkout (gitignored): <stamp>.md (the report),
 * <stamp>-summary.md (the phone-length email), <stamp>.pdf and <stamp>.epub (rendered by the library
 * scripts), <stamp>-facts.json and <stamp>-digest.md (facts.mjs), state.json, logs/runs.log.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { config as loadEnv } from "dotenv";
import { MAX_BODY_BYTES, MAX_EPUB_BYTES, MAX_PDF_BYTES } from "../../lib/reports/status-core.mjs";
import { checkReport, REPORT_SECTIONS, SUMMARY_MAX_CHARS } from "./report-rules.mjs";
import { localDate, slotOf } from "./facts-core.mjs";

const SCRIPT_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REPOS = JSON.parse(readFileSync(join(SCRIPT_ROOT, "docs/ecosystem-repos.json"), "utf8"));
const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
};
const WITUS = flag("--root") ?? REPOS.source;
const DIR = join(WITUS, "plans/reports/status");
const STATE_PATH = join(DIR, "state.json");
const LOG = join(DIR, "logs/runs.log");

const readState = () => (existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : {});
const writeState = (s) => {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(STATE_PATH, `${JSON.stringify(s, null, 2)}\n`);
};
const log = (line) => {
  mkdirSync(join(DIR, "logs"), { recursive: true });
  appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
};
const need = (name) => {
  const v = flag(name);
  if (!v) {
    console.error(`${cmd}: ${name} is required`);
    process.exit(2);
  }
  return v;
};
const paths = (stamp) => ({
  report: join(DIR, `${stamp}.md`),
  summary: join(DIR, `${stamp}-summary.md`),
  pdf: join(DIR, `${stamp}.pdf`),
  epub: join(DIR, `${stamp}.epub`),
  facts: join(DIR, `${stamp}-facts.json`),
  payload: join(DIR, `${stamp}-payload.json`),
});
/** Remember the report session (STATUS_REPORT_SESSION, set by run.sh) so its cost is its own line. */
const withSession = (s) => {
  const sid = process.env.STATUS_REPORT_SESSION;
  if (sid && !(s.reportSessions ?? []).includes(sid)) s.reportSessions = [...(s.reportSessions ?? []), sid].slice(-500);
  return s;
};
/** The slot a stamp ("YYYY-MM-DD-HHmm") belongs to; "manual" for anything else (a sample, a resend label). */
const slotOfStamp = (stamp) => {
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})/.exec(stamp);
  if (!m) return "manual";
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00${tzOffset(m[1])}`);
  return Number.isNaN(d.getTime()) ? "manual" : slotOf(d);
};
const markSlot = (s, stamp, outcome) => {
  const day = stamp.slice(0, 10);
  const slot = slotOfStamp(stamp);
  if (slot !== "manual") s.slots = { ...(s.slots ?? {}), [`${day} ${slot}`]: outcome };
  // Keep the slot map short: the last 30 days.
  const cutoff = localDate(Date.now() - 30 * 86_400_000);
  s.slots = Object.fromEntries(Object.entries(s.slots ?? {}).filter(([k]) => k.slice(0, 10) >= cutoff));
  return s;
};
/** America/Indianapolis offset for a date ("-05:00" or "-04:00"). */
function tzOffset(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const local = new Date(d.toLocaleString("en-US", { timeZone: "America/Indianapolis" }));
  const utc = new Date(d.toLocaleString("en-US", { timeZone: "UTC" }));
  const mins = Math.round((local - utc) / 60000);
  const sign = mins < 0 ? "-" : "+";
  const a = Math.abs(mins);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

switch (cmd) {
  case "check": {
    const stamp = need("--stamp");
    const p = paths(stamp);
    for (const f of [p.report, p.summary, p.facts]) {
      if (!existsSync(f)) {
        console.error(`check: missing ${f}`);
        process.exit(1);
      }
    }
    const facts = JSON.parse(readFileSync(p.facts, "utf8"));
    const res = checkReport({ report: readFileSync(p.report, "utf8"), summary: readFileSync(p.summary, "utf8"), facts });
    for (const w of res.warnings) console.log(`warning: ${w}`);
    if (!res.ok) {
      for (const e of res.errors) console.error(`error: ${e}`);
      console.error(`check: ${res.errors.length} problem(s); fix the report and run check again.`);
      process.exit(1);
    }
    console.log(`check: ok (${res.sections.length} sections: ${res.sections.join(", ")}; ${res.citations} citations)`);
    break;
  }

  case "payload": {
    const stamp = need("--stamp");
    const p = paths(stamp);
    for (const f of [p.summary, p.pdf, p.epub]) {
      if (!existsSync(f)) {
        console.error(`payload: missing ${f} (render the PDF and EPUB first)`);
        process.exit(1);
      }
    }
    const summary = readFileSync(p.summary, "utf8");
    const subject = (/^#\s+(.+?)\s*$/m.exec(summary)?.[1] ?? `WitUS status report ${stamp}`).replace(/[*_`]/g, "").slice(0, 200);
    const pdf = readFileSync(p.pdf);
    const epub = readFileSync(p.epub);
    if (pdf.byteLength > MAX_PDF_BYTES) throw new Error(`payload: the PDF is ${pdf.byteLength} bytes; the route takes ${MAX_PDF_BYTES}. Shorten the report.`);
    if (epub.byteLength > MAX_EPUB_BYTES) throw new Error(`payload: the EPUB is ${epub.byteLength} bytes; the route takes ${MAX_EPUB_BYTES}.`);
    const legs = (flag("--legs") ?? "email,kindle").split(",").map((s) => s.trim()).filter(Boolean);
    const body = {
      stamp,
      slot: slotOfStamp(stamp),
      subject,
      summaryHtml: marked.parse(summary, { async: false }),
      summaryText: summary,
      pdf: { name: `witus-status-${stamp}.pdf`, base64: pdf.toString("base64") },
      epub: { name: `witus-status-${stamp}.epub`, base64: epub.toString("base64") },
      legs,
    };
    const json = JSON.stringify(body);
    if (Buffer.byteLength(json) > MAX_BODY_BYTES) throw new Error(`payload: ${Buffer.byteLength(json)} bytes; the route takes ${MAX_BODY_BYTES}.`);
    writeFileSync(p.payload, json, { mode: 0o600 });
    console.log(`payload: ${p.payload} (${Buffer.byteLength(json)} bytes; PDF ${pdf.byteLength}, EPUB ${epub.byteLength}; subject "${subject}"; legs ${legs.join("+")})`);
    break;
  }

  case "header": {
    // The bearer never reaches a screen, a log or the process list: only a pipe into curl -H @-.
    if (process.stdout.isTTY) {
      console.error("header: refusing to print the bearer to a terminal. Pipe it: node scripts/status-report/io.mjs header | curl -H @- ...");
      process.exit(2);
    }
    const env = {};
    loadEnv({ path: join(WITUS, ".env.local"), processEnv: env, quiet: true });
    const secret = process.env.REPORTS_SECRET || env.REPORTS_SECRET;
    if (!secret) {
      console.error("header: REPORTS_SECRET is not in the witus .env.local (task 175; docs/01-operations.md, Status reports).");
      process.exit(2);
    }
    process.stdout.write(`Authorization: Bearer ${secret}\n`);
    break;
  }

  case "record": {
    const stamp = need("--stamp");
    const http = Number(flag("--http") ?? "0");
    const p = paths(stamp);
    let res = {};
    try {
      res = JSON.parse(readFileSync(need("--response"), "utf8"));
    } catch {
      res = { ok: false, error: "the response was not JSON" };
    }
    const s = withSession(readState());
    const delivered = Boolean(res?.sent?.email);
    const entry = { stamp, at: new Date().toISOString(), http, ok: Boolean(res.ok), id: res.id ?? null, sent: res.sent ?? null, code: res.code ?? null };
    s.history = [...(s.history ?? []), entry].slice(-200);
    s.lastRun = { stamp, at: entry.at, outcome: delivered ? "sent" : "failed" };
    if (delivered && existsSync(p.facts)) {
      // Only a report BAM received moves "since" and the baseline.
      const facts = JSON.parse(readFileSync(p.facts, "utf8"));
      s.lastReport = { stamp, factsAt: facts.generatedAt, sentAt: entry.at, id: res.id ?? null, sent: res.sent, snapshot: facts.snapshot };
    }
    writeState(markSlot(s, stamp, delivered ? "sent" : "failed"));
    if (existsSync(p.payload)) unlinkSync(p.payload); // base64 copies of files that stay beside it
    log(`${stamp} ${delivered ? "sent" : "FAILED"} http=${http} email=${res?.sent?.email ?? false} kindle=${res?.sent?.kindle ?? false}${res.code ? ` code=${res.code}` : ""}${res.error ? ` error=${String(res.error).slice(0, 200)}` : ""}`);
    console.log(`record: ${delivered ? "sent" : "not sent"} (http ${http}, email ${res?.sent?.email ?? false}, kindle ${res?.sent?.kindle ?? false})${res.error ? `: ${res.error}` : ""}`);
    if (!delivered) process.exit(1);
    break;
  }

  case "skip": {
    const stamp = need("--stamp");
    const reason = (flag("--reason") ?? "empty delta").replace(/\s+/g, " ").slice(0, 200);
    const s = withSession(readState());
    s.lastRun = { stamp, at: new Date().toISOString(), outcome: "skipped", reason };
    writeState(markSlot(s, stamp, "skipped"));
    log(`${stamp} skipped: ${reason}`);
    console.log(`skip: logged (${reason})`);
    break;
  }

  case "due-slot": {
    // run.sh asks this before starting a session: the slot whose window (its hour plus two) holds
    // now, unless that slot already has an outcome today. FORCE_STATUS_REPORT=1 runs regardless.
    const now = new Date();
    const slot = slotOf(now);
    const key = `${localDate(now)} ${slot}`;
    const done = readState().slots?.[key];
    if (process.env.FORCE_STATUS_REPORT === "1") console.log(slot);
    else if (slot !== "manual" && !done) console.log(slot);
    break;
  }

  case "dir": {
    // send.sh asks where the report files live, so both use the same folder.
    console.log(DIR);
    break;
  }

  case "sections": {
    console.log(REPORT_SECTIONS.map((s, i) => `${i + 1}. ${s}`).join("\n"));
    console.log(`summary: at most ${SUMMARY_MAX_CHARS} characters`);
    break;
  }

  default:
    console.error("Usage: node scripts/status-report/io.mjs check|payload|header|record|skip|due-slot|dir|sections ...");
    process.exit(2);
}
