export const SCHEMA_VERSION = 4

// 'AB' is both gym workouts trained as one session. A purely additive union
// value like ActivityType 'home' below: old backups never contain it and pass
// through untouched, so no schema bump.
export type GymWorkout = 'A' | 'B' | 'AB'
export type WorkoutType = GymWorkout | 'bike' | 'run' | 'rest'

export function isGymWorkout(w: WorkoutType | undefined): w is GymWorkout {
  return w === 'A' || w === 'B' || w === 'AB'
}

/** 'A', 'B' or 'A+B'. */
export function workoutLabel(w: GymWorkout): string {
  return w === 'AB' ? 'A+B' : w
}

// User-added activities (v4). The calendar plan prescribes only the core gym
// days; runs, rides, extra stretch sessions and home workouts are added per
// date by the user. `home` (guided bodyweight circuit, issue #1) is a purely
// additive union value — old backups round-trip untouched, so no schema bump.
export type ActivityType = 'run' | 'bike' | 'stretch' | 'home'

export interface ActivityEntry {
  type: ActivityType
  minutes?: number // run/bike/home length; stretch sessions are tracked in stretchSessions
  // Home circuits only (v52) — purely additive like SetEntry.right, no schema
  // bump: old backups simply lack them and pass through the ladder untouched.
  /** The variant level each exercise was performed at (exercise id -> 1|2|3). */
  levels?: Record<string, StretchLevelId>
  /** Whole-circuit "felt easy" — drives the harder-variant suggestion. */
  feltEasy?: boolean
}

export type ProgressionType = 'dumbbell' | 'legPress' | 'rdl' | 'cable' | 'bodyweight' | 'timed'

export interface SetEntry {
  kg?: number
  reps?: number
  seconds?: number
  rir?: number // reps in reserve
  // Per-side exercises (Side Plank, Pallof Press, Single-Arm Row, Dumbbell
  // Lunge) log one set as two halves. The outer entry is the LEFT side and
  // `right` holds the second half in the identical shape. Purely additive and
  // optional — like ActivityType 'home', it needs no schema bump: old backups
  // simply lack it, the migration ladder passes it through untouched, and the
  // classic UI ignores it while still counting one entry per set (two flat
  // entries per set would have made v1 read "3 of 3" after 1½ sets).
  right?: SetEntry
}

export interface ExerciseEntry {
  sets: SetEntry[]
  feltEasy: boolean
}

export interface Session {
  workout: WorkoutType
  done: boolean
  entries: Record<string, ExerciseEntry> // exerciseId -> entry
  // Wall-clock seconds from "Start session" to "Finish", written once when the
  // day is marked done. Optional and purely additive — like `SetEntry.right`
  // and ActivityType 'home', old backups simply lack it and round-trip
  // untouched, so no schema bump. Absent for every session logged before this
  // existed, and for one marked done without going through focus mode.
  durationSec?: number
}

export interface DayMetric {
  bodyweightKg?: number
  sleepHrs?: number
  proteinG?: number
}

// Stretch program (Phase 18). Optional, independently-logged stretching.

export type StretchLevelId = 1 | 2 | 3

export interface StretchEntry {
  holds: SetEntry[] // reuse SetEntry; seconds (and reps for flows). idx0=side1, idx1=side2
  level: StretchLevelId
  feltEasy: boolean
}

export interface StretchSession {
  done: boolean
  sessionId: string // session-plan id, e.g. 'daily' (flow then static)
  entries: Record<string, StretchEntry> // stretchId -> entry (spans both routines)
}

export interface StretchScheduleSettings {
  enabled: boolean
}

export interface AppState {
  schemaVersion: number
  startDate: string | null // ISO date e.g. "2026-06-05"
  skippedWeeks: string[] // ISO week keys e.g. "2026-W23"
  sessions: Record<string, Session> // keyed by ISO date
  stretchSessions: Record<string, StretchSession> // keyed by ISO date
  stretchSchedule: StretchScheduleSettings // dormant since v4 (kept for old backups)
  activities: Record<string, ActivityEntry[]> // keyed by ISO date (v4)
  metrics: Record<string, DayMetric> // keyed by ISO date
  milestones: Record<string, boolean> // milestone id -> achieved
}

export const EMPTY_STATE: AppState = {
  schemaVersion: SCHEMA_VERSION,
  startDate: null,
  skippedWeeks: [],
  sessions: {},
  stretchSessions: {},
  stretchSchedule: { enabled: true },
  activities: {},
  metrics: {},
  milestones: {},
}

export type Tab = 'home' | 'workout' | 'stretch' | 'hometraining' | 'metrics' | 'milestones' | 'history' | 'guide' | 'settings'

// Per-account privilege level (Phase 11). Lives in buff.db, never in CWA.
export type Privilege = 'none' | 'viewer' | 'user' | 'admin'
