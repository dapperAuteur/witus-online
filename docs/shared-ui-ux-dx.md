<!-- witus-shared-ui-ux-dx v2 -->
# WitUS shared UI / UX / DX conventions (canonical, flattened)

Single consolidated rule set, harvested from every ecosystem repo's `STYLE_GUIDE.md` /
`CONTRIBUTING.md` / `CLAUDE.md` and de-conflicted into one opinionated standard. Edit here; the sync
script (`scripts/sync-claude-rules.mjs`) does **not** inject this file's body into repos — instead
each repo's managed block points here, so there's one place to read. When a repo's local
`STYLE_GUIDE.md` disagrees with this file, **this file wins** and the local one should be reconciled
on next touch.

## Default stack (flattened target)

**Neon Postgres + Drizzle ORM + pnpm + Vitest (unit) + Playwright (E2E) + axe-playwright (a11y).**
New repos and existing Drizzle-lineage repos follow this.

**Grandfathered exceptions — Supabase + Postgres/RLS + npm, do NOT migrate yet:**
- **CentenarianOS** (`gemini/centenarian-os`)
- **Work.WitUS / ContractorOS** (`gemini/contractor-os`)

These two run on Supabase (Postgres + RLS + Supabase Auth with MFA), **on one shared Supabase project** (see below), and keep
that tooling until BAM decides otherwise. Their DB/testing sections below apply to
them; everything non-stack-specific (a11y, UX, microcopy, git, TypeScript, naming) applies to them
too.

**Checked against `package.json` on `origin/main`, 2026-10-05:** neither of the two actually has
Jest installed. CentenarianOS runs unit tests with Node's built-in `node --test` plus a Playwright
accessibility suite; Work.WitUS runs `node --test` suites only. Both use npm.

**Database split: NOT done for these two (verified 2026-10-30).** Every other ecosystem app has its own
database. CentenarianOS and Work.WitUS production both use the same Supabase project: the public Supabase
URL in each live site's browser bundle is the same project, and Work.WitUS's code reads only the
unprefixed `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`. The separate database attached to
the Work.WitUS Vercel project through the Supabase integration (the `SUPABASE__*` variables) is connected
but unused by code. A 2026-10-28 note here said the split was done; that was based on the dashboard
showing a second database, not on what the code reads. The shared-DB safety rules below are in force
for these two until CentenarianOS plan 55 Phase 3 moves the tables and both apps point at their own
projects.

**Pending decision, not yet reconciled:** `tour-manager-os` (Supabase + Vitest + npm) and
`fly-witus` (already Neon + Drizzle, npm, no unit runner). An earlier version of this file listed
both as Supabase + Jest; neither is. See `plans/user-tasks/` for the migrate-or-grandfather task.
Until decided, they stay as-is; do not migrate their stack on the side.

---

## Conflict resolutions (the 12 that differed across repos)

Canonical winner in **bold**; losing variants noted so you recognize legacy code.

1. **Named exports only; `export default` only for Next.js pages/layouts. Plain `function`
   declarations — no `React.FC`.** (Legacy: default-export + `React.FC` in flashlearn UI doc, fly-witus.)
2. **Feature/domain colocation.** Server components by default; add `"use client"` only when
   interaction/state needs it; co-locate a client component beside its route, promote to
   `src/components/` only when used by ≥2 routes. (Legacy: Atomic Design in flashlearn.)
3. **Tailwind utilities only — no custom CSS files, no CSS Modules.** Dynamic-only values may use
   inline `style={{}}`. Use the `cn()` helper (`@/lib/utils`) for conditional classes.
4. **Dark mode: `prefers-color-scheme` + Tailwind `dark:` is required and must be contrast-checked, and
   every app shows a manual System / Light / Dark switch** (v2, 2026-12-15; BAM's instruction of 2026-12-07).
   The page says which mode it is showing and where it came from ("Showing: dark, from your system"); the
   choice persists per browser and applies before first paint (no flash of the wrong scheme); the contrast
   check covers both schemes. Reference: the Guardrail Lab's switch (`witus-guardrail-lab`, branch
   `feat/theme-switch`). Existing apps add the switch with their next UI change; no sweep is scheduled.
