// record-stage.mjs: record a silent 1920x1080 video that replays REAL terminal transcripts
// (from capture.mjs) and shows code pinned to a commit, shot by shot, for a voiceover later.
//
// Usage: node record-stage.mjs <take.mjs> <rawOutDir>
// Then:  python3 post.py <rawOutDir> <destDir> <slug>
//
// Rules this follows (plan 42 section 4 and plan 33):
// * Cached Playwright headless shell, never Google Chrome (it crashes headless on this Mac).
// * No slowMo (it starves the screencast). Pacing is explicit waitForTimeout.
// * Nothing is typed into the terminal that was not run: a `run` step types the exact command
//   saved in manifest.json and then plays that command's saved output byte for byte.
// * No captions are drawn. The only text the stage adds is the window-style header (folder
//   name, or repo @ commit and file path for code).
//
// take.mjs exports default {
//   transcripts: "<dir with manifest.json and NN-id.txt files>",
//   prompt: "my-repo % ",               // the clean prompt from plan 42 section 4.2
//   termLabel: "Terminal: my-repo",     // header text over the terminal
//   font: 26, cols: 100, rows: 29,      // cols must match capture.mjs
//   meta: { repo: "dapperAuteur/x", sha: "abc1234", date: "2026-12-03" },
//   shots: [ { title, voice, hold?, steps: [ ...steps ] } ]
// }
// Steps:
//   { term: true }                         show the terminal
//   { clear: true }                        clear it and print a fresh prompt
//   { run: "02-run", pause?: ms, rate?: linesPerSecond }   type the saved command, play its output
//   { cd: "../other", prompt: "other % ", label? }   type a cd, then switch prompt (and header)
//   { type: "text" }                       type text at the prompt and press Return, no output
//                                          (only for commands that print nothing, like `clear`)
//   { scrollTo: "text", above?: n }        scroll so the first line holding text is near the top
//   { scrollBottom: true }
//   { code: { git, sha, path, from, to, hl: ["12-14"], label?, size? } }   show lines from..to at sha
//                                          (size: font px, for wide files such as markdown tables)
//   { split: [codeA, codeB], label? }      two code slices side by side (smaller type)
//   { hold: ms }                           just wait
// After the steps, each shot holds until its VOICE line (about 140 words a minute) fits.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire("/Users/bam/Code_NOiCloud/ai-builds/gemini/witus/package.json");
const { chromium } = require("playwright");

const [takeFile, outArg] = process.argv.slice(2);
if (!takeFile || !outArg) {
  console.error("usage: node record-stage.mjs <take.mjs> <rawOutDir>");
  process.exit(1);
}
const OUT = resolve(outArg);
mkdirSync(OUT, { recursive: true });
const take = (await import(pathToFileURL(resolve(takeFile)).href)).default;
const manifest = JSON.parse(readFileSync(join(take.transcripts, "manifest.json"), "utf8"));
const byId = Object.fromEntries(manifest.commands.map((c) => [c.id, c]));

// xterm.js 4.x (MIT). Not vendored in this repo: point XTERM_JS at any copy of lib/xterm.js.
const XTERM_CANDIDATES = [
  process.env.XTERM_JS,
  "/Users/bam/Code_NOiCloud/ai-builds/gemini/witus/node_modules/@xterm/xterm/lib/xterm.js",
  "/Users/bam/anaconda3/pkgs/panel-1.3.1-py311hecd8cb5_0/lib/python3.11/site-packages/panel/dist/bundled/terminal/xterm@4.14.1/lib/xterm.js",
].filter(Boolean);
const xtermJs = XTERM_CANDIDATES.find((p) => existsSync(p));
if (!xtermJs) throw new Error("xterm.js not found; set XTERM_JS=/path/to/xterm/lib/xterm.js");

const FONT = take.font ?? 26;
const COLS = take.cols ?? manifest.cols ?? 100;
const ROWS = take.rows ?? 29;

const STAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;background:#fbfbfa;font-family:-apple-system,Helvetica,Arial,sans-serif;overflow:hidden}
  #bar{height:56px;display:flex;align-items:center;padding:0 28px;background:#e9e9e7;border-bottom:1px solid #d0d0cc;
       font-size:24px;color:#333;gap:14px}
  #bar .dots span{display:inline-block;width:14px;height:14px;border-radius:50%;margin-right:8px}
  #label{font-family:Menlo,monospace;font-size:22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .pane{position:absolute;top:57px;left:0;right:0;bottom:0;display:none}
  .pane.on{display:block}
  #term{padding:22px 0 0 40px}
  #code{overflow:hidden;padding:18px 0 0 0}
  #code .src{font-family:Menlo,monospace;font-size:${FONT - 2}px;line-height:1.42}
  #code table{border-spacing:0}
  #code td.linenos{color:#8a8a8a;padding:0 22px 0 30px;text-align:right;user-select:none;vertical-align:top}
  #code td.linenos pre,#code td.code pre{margin:0;font-family:inherit;line-height:inherit}
  #code td.linenos .normal{color:#8a8a8a;background:none;padding:0}
  #code .hll{background:#fff3b0;display:block}
  /* minimal xterm 4.x css */
  .xterm{position:relative;user-select:none}
  .xterm .xterm-helpers{position:absolute;top:0;z-index:5}
  .xterm .xterm-helper-textarea{position:absolute;opacity:0;left:-9999em;top:0;width:0;height:0;z-index:-5;overflow:hidden;resize:none}
  .xterm .composition-view{display:none}
  .xterm .xterm-viewport{background-color:#fbfbfa;overflow-y:scroll;position:absolute;right:0;left:0;top:0;bottom:0}
  .xterm .xterm-viewport::-webkit-scrollbar{display:none}
  .xterm .xterm-screen{position:relative}
  .xterm .xterm-screen canvas{position:absolute;left:0;top:0}
  .xterm .xterm-scroll-area{visibility:hidden}
  .xterm-char-measure-element{display:inline-block;visibility:hidden;position:absolute;top:0;left:-9999em;line-height:normal}
  .xterm-cursor-layer{display:none}
  </style><style id="srcss"></style></head><body>
  <div id="bar"><span class="dots"><span style="background:#ec6a5e"></span><span style="background:#f4bf4f"></span><span style="background:#61c554"></span></span><span id="label"></span></div>
  <div id="term" class="pane on"></div><div id="code" class="pane"></div></body></html>`;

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
await page.setContent(STAGE);
await page.addScriptTag({ path: xtermJs });
await page.evaluate(({ FONT, COLS, ROWS }) => {
  const term = new window.Terminal({
    cols: COLS, rows: ROWS, fontSize: FONT, fontFamily: "Menlo, monospace", lineHeight: 1.12,
    rendererType: "dom", scrollback: 5000, convertEol: false, cursorBlink: false,
    theme: {
      background: "#fbfbfa", foreground: "#1d1d1b", cursor: "#fbfbfa", selection: "#fbfbfa",
      black: "#1d1d1b", red: "#b3261e", green: "#1a7f37", yellow: "#8a6100", blue: "#0550ae",
      magenta: "#8250df", cyan: "#0b6e83", white: "#6e7781",
      brightBlack: "#57606a", brightRed: "#cf222e", brightGreen: "#116329", brightYellow: "#7a5600",
      brightBlue: "#0969da", brightMagenta: "#a475f9", brightCyan: "#1b7c83", brightWhite: "#8c959f",
    },
  });
  term.open(document.getElementById("term"));
  const w = (s) => new Promise((r) => term.write(s, r));
  window.stage = {
    term, w,
    label: (t) => { document.getElementById("label").textContent = t; },
    show: (id) => { for (const p of document.querySelectorAll(".pane")) p.classList.toggle("on", p.id === id); },
    code: (html, css) => { document.getElementById("srcss").textContent = css; document.getElementById("code").innerHTML = html; },
    scrollTo: (text, above) => {
      const b = term.buffer.active;
      for (let i = 0; i < b.length; i++) {
        const l = b.getLine(i)?.translateToString(true) ?? "";
        if (l.includes(text)) { term.scrollToLine(Math.max(0, i - above)); return i; }
      }
      return -1;
    },
  };
}, { FONT, COLS, ROWS });

const sleep = (ms) => page.waitForTimeout(ms);
const write = (s) => page.evaluate((s) => window.stage.w(s), s);
let PROMPT = `\x1b[1m${take.prompt ?? "% "}\x1b[0m`;
let pane = "term";
const showTerm = async () => {
  if (pane === "term") return;
  await page.evaluate((t) => { window.stage.show("term"); window.stage.label(t); }, take.termLabel ?? "Terminal");
  pane = "term";
};
const typeText = async (text) => {
  for (const ch of text) {
    await write(ch);
    await sleep(38 + Math.floor(Math.random() * 30));
  }
};
const codeFragment = ({ git, sha, path, from, to, hl = [] }) => {
  const src = execFileSync("git", ["-C", git, "show", `${sha}:${path}`], { maxBuffer: 1 << 26 });
  const out = execFileSync("python3", [join(HERE, "code_html.py"), path, String(from), String(to), ...hl], { input: src });
  return JSON.parse(out.toString());
};

await page.evaluate((t) => window.stage.label(t), take.termLabel ?? "Terminal");
await write(PROMPT);
await sleep(1500);
const takeStart = now();
const cues = [];
for (const [i, shot] of take.shots.entries()) {
  const start = now();
  for (const s of shot.steps) {
    if (s.term) {
      pane = "";
      await showTerm();
    } else if (s.clear) {
      await showTerm();
      await page.evaluate(() => window.stage.term.reset());
      await write(PROMPT);
    } else if (s.cd) {
      // Change folder on screen: types `cd <dir>` (prints nothing), then switches the prompt and
      // header. The commands that follow must have been captured in that folder.
      await showTerm();
      await typeText(`cd ${s.cd}`);
      await sleep(350);
      PROMPT = `\x1b[1m${s.prompt}\x1b[0m`;
      await write("\r\n" + PROMPT);
      if (s.label) { take.termLabel = s.label; await page.evaluate((t) => window.stage.label(t), s.label); }
    } else if (s.type !== undefined) {
      await showTerm();
      await typeText(s.type);
      await sleep(350);
      await write("\r\n" + PROMPT);
    } else if (s.run) {
      const c = byId[s.run];
      if (!c) throw new Error(`no transcript ${s.run}`);
      await showTerm();
      await typeText(c.cmd);
      await sleep(600);
      await write("\r\n");
      await sleep(s.pause ?? 500);
      const raw = readFileSync(join(take.transcripts, `${s.run}.txt`), "latin1");
      const text = Buffer.from(raw, "latin1").toString("utf8");
      const lines = text.split(/(?<=\n)/);
      const rate = s.rate ?? 40;
      for (const l of lines) {
        await write(l);
        if (rate < 1000) await sleep(1000 / rate);
      }
      if (text.length > 0 && !text.endsWith("\n")) await write("\r\n");
      await write(PROMPT);
    } else if (s.scrollTo) {
      const at = await page.evaluate(({ t, a }) => window.stage.scrollTo(t, a), { t: s.scrollTo, a: s.above ?? 1 });
      if (at < 0) throw new Error(`scrollTo: "${s.scrollTo}" not on screen buffer`);
    } else if (s.scrollBottom) {
      await page.evaluate(() => window.stage.term.scrollToBottom());
    } else if (s.code) {
      const f = codeFragment(s.code);
      const label = s.code.label ?? `${s.code.repo ?? take.meta?.repo ?? ""} @ ${s.code.sha}   ${s.code.path}  (lines ${s.code.from} to ${s.code.to})`;
      const css = f.css + (s.code.size ? `\n#code .src{font-size:${s.code.size}px}` : "");
      await page.evaluate(({ f, css, label }) => { window.stage.code(f.html, css); window.stage.show("code"); window.stage.label(label); }, { f, css, label });
      pane = "code";
    } else if (s.split) {
      // Two files side by side: { split: [codeA, codeB] }, each like a `code` step.
      const parts = s.split.map((c) => ({ f: codeFragment(c), head: `${c.repo ?? ""} @ ${c.sha}  ${c.path}` }));
      const html = `<div style="display:flex;gap:0;height:100%">${parts.map((p) =>
        `<div style="flex:1;min-width:0;border-right:2px solid #d0d0cc;overflow:hidden"><div style="font:20px Menlo,monospace;color:#444;background:#f0f0ee;padding:10px 24px;border-bottom:1px solid #ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.head}</div><div style="padding-top:12px">${p.f.html}</div></div>`).join("")}</div>`;
      await page.evaluate(({ html, css, label }) => { window.stage.code(html, css); window.stage.show("code"); window.stage.label(label); },
        { html, css: parts[0].f.css + "\n#code .src{font-size:" + (FONT - 7) + "px}", label: s.label ?? "Side by side" });
      pane = "code";
    } else if (s.hold) {
      await sleep(s.hold);
    } else {
      throw new Error(`unknown step ${JSON.stringify(s)}`);
    }
  }
  const words = (shot.voice ?? "").split(/\s+/).filter(Boolean).length;
  const voiceMs = (words / 140) * 60000 + 2500;
  const left = Math.max(shot.hold ?? 2500, voiceMs - (now() - start));
  await sleep(left);
  cues.push({ n: i + 1, title: shot.title, voice: shot.voice, start, end: now() });
  console.log(`shot ${i + 1} ${((now() - takeStart) / 1000).toFixed(1)}s ${shot.title}`);
}
await sleep(1000);
const takeEnd = now();
const video = page.video();
await context.close();
await browser.close();
const raw = await video.path();
writeFileSync(join(OUT, "cues.json"), JSON.stringify({ raw, takeStart, takeEnd, meta: take.meta ?? {}, cues }, null, 2));
console.log("raw video:", raw);
