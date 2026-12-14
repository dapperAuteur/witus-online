// facts-core.mjs: the pure parsers and rules behind scripts/status-report/facts.mjs (plan 44).
// No file, network or clock access, so scripts/lib/status-report-facts.test.mjs covers them on
// small fixtures. Everything that reads the disk or GitHub lives in facts.mjs.

export const TZ = "America/Indianapolis";

// ── Time ──────────────────────────────────────────────────────────────────────────────────────────

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "YYYY-MM-DD" in America/Indianapolis (the same day grouping as plans/usage-reports/by-day.mjs). */
export function localDate(d) {
  return dayFmt.format(d instanceof Date ? d : new Date(d));
}

/** The report stamp "YYYY-MM-DD-HHmm", America/Indianapolis. */
export function stampFor(d) {
  return `${localDate(d)}-${hmFmt.format(d).replace(":", "")}`;
}

/** The slot a run belongs to: 07:00, 13:00 or 19:00 when within three hours after it, else manual. */
export function slotOf(d) {
  const hour = Number(hmFmt.format(d).slice(0, 2));
  for (const s of [7, 13, 19]) if (hour >= s && hour < s + 3) return `${String(s).padStart(2, "0")}:00`;
  return "manual";
}

/** Whole days between two instants (never negative); null when either is unknown. */
export function ageDays(from, now) {
  const t = typeof from === "number" ? from : Date.parse(from ?? "");
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}

// ── Ids ───────────────────────────────────────────────────────────────────────────────────────────