5. **Neutrals use `slate-*`, never `gray-*`** (the most common contrast bug is `text-gray-*`).
6. **Ban em/en dashes in user-facing copy and docs; use commas, periods, parentheses.** Ban the
   stock-word list: *delve, crucial, vital, seamless, myriad, revolutionary, game-changing,
   powerful*. No filler openers, short plain sentences. Preserve brand caps (`WitUS`, `RideWitUS`,
   `CentenarianOS`, `FlashLearnAI`). (Legacy: ride-wit-us permitted em dashes sparingly.)
7. **Component files `kebab-case.tsx` → `PascalCase` component.** Hooks `useThing`; constants
   `SCREAMING_SNAKE_CASE` (local `camelCase`); booleans prefixed `is/has/should`. (Legacy: PascalCase
   filenames in cent-agility, centenarian-os, flashlearn.)
8. **Component size cap ≤ 300 lines** (soft — extract earlier when it aids clarity).
9. **No `any`. Use `unknown` and narrow; no non-null `!`.** If an `any` is truly unavoidable, use
   `// eslint-disable-next-line @typescript-eslint/no-explicit-any` with a one-line why-comment.
10. **Server-action / API return envelope: `{ ok: true; data: T } | { ok: false; error: string;
    code: string }`. Never throw to a client component.** (Legacy: `{ data } | { error }` in TMOS.)
11. **Conventional Commits, allowed types: `feat fix chore docs refactor test style perf build ci
    a11y i18n`.** Write the message after the work, describing the actual diff.
12. **Comments: default to minimal; comment the *why* (constraint/workaround), not the *what*.
    JSDoc on exported/public functions and non-obvious props. `TODO(#issue)` format.**

---

## UI (apply everywhere)

- **Mobile-first:** design at 375×667, scale up with `sm:`/`lg:`. No horizontal scroll ≥ 320px.
- **Touch targets ≥ 44×44px:** `min-h-11` compact / `min-h-12` primary; icon buttons
  `min-h-11 min-w-11 flex items-center justify-center`.
- **Focus visible (verbatim):** `focus-visible:outline-2 focus-visible:outline-offset-2
  focus-visible:outline-current` (products may theme the color).
- **Contrast:** ≥ 4.5:1 text, ≥ 3:1 large text + UI components, verified in **both** light and dark.
- **Tailwind v4 syntax:** `shrink-0` not `flex-shrink-0`; `bg-linear-to-b` not `bg-gradient-to-b`.
- **Spacing on the 4px scale** (`p-4`, `gap-6`, `m-2`).
- **Semantic HTML + ARIA:** `<button>` for actions, `<a>`/`<Link>` for nav; icon-only buttons need
  `aria-label`; decorative icons `aria-hidden="true"`; no skipped heading levels; meaningful `alt`
  (never a filename; `alt=""` if decorative). External `target="_blank"` links get
  `rel="noopener noreferrer"` + an `sr-only` "opens in new tab" indicator.
- **Motion:** respect `prefers-reduced-motion`; hover transforms use `motion-safe:`; required
  animations get an instant-set fallback.
- **Per-product accent tokens are fine** (CentenarianOS sky/fuchsia, Work.WitUS amber, RideWitUS
  Monon-Chalk, etc.) — but neutrals stay `slate-*` and contrast rules are non-negotiable.

## UX (apply everywhere)

