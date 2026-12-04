# scripts/recording: silent proof videos for a voiceover added later

Tools for the resume-claim videos in plan 42 (`plans/42-resume-claim-tutorials.md`, gitignored). Each
video is 1920x1080, 30 fps, no audio. BAM adds the voice later. Finished takes live in
`plans/recordings/<date>-<slug>/` (gitignored), never in git.

## The rules these follow

- **Real output only.** Terminal shots replay transcripts captured from commands that really ran.
  Nothing is typed into a transcript by hand. Keep the `transcripts/` folder next to every video.
- **No keys.** `capture.mjs` builds each command's environment from scratch (PATH, HOME, LANG, TERM,
  plus only what the command list names), so a key in your shell cannot reach a take.
- **Cached Playwright headless shell, never Google Chrome** (it crashes headless on this Mac).
  Playwright resolves from this repo's `node_modules`.
- **No slowMo.** It starves the screencast (plan 33). Pacing is explicit waits.
- **No burned-in captions.** The `.srt` files are timing guides for the editor.

## The files

| File | What it does | Tested |
|---|---|---|
| `capture.mjs` | Runs a list of commands in a real terminal (a pty from macOS `script`), saves each one's raw output with color codes to `<id>.txt`, and writes `manifest.json` (command, folder, exit code, start time, seconds) | Yes, 2026-12-03 (V2 to V5) |
| `record-stage.mjs` | Records a take: replays transcripts in a terminal drawn with xterm.js (typed-command animation, holds sized for about 140 words a minute) and shows code slices pinned to a commit with `git show`. Writes the raw `.webm` and `cues.json` | Yes, 2026-12-03 (V2 to V5) |
| `code_html.py` | Pygments helper for `record-stage.mjs`: one file slice to highlighted HTML with real line numbers | Yes, through `record-stage.mjs` |
| `post.py` | Trims the raw take, converts it to H.264 yuv420p 30 fps with faststart, and writes `shots.srt` and `cue-sheet.draft.md` from `cues.json` | Yes, 2026-12-03 |
| `record-notebook.mjs` | The 2026-12-02 durable HITL notebook recorder (plan 42, Appendix A), generalized: takes the notebook URL and an optional lesson map instead of hard-coded ones | Not run in this form. The original it comes from ran on 2026-12-02 |
| `record-local.mjs` | Records a web app from a shot list (plan 42, section 4.7, verbatim) | Smoke test only: one `data:` page, 2026-12-03 |
| `demo-type.sh` | Types each line of a shots file and waits for Return, for recording a real terminal by hand (plan 42, section 4.7, verbatim) | Not run (needs a person at the keyboard) |

## Terminal and code videos: the three steps

```bash
# 1. Capture. commands.json names the folder, the clean env, and each command with an id.
node scripts/recording/capture.mjs <commands.json> <transcriptsDir>
#    ONLY=05-run,06-show node ... re-captures just those ids.

# 2. Record. take.mjs lists the shots: which transcripts to play and which code to show.
node scripts/recording/record-stage.mjs <take.mjs> <rawDir>

# 3. Convert and write the timing files.
python3 scripts/recording/post.py <rawDir> plans/recordings/<date>-<slug> <slug> --title "<title>"
```

`commands.json`:

```json
{
  "cwd": "/abs/path/to/a/recording/worktree",
  "cols": 100, "rows": 29, "withNode": true,
  "env": { "STORAGE_DATABASE_URL": "postgresql://postgres@localhost:5434/demo" },
  "commands": [
    { "id": "01-commit", "cmd": "git log -1 --format='%h  %ad  %s' --date=short" },
    { "id": "02-run", "cmd": "uv run triage run --fixture fixture-04" },
    { "id": "03-resume", "cmd": "uv run triage resume --thread-id {{thread}} --decision approved",
      "vars": [ { "name": "thread", "from": "02-run", "regex": "thread_id: ([0-9a-f-]{36})" } ] }
  ]
}
```

`withNode` puts the running Node's folder on PATH (nvm's Node is not on the default PATH). `{{name}}`
pulls a value out of an earlier transcript, so a thread id printed by one process feeds the next.

`take.mjs` (see the header of `record-stage.mjs` for every step):

```js
export default {
  transcripts: "/abs/path/to/transcripts",
  prompt: "my-repo % ",                       // the clean prompt from plan 42 section 4.2
  termLabel: "Terminal: my-repo",
  meta: { repo: "dapperAuteur/my-repo", sha: "abc1234", date: "2026-12-03" },
  shots: [
    { title: "The commit", voice: "One sentence BAM will say.", steps: [ { term: true }, { run: "01-commit" } ] },
    { title: "The graph", voice: "...", steps: [ { code: { git: "/abs/repo", sha: "abc1234", path: "src/graph.py", from: 50, to: 75, hl: ["59-64"] } } ] },
  ],
};
```

Steps: `term`, `clear`, `run`, `cd` (types a `cd` and switches the prompt), `type` (only for commands
that print nothing), `scrollTo` (puts a line of the buffer near the top), `scrollBottom`, `code`, `split`
(two code slices side by side), `hold`. Each shot then holds until its `voice` line fits.

## Needs on this machine

- Playwright in this repo's `node_modules` and a cached `chromium_headless_shell-*` in
  `~/Library/Caches/ms-playwright/`.
- xterm.js 4.x (MIT). Not vendored here. `record-stage.mjs` looks at `XTERM_JS`, then
  `node_modules/@xterm/xterm/lib/xterm.js`, then the copy bundled with the Panel package in Anaconda.
- `python3` with Pygments, `ffmpeg`, `ffprobe`, and macOS `script`.

## Habits that keep a take honest

- Film from a git worktree pinned to the commit you will name, placed next to the real repo
  (`git worktree add --detach ../<repo>-rec <sha>`). It has no `.env` files. Remove it when done.
- Never `cd` the capture into a folder with a `.env` that the tool loads on its own.
- Read every number in the VOICE line off the transcript, not from memory or the plan.
- Check three frames of each finished MP4 (`ffmpeg -ss <t> -i video.mp4 -frames:v 1 f.png`) for blank
  screens, cut-off text, and paths or values that should not be there.