/** A stable id piece: lowercase, path separators kept, anything else odd becomes "-". */
export function idPart(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9/._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Returns a function that hands out unique ids: a repeat gets "-2", "-3". */
export function idAllocator() {
  const seen = new Set();
  return (id) => {
    let out = id;
    for (let n = 2; seen.has(out); n++) out = `${id}-${n}`;
    seen.add(out);
    return out;
  };
}

/** Items in `cur` not in `prev`, and in `prev` not in `cur`. */
export function diffIds(prev, cur) {
  const p = new Set(prev ?? []);
  const c = new Set(cur ?? []);
  return { added: [...c].filter((x) => !p.has(x)), removed: [...p].filter((x) => !c.has(x)) };
}

// ── Traceability (plan 44 section 1.6: scope creep is anything not traceable to a task or plan) ──

const TRACE_PATTERNS = [
  // "task 175", "tasks 175 to 177", "Task #12", "witus task 159", "Learn task 422"
  /\btasks?[\s#-]*(\d{1,4})\b/gi,
  // "plan 44", "plans 101", "plan 39 section 12"
  /\bplans?[\s#-]*(\d{1,4})\b/gi,
  // a plan or task file path: "plans/44-status-reports.md", "plans/user-tasks/175-x.md"
  /\bplans\/(?:[\w.-]+\/)*?(\d{2,4})-[\w.-]+/gi,
];

/**
 * The task and plan references in a text, normalised ("task 175", "plan 44", "plans/44-...").
 * @param {string} text
 * @returns {string[]}
 */
export function traceRefs(text) {
  const s = String(text ?? "");
  const out = new Set();
  for (const re of TRACE_PATTERNS) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) out.add(m[0].replace(/\s+/g, " ").trim().toLowerCase());
  }
  return [...out];
}

/**
 * The traceability test for one branch or helper run: traceable when its own text (commit messages,
 * a helper's description and prompt) names a task or plan number, or when a task file names it.
 * @param {{ texts: string[], linkedTasks?: string[] }} input
 * @returns {{ traceable: boolean, refs: string[], via: "text" | "task-file" | null }}
 */
export function traceability({ texts, linkedTasks = [] }) {
  const refs = [...new Set(texts.flatMap((t) => traceRefs(t)))];
  if (refs.length) return { traceable: true, refs, via: "text" };
  if (linkedTasks.length) return { traceable: true, refs: linkedTasks, via: "task-file" };
  return { traceable: false, refs: [], via: null };
}

// ── The witus checklist (plans/user-tasks/02-bam-checklist.md) ───────────────────────────────────

/**
 * Every `#### <id>. [ ] Title` item with the `##`/`###` section it sits under.
 * @param {string} md
 * @returns {{ key: string, title: string, open: boolean, section: string, line: number }[]}
 */
export function parseChecklist(md) {
  const out = [];
  let section = "";
  const lines = String(md ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (h) {
      section = h[2].trim();
      continue;
    }
    const m = /^####\s+([\w.-]+?)\.?\s+\[( |x|X)\]\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    out.push({ key: m[1], title: m[3].replace(/\*\*/g, "").trim(), open: m[2] === " ", section, line: i + 1 });
  }
  return out;
}

// ── The blog ledger (plans/playbook/*-blog-ledger.md) ────────────────────────────────────────────

/**
 * "39 to 42", "71 to 74, 107", "69a" -> ["39","40","41","42"], ["71",...,"107"], ["69a"].
 * @param {string} cell
 */
export function expandNumbers(cell) {
  const out = [];
  for (const part of String(cell ?? "").replace(/[*_`]/g, "").split(/\s*(?:,|\band\b)\s*/)) {
    const range = /^(\d+)\s*(?:to|-)\s*(\d+)$/.exec(part.trim());
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (b >= a && b - a < 200) for (let n = a; n <= b; n++) out.push(String(n));
      continue;
    }
    const one = /^(\d+[a-z]?)$/i.exec(part.trim());
    if (one) out.push(one[1].toLowerCase());
  }
  return out;
}

/** Table cells; an escaped pipe (`\\|`) stays inside its cell ("Senior Solutions Engineer \\| DX"). */
function cells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim());
}

const SEP = /^\|?\s*:?-{2,}/;

/**
 * Parse the ledger into its parts. Part 1 (live), Part 2 (waiting, with each row's gate from Part
 * 0's "Waiting on a gate" lists and its calendar day when it has one), and the "At a glance" counts.
 * @param {string} md
 */
export function parseLedger(md) {
  const lines = String(md ?? "").split(/\r?\n/);
  /** @type {{ num: string, date: string, title: string, slug: string }[]} */
  const live = [];
  /** @type {{ num: string, slug: string, title: string, app: string, where: string, task: string, check: string, series: string }[]} */
  const waiting = [];
  /** @type {Map<string, string>} */
  const gates = new Map();
  /** @type {Map<string, string>} */
  const calendar = new Map();
  const glance = {};

  let part = "";
  let sub = "";
  let calDate = "";
  for (const line of lines) {
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2 && !line.startsWith("###")) {
      const t = h2[1];
      part = /^Part 0\b/i.test(t) ? "0" : /^Part 1\b/i.test(t) ? "1" : /^Part 2\b/i.test(t) ? "2" : /^At a glance/i.test(t) ? "glance" : "";
      sub = "";
      continue;
    }
    const h3 = /^###\s+(.+?)\s*$/.exec(line);
    if (h3) {
      sub = h3[1];
      continue;
    }
    if (!line.trim().startsWith("|") || SEP.test(line.trim())) continue;
    const c = cells(line);
    if (c[0] === "#" || c[0] === "Day" || c[0] === "" && c[1] === "Count") continue;

    if (part === "glance" && c.length >= 2) {
      const key = c[0].replace(/[*`]/g, "").replace(/^\.+/, "").trim();
      const n = /\*\*(\d+)\*\*|^(\d+)/.exec(c[1]);
      if (key && n) glance[key] = Number(n[1] ?? n[2]);
    } else if (part === "1" && c.length >= 4 && /^\d+$/.test(c[0])) {
      live.push({ num: c[0], date: c[1], title: c[2], slug: c[3].replace(/`/g, "") });
    } else if (part === "2" && c.length >= 8 && /^\d+[a-z]?$/i.test(c[0])) {
      waiting.push({ num: c[0].toLowerCase(), slug: c[1].replace(/`/g, ""), title: c[2], app: c[3], where: c[4], task: c[5], check: c[6], series: sub });
    } else if (part === "0" && /^waiting on a gate/i.test(sub) && c.length >= 5) {
      for (const n of expandNumbers(c[0])) gates.set(n, c[3]);
    } else if (part === "0" && /^the calendar/i.test(sub) && c.length >= 4) {
      const date = /(\d{4}-\d{2}-\d{2})/.exec(c[1])?.[1];
      if (date) calDate = date;
      for (const n of expandNumbers(c[2])) if (calDate) calendar.set(n, calDate);
    }
  }
  const rows = waiting.map((w) => ({
    ...w,
    gate: gates.get(w.num) ?? null,
    calendarDate: calendar.get(w.num) ?? null,
  }));
  return { live, waiting: rows, glance, gateCount: gates.size, calendarCount: calendar.size };
}

// ── The job table (plans/job-prep/applications.md) ───────────────────────────────────────────────

export const JOB_STATUSES = /** @type {const} */ (["not sent", "sent", "response", "interview", "closed"]);

/**
 * Rows of the applications table: Company | Role | Packet | Date sent | Status | Next step | Next date.
 * Columns are matched by header name, so extra columns are fine. An unknown status is kept and
 * flagged (`statusOk: false`).
 * @param {string} md
 */