- **Route-level states:** use `loading.tsx` and `error.tsx`; error boundaries in client components.
- **Error pages keep the app shell (added 2026-11-04):** the not-found page (404), the route error
  boundary (`error.tsx`), and the 500 page render the app's normal header (with the "Sign in"
  control above) and footer, so a lost visitor can still sign in or navigate. In Next.js, put
  `not-found.tsx` and `error.tsx` inside the layout that renders the shell (a root `app/not-found.tsx`
  must render the header and footer itself when the root layout does not); `global-error.tsx`
  renders its own minimal shell (its own `<html>`/`<body>`, the brand name, a home link, and a
  Sign in link) because the root layout is the thing that failed. Every error page has exactly one
  `<h1>`, a plain message, a link home, and never shows a stack trace or the raw error message to
  the visitor (an opaque digest id for support is fine). Django apps ship `templates/404.html` and `templates/500.html` that extend the base
  template (500 may use a minimal standalone shell, since the base template's context processors
  can be what failed), checked with `DEBUG=False`. Check: request a missing path on production and
  confirm the HTML contains the Sign in link and the `<footer>`. Why: BAM found apps whose 404 and
  500 pages dropped the header and footer, leaving visitors on a dead end (2026-11-04).
- **Every 4xx and 5xx is handled gracefully (added 2026-11-06):** BAM: "every app should gracefully
  handle 400/500 errors." Beyond the 404 and 500 pages above: 401 sends the visitor to sign in and back
  to where they were; 403 shows a "you don't have access" page in the shell that names who to ask; 400
  and 422 from a form show the problem next to the field in plain words (never a status code or raw
  JSON); 429 says to wait and retry, with the wait if known; 5xx from an API call made by a page shows a
  short message with Try again, keeps what the person typed, and logs the detail server-side (Sentry,
  scrubbed). A vendor's raw error (for example a Gemini or Stripe JSON body) never reaches the screen; an
  admin tool may show it behind a "Full error" toggle. API routes return a consistent JSON shape
  (`{ ok: false, error, code }`) so pages can do all of this.
- **Announce async:** loading gets `role="status"` + SR text; success `role="status"
  aria-live="polite"`; errors `role="alert"`.
- **Forms:** validate client-side for UX, server-side for security. Every input has an associated
  `<label>` (htmlFor+id); wire errors via `aria-describedby` + `role="alert"`. `aria-label` is a
  fallback, not the default.
- **Sign-in control (added 2026-10-16):** every public header shows a link whose accessible name is
  exactly "Sign in", pointing at the app's sign-in route, whenever the visitor is not authenticated
  (including while the session is still loading), and a "Sign out" control when authenticated. Never
  replace it with a neutral label ("Apps", "Account", "Hub"): add a second link instead. Each app
  keeps an e2e test tagged `@smoke` that asserts the link on the home page, so a rename fails the
  preview and production checks. Why: witus.online shipped from 2026-05-13 to 2026-10-16 with the
  control renamed to "Apps" and BAM reported it twice as "no login button".
- **Zero-alert policy:** never `alert()`/`confirm()` — use the app's Toast/Modal system.
- **Focus management:** on modal open focus first interactive element; on close return focus to the
  trigger; after route change focus the main heading. Prefer Radix Dialog (focus trap + restore).
- **Offline scope is per-product** but always: dashboard/admin/API/auth are network-only (never serve
  stale); offline queues sync on reconnect where a product supports it.
- **i18n:** en + es strings live in dictionary JSON loaded via `getDictionary(lang)` — no string
  literals in components; every new string lands in both locales in the same commit. No `next-intl`.
  Spanish is hand-translated, never machine.

## DX (apply everywhere)

- **TypeScript strict**, path alias `@/*` (base is repo-specific: `src/*` or repo root — never
  relative paths going up more than one level).
- **Next 15/16:** `params`/`searchParams` are Promises — `await` them. When an `@AGENTS.md` Next
  codemod block is present, read `node_modules/next/dist/docs/` before writing Next code
  (`middleware.ts` → `proxy.ts`).
- **Component structure order:** imports (external → internal → types) → local types → component
  (hooks → handlers → render).
