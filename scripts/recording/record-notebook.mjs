// record-notebook.mjs: record a Jupyter notebook running cell by cell, for a voiceover added later.
// Generalized from the 2026-12-02 durable HITL recorder (plan 42, Appendix A).
//
// Usage: node record-notebook.mjs <notebookUrl> <outDir> [lessonMap.json]
//   notebookUrl  e.g. http://127.0.0.1:8899/notebooks/durable-hitl-quickstart.ipynb?token=<token>
//                (start Jupyter yourself first; read the token from a file, never paste it in chat)
//   outDir       where the raw .webm and cues.json go
//   lessonMap    optional JSON: [{ "upTo": 3, "label": "Intro" }, { "upTo": 5, "label": "Lesson 1" }, ...]
//                Each cell gets the label of the first entry whose upTo is >= its index.
// Then: python3 post.py <outDir> <destDir> <slug>
//
// No slowMo (it starves screencast frames, plan 33). Holds are explicit waits sized for narration:
// about 140 words a minute for prose, a shorter read for code.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const require = createRequire("/Users/bam/Code_NOiCloud/ai-builds/gemini/witus/package.json");
const { chromium } = require("playwright");

const [url, OUT, mapFile] = process.argv.slice(2);
if (!url || !OUT) {
  console.error("usage: node record-notebook.mjs <notebookUrl> <outDir> [lessonMap.json]");
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const lessonMap = mapFile ? JSON.parse(readFileSync(mapFile, "utf8")) : [];
const lessonOf = (i) => lessonMap.find((m) => i <= m.upTo)?.label ?? "";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const holdFor = (c) => (c.type === "markdown" ? clamp(c.words / 2.33, 4, 25) : clamp(4 + c.words / 5, 6, 20)) * 1000;

const shellRoot = join(homedir(), "Library/Caches/ms-playwright");
const shell = readdirSync(shellRoot).filter((d) => d.startsWith("chromium_headless_shell-")).sort().pop();
const exe = shell ? join(shellRoot, shell, "chrome-headless-shell-mac-x64", "chrome-headless-shell") : "";

const browser = await chromium.launch({ headless: true, executablePath: existsSync(exe) ? exe : undefined });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();
const t0 = Date.now();
const now = () => Date.now() - t0;

await page.goto(url);
await page.waitForSelector(".jp-Notebook .jp-Cell", { timeout: 60000 });
// Large type for the recording, no cursor blink.
await page.addStyleTag({ content: `
  :root { --jp-code-font-size: 20px !important; --jp-content-font-size1: 20px !important;
          --jp-content-font-size2: 1.3em !important; --jp-ui-font-size1: 16px !important; }
  .jp-Notebook .jp-Cell.jp-mod-active .jp-Collapser { background: #f5a623 !important; }
  .cm-cursor { display: none !important; }` });
// Wait for the kernel to be idle before the take starts.
await page.waitForFunction(() => {
  const el = document.querySelector("[data-status], .jp-Notebook-ExecutionIndicator");
  return (el?.getAttribute("data-status") ?? "") === "idle";
}, null, { timeout: 120000 }).catch(() => {});
await page.waitForTimeout(3000);

// Read the cells from the page itself, so no copy of the notebook file is needed.
const cells = await page.$$eval(".jp-Notebook .jp-Cell", (els) => els.map((el, i) => {
  const type = el.classList.contains("jp-MarkdownCell") ? "markdown" : "code";
  const src = (el.querySelector(".jp-InputArea-editor, .jp-MarkdownOutput")?.textContent ?? "").trim();
  return { i, type, words: src.split(/\s+/).filter(Boolean).length, first: src.split("\n")[0].slice(0, 80) };
}));

const cellLoc = (i) => page.locator(".jp-Notebook .jp-Cell").nth(i);
const toTop = async (i) => { await cellLoc(i).evaluate((el) => el.scrollIntoView({ block: "start" })); await page.waitForTimeout(500); };

const takeStart = now();
const cues = [];
for (const c of cells) {
  await toTop(c.i);
  const start = now();
  if (c.type === "code") {
    await cellLoc(c.i).locator(".jp-InputPrompt").first().click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Enter"); // run in place, stay on this cell
    await page.waitForFunction((i) => {
      const cell = document.querySelectorAll(".jp-Notebook .jp-Cell")[i];
      return /\[\d+\]/.test(cell?.querySelector(".jp-InputPrompt")?.textContent ?? "");
    }, c.i, { timeout: 180000 });
    await toTop(c.i);
  }
  await page.waitForTimeout(holdFor(c));
  // If the cell plus its output is taller than the screen, show the bottom too.
  const tall = await cellLoc(c.i).evaluate((el) => el.getBoundingClientRect().height > window.innerHeight * 0.85);
  if (tall) {
    await cellLoc(c.i).evaluate((el) => el.scrollIntoView({ block: "end" }));
    await page.waitForTimeout(5000);
  }
  const label = lessonOf(c.i);
  cues.push({ n: c.i + 1, title: `Cell ${c.i} (${c.type})${label ? `: ${label}` : ""}: ${c.first}`, voice: "", start, end: now() });
  console.log(`cell ${c.i} ${c.type} ${((now() - takeStart) / 1000).toFixed(1)}s`);
}
await page.waitForTimeout(2000);
const takeEnd = now();
const video = page.video();
await context.close();
await browser.close();
const raw = await video.path();
writeFileSync(join(OUT, "cues.json"), JSON.stringify({ raw, takeStart, takeEnd, cues }, null, 2));
console.log("raw video:", raw);
