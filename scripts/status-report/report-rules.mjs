// report-rules.mjs: the rules a written status report must pass before it is rendered and sent
// (plan 44 section 1). Pure, so scripts/lib/status-report-facts.test.mjs covers it; io.mjs `check`
// runs it on the real files.

/** The eleven sections, in order. A report omits the empty ones and keeps the rest in this order. */
export const REPORT_SECTIONS = Object.freeze([
  "What Claude did",
  "Decisions for you",
  "Waiting on you",
  "Bottlenecks",
  "Roadmap and drift",
  "Scope creep",
  "Costs",
  "Blog",
  "Job applications",
  "Tutorials and recordings",
  "Bugs",
]);

/** Sections whose every line must cite a fact id (the judgment sections). */
export const CITED_SECTIONS = Object.freeze([4, 5, 6]);

/** Phone length: the summary email warns above this and fails above twice this. */
export const SUMMARY_MAX_CHARS = 2500;

const DASHES = /[\u2013\u2014]/;
const EMAIL = /[^\s@<>"'(),;:[\]]+@[^\s@<>"'(),;:[\]]+\.[a-z]{2,}/i;
const CITE = /\[((?:t|k|b|d|w|c|h|rr|bl|j|g|r|x|f)-[^\]\s]+)\]/g;

/** Every fact id in a facts file: each `id` and `target` value anywhere in it. */
export function factIds(facts) {
  const ids = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if ((k === "id" || k === "target") && typeof x === "string") ids.add(x);
        else if (k !== "snapshot") walk(x);
      }
    }
  };
  walk(facts);
  return ids;
}

/**
 * Check a report and its summary.
 * @param {{ report: string, summary: string, facts: object }} input
 * @returns {{ ok: boolean, errors: string[], warnings: string[], sections: string[], citations: number }}
 */
export function checkReport({ report, summary, facts }) {
  const errors = [];
  const warnings = [];
  const ids = factIds(facts);
  const raw = String(report ?? "");
  // Template comments are guidance, not content: blank them (keeping line numbers) and warn.
  const text = raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ""));
  if (text !== raw) warnings.push("the report still has template comments; delete them");
  const lines = text.split(/\r?\n/);

  if (!/^#\s+\S/.test(lines[0] ?? "")) errors.push("the report must start with a '# ' title line");

  const sections = [];
  let current = 0;
  let citations = 0;
  /** @type {Record<number, number>} */
  const filled = {};
  /** @type {{ line: number, section: number, cited: boolean } | null} */
  let item = null;
  const closeItem = () => {
    if (item && !item.cited) errors.push(`line ${item.line}: section ${item.section} items must cite a fact id, like [d-witus-online]`);
    item = null;
  };
  lines.forEach((line, i) => {
    const n = i + 1;
    if (DASHES.test(line)) errors.push(`line ${n}: an em or en dash (use a comma, colon or parentheses)`);
    if (EMAIL.test(line)) errors.push(`line ${n}: an email address (reports never carry one)`);
    const h = /^##\s+(\d+)\.\s+(.+?)\s*$/.exec(line);
    if (h) {
      closeItem();
      const num = Number(h[1]);
      const name = REPORT_SECTIONS[num - 1];
      if (!name) errors.push(`line ${n}: there is no section ${num}`);
      else if (!h[2].toLowerCase().startsWith(name.toLowerCase())) errors.push(`line ${n}: section ${num} is "${name}", not "${h[2]}"`);
      if (num <= current) errors.push(`line ${n}: section ${num} comes after section ${current}; keep the fixed order`);
      current = num;
      sections.push(`${num}`);
      filled[num] = 0;
      return;
    }
    if (current && line.trim() !== "") filled[current] = (filled[current] ?? 0) + 1;
    if (/^##\s/.test(line) && !/^###/.test(line)) errors.push(`line ${n}: a level-2 heading must be "## <number>. <section name>"`);
    const cites = [...line.matchAll(CITE)].map((m) => m[1]);
    citations += cites.length;
    for (const id of cites) if (!ids.has(id)) (CITED_SECTIONS.includes(current) ? errors : warnings).push(`line ${n}: [${id}] is not in the facts file`);
    if (CITED_SECTIONS.includes(current)) {
      // One item = a list entry or paragraph with its wrapped lines; each item must cite once.
      const t = line.trim();
      const content = t !== "" && !/^#{3,}\s/.test(t) && !/^\|?\s*:?-{2,}/.test(t) && !/^\|\s*(#|item|what)\b/i.test(t);
      const startsItem = /^(?:[-*+]|\d+[.)])\s/.test(t) || t.startsWith("|") || !item;
      if (!content) closeItem();
      else {
        if (startsItem) {
          closeItem();
          item = { line: n, section: current, cited: false };
        }
        if (cites.length) item.cited = true;
      }
    } else closeItem();
  });
  closeItem();
  if (sections.length === 0) errors.push("the report has no sections");
  for (const [num, n] of Object.entries(filled)) if (n === 0) errors.push(`section ${num} is empty; omit an empty section`);

  const s = String(summary ?? "");
  if (!/^#\s+\S/.test(s.split(/\r?\n/)[0] ?? "")) errors.push("the summary must start with a '# ' line (it becomes the email subject)");
  if (DASHES.test(s)) errors.push("the summary has an em or en dash");
  if (EMAIL.test(s)) errors.push("the summary has an email address");
  if (s.length > SUMMARY_MAX_CHARS * 2) errors.push(`the summary is ${s.length} characters; a phone-length email is at most ${SUMMARY_MAX_CHARS}`);
  else if (s.length > SUMMARY_MAX_CHARS) warnings.push(`the summary is ${s.length} characters; aim for ${SUMMARY_MAX_CHARS} or fewer`);

  return { ok: errors.length === 0, errors, warnings, sections, citations };
}
