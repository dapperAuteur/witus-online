// record-local.mjs: records a web app at 1920x1080 for a voiceover added later.
// Usage: node record-local.mjs <shots.mjs> <outDir>
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";

const require = createRequire("/Users/bam/Code_NOiCloud/ai-builds/gemini/witus/package.json");
const { chromium } = require("playwright");
const [shotsFile, OUT] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const { baseURL, shots } = await import(pathToFileURL(resolve(shotsFile)).href);

const root = join(homedir(), "Library/Caches/ms-playwright");
const shell = readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().pop();
const exe = shell ? join(root, shell, "chrome-headless-shell-mac-x64", "chrome-headless-shell") : undefined;

const browser = await chromium.launch({ headless: true, executablePath: exe && existsSync(exe) ? exe : undefined });
const context = await browser.newContext({
  baseURL, viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();
const t0 = Date.now();
const cues = [];
for (const [i, shot] of shots.entries()) {
  const start = Date.now() - t0;
  if (shot.go) await page.goto(shot.go);
  if (shot.act) await shot.act(page);            // clicks and typing; pace inside with waitForTimeout
  await page.waitForTimeout(shot.hold ?? 5000);  // long enough to say the VOICE line
  cues.push({ n: i + 1, title: shot.title, voice: shot.voice, start, end: Date.now() - t0 });
}
const video = page.video();
await context.close();
await browser.close();
writeFileSync(join(OUT, "cues.json"), JSON.stringify({ raw: await video.path(), cues }, null, 2));
console.log("raw video:", await video.path());