- **Env vars:** `NEXT_PUBLIC_` only for browser-needed values; validate via a zod `env.ts`; never
  read/commit `.env*` except `.env.example`. Side-effect libs (email/SMS/API) degrade to a dev-log
  fallback when env is missing so preview deploys never send real traffic.
- **Secrets:** OAuth/store tokens encrypted at rest before DB; cross-repo webhooks HMAC-signed
  (5-min skew, constant-time compare).
- **Logging / PII:** log only non-sensitive identifiers (`source`, `form_type`, `submission_id`,
  `http_status`) — never payloads, bodies, secrets, signatures, emails, phones, captions, or media
  URLs. Wrap PII writes in try/catch that logs error *class names* only (ORMs leak params). No
  `console.log` left behind.
- **Media (Cloudinary):** signed uploads; build delivery URLs via helpers, never by hand; only
  surface assets with `status === "ready"`.
- **Post-deploy steps are automated:** migrations, reference-data seeds, and syncs run from a
  workflow on merge to `main` (plus `workflow_dispatch`), with the manual fallback in the repo's
  tracked `docs/` runbook and a Run button on the witus.online admin. Full rule: shared rules v9,
  "Post-deploy automation rule". **Until a repo has that workflow**, the old gate holds: any DB
  migration files a `plans/user-tasks/NN-run-migration-*.md` before the branch can merge
  (`DATABASE_URL` from shell, never `.env`).

### Stack-specific: DATABASE

- **Default (Neon + Drizzle):** schema in `src/db/schema/*.ts` (one file per group) + barrel
  `index.ts`; `pnpm db:generate`; **never rename Drizzle-assigned migration files**; hand-edit
  generated SQL only for missed constraints, with a comment; prod via `pnpm db:migrate:prod`.
- **Grandfathered (Supabase — CentOS, ContractorOS):** numbered migrations `NNN_description.sql`;
  RLS policy in the same migration as the table (`<table>_<role>_<action>`); tables plural
  snake_case; FK `<table_singular>_id`; use `.maybeSingle()` not `.single()`; service-role client for
  RLS-bypass routes; update `seed.sql` + run `npm run db:types`. **Shared-DB safety:** migrations
  additive only (`ADD COLUMN IF NOT EXISTS`), never drop/rename shared tables/columns, copy new
  migrations to both repos, `profiles` is shared.

### Stack-specific: TESTING

- **Default (Vitest + Playwright):** Vitest for pure logic, Playwright ≥1 happy-path per critical
  flow, axe-playwright/pa11y-ci over the enumerated a11y-critical page list. Tests next to code, E2E
  in `tests/e2e/`. CI gate: typecheck + lint + unit + E2E + a11y all green before merge.
- **Grandfathered (Jest + RTL — CentOS, ContractorOS):** Jest + React Testing Library, 80%+ coverage
  on business logic, tests co-located. Test behavior not implementation (`screen` + `getByRole`).
  *Reality check 2026-10-05:* neither repo has Jest installed today (CentenarianOS: `node --test` +
  Playwright a11y; Work.WitUS: `node --test`). Whether to adopt Jest + RTL here or move them to the
  default Vitest line is an open decision for BAM; this line records the earlier intent.

## References for the divergence

Two lineage clusters produced most non-conflicting divergence: **Neon+Drizzle+pnpm+Vitest**
(shop-witus, witus-learn, stream-witus, wanderlearn) vs **Supabase+RLS+npm+Jest** (centenarian-os,
contractor-os, tour-manager-os, fly-witus). That second label was the survey's grouping; as of
2026-10-05 none of those four runs Jest, and fly-witus is on Neon + Drizzle (see the top section). `flashlearn-ai/docs/guides/ui-component-guidelines.md`
and `centenarian-academy/docs/ComponentGuide.md` are the two out-of-step legacy docs (React.FC,
default exports, Atomic Design, CSS Modules) — treat them as superseded by this file.
