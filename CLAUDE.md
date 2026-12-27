# CLAUDE.md — Let's Get Buff (GYMN)

Context for every session. "GYMN" is a product/folder label only; internal package/file/DB
names stay `letsgetbuff` / `buff.db` — no rename pass.

## What this is
A two-user, server-backed workout tracker with **live shared exercise reordering** over
WebSocket during joint workouts. React + Vite + TS front end, Fastify + SQLite backend,
self-hosted in one Docker container on a Debian VPS. Exactly two users, one shared plan,
separate per-user logs. The calendar prescribes only the two gym days (Tue = A, Sat = B; both can be
trained as one `'AB'` session, with A's warm-up only);
runs, rides and stretch sessions are **user-added activities** (`AppState.activities`,
schema v4) logged from the Home view.

## Repo layout (npm-workspaces monorepo)
- `client/` — Vite React app. `src/engine` = pure logic (schedule, progression, REUSED
  unchanged), `src/catalog` = plan-as-data seed, `src/store` = server-sync + offline cache,
  `src/views`, `src/components/mobile` = the phone layout (see below).
- `server/` — Fastify app. `index.ts` (bootstrap, static serving, `/api/health`),
  `auth.ts` (CWA login), `db.ts` (schema + migrations), `api.ts` (REST data sync + plan),
  `ws.ts` (live reorder + presence), `claude.ts` (AI exercise discovery), `backup.ts`.
- `shared/` — types + engine/catalog importable by both client and server.
- `Dockerfile`, `docker-compose.yml`, `.github/workflows/deploy.yml`.

## Stack
Node 22+ using the **built-in `node:sqlite`** (processes run with `--experimental-sqlite`),
TypeScript, Fastify 5, `ws`, dnd-kit (drag), React + Vite, `@anthropic-ai/sdk` (server-side
only). One container serves the static client build + API + WS on **port 8585**.

## Commands (from repo root)
- `npm run dev` — client + server together (live reload).
- `npm run build` — builds client + server (the Docker build also compiles `shared` first).
- `npm start` — production server (`node --experimental-sqlite server/dist/index.js`).
- `npm test` — client + shared tests. Server tests: `npm test -w server`.

## Hard invariants (must hold in every change)
- **JSON export/import must never break.** Old backup files always import — migrated through
  the schema-version ladder (`upgrade`/`migrate` in `shared/src/lib/migrate.ts`, run by BOTH
  client and server on every read/write path), never rejected. The `AppState` JSON
  (schemaVersion, startDate, skippedWeeks, sessions, stretchSessions, activities, metrics,
  milestones) is a stable public contract; extend it only by bumping `SCHEMA_VERSION` and
  adding a ladder step (`validateImport` in `client/src/store/persistence.ts` wraps `upgrade`).
  Any phase touching state/persistence must verify a real old backup round-trips
  (export → import → identical effective state).
- **CWA auth is read-only.** Credentials verified against Calibre-Web Automated's `app.db`
  `user` table (Werkzeug `scrypt:` / `pbkdf2:sha256:` — detect by prefix). The app never stores
  passwords; it issues its own HttpOnly, SameSite JWT cookie. Privilege levels live in
  `buff.db` (`user_privilege`), never in CWA. First-ever login bootstraps `admin`; every later
  new account starts at `none` (locked out) until an admin grants a level.
- **Guest mode writes nothing.** "Continue as guest" on the login screen opens the whole app
  on a seeded in-memory state (`client/src/store/guest.ts`). Every write path is shut off at
  the choke point in `store/persistence.ts` — no `/api/state`, no localStorage, no proxy
  queue — and account-bound UI (sessions/WS, partner history, backup/restore, AI proposals,
  GitHub, bug report) is hidden. Only `GET /api/plan` is public (read-only, no user data);
  any new guest-visible endpoint must stay read-only. Never add a guest write path.
- **Bump `/api/health` `version` every phase** — it's how you confirm what's deployed.

## Data model (buff.db — separate from CWA's app.db)
`users`, `app_state` (per-user AppState blob), `plan` (single shared row, seeded from catalog),
`live_order` (session-scoped order + monotonic `version` for last-write-wins), `plan_proposals`
(Claude discovery), `user_privilege`. Presence is in-memory only. Client `localStorage` is an
offline cache + outbound mutation queue, not the system of record.

## Deployment — ALREADY SET UP, don't rebuild it
- **Push to `main`** → GitHub Actions (`.github/workflows/deploy.yml`) builds the Docker image,
  pushes it to `ghcr.io/andreasschmidtjensen/letsgetbuff`, then SSHes into the VPS and runs
  `git pull` + `docker compose pull` + `docker compose up -d`. **The server never builds** — it
  only pulls the prebuilt image.
- Server: Debian VPS, app dir `/opt/letsgetbuff`, container `letsgetbuff` on port 8585, running
  alongside Calibre-Web Automated. The `.env` (SESSION_SECRET, ANTHROPIC_API_KEY) lives **only**
  on the server — never commit it (`.gitignore` enforces this).
- **Rollback:** `git revert <bad-commit> && git push` redeploys the previous version.
- **Verify a deploy:** `curl https://letsgetbuff.dk/api/health` — `version` should match the phase
  you just shipped and `sha` the commit. (Port 8585 is firewalled, so the raw IP won't answer.)
- **Verify what a *browser* is running:** the header badge next to 🐛 shows `v<version> · <sha>`,
  where the sha is baked into the bundle at build time (Docker build-arg ← `${{ github.sha }}`).
  If it disagrees with the server's sha the badge turns amber with ⚠ and offers a reload that
  unregisters the service worker — the PWA caches aggressively, so "deployed" ≠ "loaded".

## Phone layout (v62, opt-in)
Off by default; per device via Settings, the phone menu or `?phone=1` / `?phone=0`
(`lib/mobileUi.ts`). When on, `useIsPhone()` && not e-ink renders `PhoneShell`: no tab bar, just `StartScreen` (pick a session,
one-tap start) and a menu for every other page. A gym session runs in `SessionList` — one list,
current exercise open, rows draggable throughout. Each session type owns a colour (`.m-tint-*` in
`mobile.css`). **E-ink and wide screens keep the classic layout**; `data-mobile` is never set with
the e-ink theme. An order changed without an open socket is held in `useLiveOrder` and sent on
connect.

## Build plan & working style
Phased rebuild. **Per-session protocol: read `build-plan/00-MASTER-BRIEF.md` + the one relevant
`build-plan/PHASE-N-*.md`, implement that phase only, keep context small.** Feature backlog in
`feature-backlog.md`. Phases 1–9 are complete (their notes are appended into the master brief);
phases 10–17 are the backlog (fix AI key, privilege levels, session model, session-start UI,
timer/sound, rest timer, proxy input, history charts). Use plan mode (Shift+Tab) before large
multi-file changes.

## Environment note
Phases 1–9 were built inside a sandboxed, OneDrive-mounted environment that needed FUSE /
`shutil.copy2` write workarounds and had esbuild/node_modules quirks. **None of that applies in
Claude Code running natively on your machine** — write files directly and use normal
`npm install`. Ignore any FUSE/OneDrive workaround instructions left in the phase notes.