export function parseJobTable(md) {
  const lines = String(md ?? "").split(/\r?\n/);
  const out = [];
  let cols = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("|") || SEP.test(line)) continue;
    const c = cells(line);
    if (i + 1 < lines.length && SEP.test(lines[i + 1].trim())) {
      const h = c.map((x) => x.toLowerCase().replace(/[*_`]/g, "").trim());
      const at = (re) => h.findIndex((x) => re.test(x));
      cols = { company: at(/^company/), role: at(/^role/), packet: at(/^packet/), sent: at(/^date sent/), status: at(/^status/), next: at(/^next step/), nextDate: at(/^next date/) };
      if (cols.packet === -1 || cols.status === -1) cols = null;
      continue;
    }
    if (!cols) continue;
    const get = (k) => (cols[k] === -1 ? "" : (c[cols[k]] ?? "").replace(/`/g, "").trim());
    const packet = get("packet");
    if (!packet) continue;
    const status = get("status").toLowerCase();
    out.push({
      packet,
      company: get("company"),
      role: get("role"),
      dateSent: get("sent"),
      status,
      statusOk: JOB_STATUSES.includes(/** @type {any} */ (status)),
      nextStep: get("next"),
      nextDate: get("nextDate"),
    });
  }
  return out;
}

/** "status|dateSent|nextStep|nextDate": a row's comparable state for the since-last-report diff. */
export function jobState(r) {
  return [r.status, r.dateSent, r.nextStep, r.nextDate].join("|");
}

// ── Benchmarks (plan 44 section 4) ───────────────────────────────────────────────────────────────

export const BENCHMARKS = Object.freeze({
  helperRun: { first: 40, hard: 75, label: "one helper run" },
  coordinatingDay: { first: 60, hard: 90, label: "one working day, coordinating session" },
  reportRun: { first: 3, hard: 5, label: "one report run" },
});

/** A branch over this many changed lines gets the review video's first question. */
export const BRANCH_SIZE_FLAG = 1500;

/**
 * The flag level for a credit amount against a benchmark: "hard", "first" or null. Strictly above
 * the threshold, as the plan says ("above 40").
 * @param {number} credits
 * @param {{ first: number, hard: number }} bench
 */
export function flagLevel(credits, bench) {
  if (credits > bench.hard) return "hard";
  if (credits > bench.first) return "first";
  return null;
}

/**
 * Every cost flag for a period.
 * @param {{ helpers: { id: string, credits: number }[], sessionDays: { id: string, credits: number }[], reportRuns: { id: string, credits: number }[] }} input
 * @returns {{ target: string, kind: string, level: "first" | "hard", credits: number, threshold: number }[]}
 */
export function costFlags({ helpers = [], sessionDays = [], reportRuns = [] }) {
  const out = [];
  const check = (items, kind, bench) => {
    for (const it of items) {
      const level = flagLevel(it.credits, bench);
      if (level) out.push({ target: it.id, kind, level, credits: Math.round(it.credits * 100) / 100, threshold: bench[level] });
    }
  };
  check(helpers, "helper run", BENCHMARKS.helperRun);
  check(sessionDays, "coordinating day", BENCHMARKS.coordinatingDay);
  check(reportRuns, "report run", BENCHMARKS.reportRun);
  return out;
}

// ── "How it was tested" (plan 44 section 3b) ────────────────────────────────────────────────────

const CHECK_WORDS = [
  ["tsc", /\btsc\b|typecheck|type-check/i],
  ["lint", /\blint\b/i],
  ["tests", /\b(?:npm test|unit tests?|tests? (?:pass|green)|node --test|pytest|vitest)\b/i],
  ["build", /\b(?:build (?:green|passes|passed|ok)|npm run build|next build)\b/i],
  ["e2e", /\b(?:e2e|playwright)\b/i],
  ["migrate", /\bmigrat(?:e|ion) workflow\b/i],
];

/** The checks a task file says were run ("tsc", "lint", "tests", "build", "e2e", "migrate"). */
export function testedWith(text) {
  const s = String(text ?? "");
  return CHECK_WORDS.filter(([, re]) => re.test(s)).map(([w]) => w);
}

/** The check type a repo's workflows name (plan 44 section 3d). */
export function checkTypes(workflowNames) {
  const out = new Set();
  for (const n of workflowNames ?? []) {
    const s = String(n).toLowerCase();
    if (/e2e|playwright|browser/.test(s)) out.add("browser e2e");
    if (/migrat|seed/.test(s)) out.add("migrate workflow");
    if (/\bci\b|test|check|lint|build/.test(s)) out.add("unit/build");
  }
  return [...out];
}

// ── The delta (plan 44 section 1: an empty report is not sent) ──────────────────────────────────

/** Credits below this in the period do not by themselves make a report worth sending. */
export const COST_DELTA_MIN = 1;

/**
 * The counts that decide whether there is anything to report.
 * @param {Record<string, number>} counts
 */
export function deltaOf(counts) {
  const nonzero = Object.entries(counts).filter(([k, v]) => (k === "periodCredits" ? v >= COST_DELTA_MIN : v > 0));
  return { empty: nonzero.length === 0, counts, reasons: nonzero.map(([k]) => k) };
}
