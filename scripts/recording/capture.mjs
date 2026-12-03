// capture.mjs: run real commands in a real terminal (a pty from macOS `script`) and save
// exactly what they print, color codes included, so a video can replay it later.
//
// Usage: node capture.mjs <commands.json> <transcriptsDir>
//
// commands.json:
// {
//   "cwd": "/abs/folder/the/commands/expect",
//   "cols": 100, "rows": 32,
//   "env": { "NAME": "value" },        // added to a CLEAN environment (see below)
//   "commands": [ { "id": "01-tests", "cmd": "uv run pytest -q" }, ... ]
// }
//
// The environment is built from scratch: PATH, HOME, LANG, TERM, plus only what "env" lists.
// Nothing else from your shell (no API keys, no tokens) reaches the commands. That is the
// point: a take can't leak a key it never had.
//
// For each command it writes <id>.txt (raw terminal bytes, the command's own output only)
// and adds a row to manifest.json: the command text, cwd, exit code, start time and
// how long it really took. The video replays the .txt; the manifest keeps the record.
// A command may use {{name}} to insert a value captured from an earlier command's output:
//   { "id": "03-resume", "cmd": "uv run triage resume --thread-id {{thread}}",
//     "vars": [ { "name": "thread", "from": "02-run", "regex": "thread_id: ([0-9a-f-]+)" } ] }
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const [specFile, outDirArg] = process.argv.slice(2);
if (!specFile || !outDirArg) {
  console.error("usage: node capture.mjs <commands.json> <transcriptsDir>");
  process.exit(1);
}
const spec = JSON.parse(readFileSync(specFile, "utf8"));
const outDir = resolve(outDirArg);
mkdirSync(outDir, { recursive: true });
const cols = spec.cols ?? 100;
const rows = spec.rows ?? 32;
const env = {
  PATH: spec.path ?? "/Users/bam/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
  HOME: process.env.HOME,
  LANG: "en_US.UTF-8",
  TERM: "xterm-256color",
  GIT_PAGER: "cat",
  PAGER: "cat",
  COLUMNS: String(cols),
  LINES: String(rows),
  ...(spec.env ?? {}),
};
// Node from nvm is not on the default PATH; add the running node's folder if asked.
if (spec.withNode) env.PATH = `${process.execPath.replace(/\/node$/, "")}:${env.PATH}`;

const manifestPath = join(outDir, "manifest.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { commands: [] };
const vars = {};
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

for (const c of spec.commands) {
  if (only && !only.has(c.id)) continue;
  // Pull values out of earlier transcripts (for example a thread id).
  for (const a of c.vars ?? []) {
    const text = readFileSync(join(outDir, `${a.from}.txt`), "utf8");
    const m = text.match(new RegExp(a.regex));
    if (!m) throw new Error(`${c.id}: no match for ${a.regex} in ${a.from}.txt`);
    vars[a.name] = m[1];
  }
  const cmd = c.cmd.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`${c.id}: unknown {{${k}}}`);
    return vars[k];
  });
  const file = join(outDir, `${c.id}.txt`);
  const codeFile = join(outDir, `.${c.id}.code`);
  const cwd = c.cwd ?? spec.cwd;
  const inner = `stty cols ${cols} rows ${rows}; ${cmd}; echo $? > '${codeFile}'`;
  const started = new Date();
  const t0 = Date.now();
  spawnSync("script", ["-q", file, "/bin/bash", "-c", inner], { cwd, env, stdio: ["ignore", "ignore", "inherit"] });
  const ms = Date.now() - t0;
  let raw = readFileSync(file, "latin1");
  // `script` echoes the end-of-input as "^D" plus two backspaces at the very start. Drop it.
  raw = raw.replace(/^(\^D|\x04)\x08\x08/, "");
  writeFileSync(file, Buffer.from(raw, "latin1"));
  const exit = existsSync(codeFile) ? Number(readFileSync(codeFile, "utf8").trim()) : null;
  if (existsSync(codeFile)) unlinkSync(codeFile);
  const row = { id: c.id, cmd, cwd, exit, startedAt: started.toISOString(), seconds: +(ms / 1000).toFixed(1) };
  manifest.commands = manifest.commands.filter((r) => r.id !== c.id).concat(row);
  console.log(`${c.id}  exit=${exit}  ${row.seconds}s  ${cmd}`);
}
manifest.commands.sort((a, b) => a.id.localeCompare(b.id));
manifest.capturedOn = new Date().toISOString().slice(0, 10);
manifest.cols = cols;
manifest.rows = rows;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
