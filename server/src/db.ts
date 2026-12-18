/**
 * Database layer — Node.js built-in node:sqlite (Node >= 22) + migration ladder.
 *
 * Uses the built-in `node:sqlite` module (synchronous, no native compilation).
 * API is close to better-sqlite3; swap is trivial if needed later.
 *
 * Tables (per master brief):
 *   schema_version  -- single-row version tracker
 *   users           -- one row per CWA username (Phase 3)
 *   app_state       -- per-user AppState JSON blob (Phase 4)
 *   plan            -- shared workout plan as data, seeded from catalog
 *   live_order      -- shared exercise order for live reorder (Phase 6)
 *   plan_proposals  -- Claude-generated exercise candidates awaiting approval (Phase 8)
 */

import fs from 'fs'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'
import { getPlan, getExercise } from '@letsgetbuff/shared'
import { config } from './config.js'

export type Db = DatabaseSync

// ---- Migration ladder -------------------------------------------------------

const CURRENT_DB_VERSION = 12

type Migration = (db: DatabaseSync) => void

const MIGRATIONS: Record<number, Migration> = {
  1: (db) => {
    // Initial schema (Phases 1-7)
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_version (
        id      INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        cwa_username TEXT UNIQUE NOT NULL,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS app_state (
        user_id        INTEGER PRIMARY KEY REFERENCES users(id),
        json           TEXT NOT NULL,
        schema_version INTEGER NOT NULL,
        updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS plan (
        id      INTEGER PRIMARY KEY CHECK (id = 1),
        json    TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS live_order (
        id                   INTEGER PRIMARY KEY CHECK (id = 1),
        exercise_order_json  TEXT NOT NULL,
        version              INTEGER NOT NULL DEFAULT 0,
        updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
  },
  2: (db) => {
    // Phase 8: Claude-generated exercise proposals
    db.exec(`
      CREATE TABLE IF NOT EXISTS plan_proposals (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        workout_id  TEXT NOT NULL CHECK (workout_id IN ('A', 'B')),
        request     TEXT NOT NULL,
        json        TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        proposed_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_at TEXT
      );
    `)
  },
  3: (db) => {
    // Phase 11: per-account privilege level (GYMN-only, never written to CWA's app.db).
    // none < viewer < user < admin. First-ever login bootstraps to 'admin' (see auth.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_privilege (
        user_id    INTEGER PRIMARY KEY REFERENCES users(id),
        level      TEXT NOT NULL DEFAULT 'user'
                   CHECK (level IN ('none','viewer','user','admin')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
  },
  4: (db) => {
    // Phase 12: real training-session entity (supersedes the single fixed live_order room).
    // A session links 1–2 of the two users, has a lifecycle, and owns the live order.
    db.exec(`
      CREATE TABLE IF NOT EXISTS session (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        scope_date  TEXT NOT NULL,
        workout     TEXT NOT NULL,
        mode        TEXT NOT NULL DEFAULT 'solo'   CHECK (mode IN ('solo','shared')),
        status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
        created_by  INTEGER NOT NULL REFERENCES users(id),
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        ended_at    TEXT
      );
      CREATE TABLE IF NOT EXISTS session_participant (
        session_id  INTEGER NOT NULL REFERENCES session(id),
        user_id     INTEGER NOT NULL REFERENCES users(id),
        joined_at   TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (session_id, user_id)
      );
    `)
    // live_order becomes session-scoped: one row per session_id (was the id=1 singleton).
    // Back-compat: preserve any legacy row under live_order_legacy; the session-aware seam
    // (sessions.ts) never reads it.
    db.exec('ALTER TABLE live_order RENAME TO live_order_legacy')
    db.exec(`
      CREATE TABLE live_order (
        session_id          INTEGER PRIMARY KEY REFERENCES session(id),
        exercise_order_json TEXT NOT NULL,
        version             INTEGER NOT NULL DEFAULT 0,
        scope_date          TEXT,
        scope_workout       TEXT,
        updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
  },
  5: (db) => {
    // Phase 18: server-side config store (Anthropic API key, admin-editable).
    db.exec(`
      CREATE TABLE IF NOT EXISTS server_config (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
  },
  6: (db) => {
    // Reverse plank joins the warm-up on both workouts. The plan row was seeded
    // once and never re-reads the catalog, so update the stored JSON in place —
    // touching only the warmup strings so Claude-approved additions survive.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() will insert the new catalog after migrations
    try {
      const plan = JSON.parse(row.json) as { version: number; workouts: { id: string; warmup?: string }[] }
      for (const w of plan.workouts) {
        if (!w.warmup || /plank/i.test(w.warmup)) continue
        if (w.id === 'A') {
          // Elliptical is away from the floor — both plank sets go after the cardio.
          w.warmup = `${w.warmup}, then 2x 30-second reverse plank`
        } else if (w.id === 'B') {
          // Rower sits next to the floor — the two plank sets interleave.
          w.warmup = '5-minute rowing, then 30-second reverse plank, then 5-minute rowing, then 30-second reverse plank'
        }
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 6: could not update plan warmups', err)
    }
  },
  7: (db) => {
    // Side plank (A) and standing calf raise (B) join the plan — appended to the
    // stored row (same in-place pattern as migration 6) with defs taken from the
    // catalog, so Claude-approved additions and any live reordering survive.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() inserts the current catalog
    try {
      const plan = JSON.parse(row.json) as { version: number; workouts: { id: string; exercises: { id: string }[] }[] }
      const additions: Array<[string, string]> = [['A', 'side-plank'], ['B', 'standing-calf-raise']]
      for (const [workoutId, exerciseId] of additions) {
        const w = plan.workouts.find(x => x.id === workoutId)
        const def = getExercise(exerciseId)
        if (w && def && !w.exercises.some(e => e.id === exerciseId)) {
          w.exercises.push(def as unknown as { id: string })
        }
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 7: could not append new exercises', err)
    }
  },
  8: (db) => {
    // GitHub bug reporting: per-user OAuth device-flow token (scope public_repo).
    // github_login is display-only and may be null if GET /user failed at connect.
    db.exec(`
      CREATE TABLE IF NOT EXISTS github_tokens (
        user_id      INTEGER PRIMARY KEY REFERENCES users(id),
        token        TEXT NOT NULL,
        github_login TEXT,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
  },
  9: (db) => {
    // Balance the two gym days: workout B ran 8 exercises to A's 6, so the
    // standing calf raise moves B -> A. Logged sets are keyed by exercise id, so
    // history follows the exercise; same in-place plan edit as migrations 6/7.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() inserts the current catalog
    try {
      const plan = JSON.parse(row.json) as {
        version: number
        workouts: { id: string; exercises: { id: string }[] }[]
      }
      const from = plan.workouts.find(w => w.id === 'B')
      const to = plan.workouts.find(w => w.id === 'A')
      const i = from?.exercises.findIndex(e => e.id === 'standing-calf-raise') ?? -1
      if (from && to && i >= 0 && !to.exercises.some(e => e.id === 'standing-calf-raise')) {
        const [def] = from.exercises.splice(i, 1)
        to.exercises.push(def)
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 9: could not move standing calf raise', err)
    }
  },
  10: (db) => {
    // Plan v5: load modes (perHand/single/total) + authored rationale join every
    // catalog exercise. Same in-place patch as migrations 6/7/9 — copy the new
    // fields per exercise from the catalog so Claude-approved additions and any
    // reordering survive; exercises unknown to the catalog are left untouched.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() inserts the current catalog (v5)
    try {
      const plan = JSON.parse(row.json) as {
        version: number
        workouts: { id: string; exercises: Array<{ id: string; load?: unknown; rationale?: unknown }> }[]
      }
      for (const w of plan.workouts) {
        for (const e of w.exercises) {
          const def = getExercise(e.id)
          if (!def) continue // AI-added exercise: nothing authored to copy
          if (def.load && e.load == null) e.load = def.load
          if (def.rationale && e.rationale == null) e.rationale = def.rationale
        }
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 10: could not add load modes and rationale', err)
    }
  },
  11: (db) => {
    // Weighted back extension joins Workout B (plan v6): the direct lower-back
    // hinge B lacked, balancing A's RDL across the week. Same in-place append
    // pattern as migration 7, inserted after the lat pulldown when it is still
    // where the catalog put it, otherwise appended.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() inserts the current catalog (v6)
    try {
      const plan = JSON.parse(row.json) as { version: number; workouts: { id: string; exercises: { id: string }[] }[] }
      const w = plan.workouts.find(x => x.id === 'B')
      const def = getExercise('back-extension')
      if (w && def && !w.exercises.some(e => e.id === 'back-extension')) {
        const after = w.exercises.findIndex(e => e.id === 'lat-pulldown')
        w.exercises.splice(after >= 0 ? after + 1 : w.exercises.length, 0, def as unknown as { id: string })
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 11: could not append back extension', err)
    }
  },
  12: (db) => {
    // Workout B ran longer than A (28 vs 25 set-sides), so the dumbbell curl moves
    // B -> A: A has no elbow-flexor work, so nothing doubles up. Inserted after the
    // shoulder press when it is still there, otherwise appended. Logged sets are
    // keyed by exercise id, so history follows; same in-place edit as migration 9.
    const row = db.prepare('SELECT json, version FROM plan WHERE id = 1').get() as
      | { json: string; version: number }
      | undefined
    if (!row) return // fresh DB: seedPlan() inserts the current catalog
    try {
      const plan = JSON.parse(row.json) as {
        version: number
        workouts: { id: string; exercises: { id: string }[] }[]
      }
      const from = plan.workouts.find(w => w.id === 'B')
      const to = plan.workouts.find(w => w.id === 'A')
      const i = from?.exercises.findIndex(e => e.id === 'dumbbell-curl') ?? -1
      if (from && to && i >= 0 && !to.exercises.some(e => e.id === 'dumbbell-curl')) {
        const [def] = from.exercises.splice(i, 1)
        const after = to.exercises.findIndex(e => e.id === 'seated-shoulder-press')
        to.exercises.splice(after >= 0 ? after + 1 : to.exercises.length, 0, def)
      }
      plan.version = row.version + 1
      db.prepare('UPDATE plan SET json = ?, version = ? WHERE id = 1').run(
        JSON.stringify(plan), plan.version,
      )
    } catch (err) {
      console.error('[db] Migration 12: could not move dumbbell curl', err)
    }
  },
}

function getDbVersion(db: DatabaseSync): number {
  try {
    const row = db.prepare('SELECT version FROM schema_version WHERE id = 1').get() as
      | { version: number }
      | undefined
    return row?.version ?? 0
  } catch {
    return 0
  }
}

function setDbVersion(db: DatabaseSync, version: number): void {
  db.prepare(
    'INSERT INTO schema_version (id, version) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version',
  ).run(1, version)
}

/**
 * Snapshot the database before any migration touches it, so a bad migration is
 * always recoverable (`backups/buff-pre-migration-vN.db`, N = the version being
 * left). Uses `VACUUM INTO` like backup.ts — a raw file copy of a WAL database
 * can miss transactions in the -wal sidecar. The daily backup scheduler only
 * starts AFTER openDb() has migrated, so it cannot provide this snapshot.
 * A failed snapshot aborts startup: migrating without a safety net is worse
 * than not starting.
 */
function snapshotBeforeMigration(db: DatabaseSync, fromVersion: number): void {
  const dir = path.join(path.dirname(config.buffDbPath), 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, `buff-pre-migration-v${fromVersion}.db`)
  // VACUUM INTO refuses to overwrite; a leftover from a previous run of the
  // same migration (e.g. a crash before setDbVersion) should be replaced.
  if (fs.existsSync(dest)) fs.unlinkSync(dest)
  db.prepare('VACUUM INTO ?').run(dest)
  console.log('[db] Pre-migration snapshot:', dest)
}

function runMigrations(db: DatabaseSync): void {
  const current = getDbVersion(db)
  if (current >= CURRENT_DB_VERSION) return
  if (current > 0) snapshotBeforeMigration(db, current) // fresh DB: nothing to save
  for (let v = current + 1; v <= CURRENT_DB_VERSION; v++) {
    const migration = MIGRATIONS[v]
    if (!migration) throw new Error(`Missing DB migration for version ${v}`)
    console.log('[db] Running migration to version', v)
    migration(db)
    setDbVersion(db, v)
  }
  console.log('[db] Schema at version', CURRENT_DB_VERSION)
}

// ---- Seeding ----------------------------------------------------------------

function seedPlan(db: DatabaseSync): void {
  const existing = db.prepare('SELECT id FROM plan WHERE id = 1').get()
  if (existing) return
  const plan = getPlan()
  db.prepare('INSERT INTO plan (id, json, version) VALUES (?, ?, ?)').run(
    1, JSON.stringify(plan), plan.version,
  )
  console.log('[db] Seeded plan (version', plan.version + ')')
}

// ---- Open -------------------------------------------------------------------

export function openDb(): Db {
  const db = new DatabaseSync(config.buffDbPath)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  runMigrations(db)
  seedPlan(db)
  // live_order is session-scoped (Phase 12) and seeded per session on creation —
  // no global row to seed here.
  console.log('[db] Ready at', config.buffDbPath)
  return db
}
