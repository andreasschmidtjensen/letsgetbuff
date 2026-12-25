import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/store'
import BugButton from '../components/mobile/BugButton'
import { useEinkMode } from '../store/einkMode'
import YouTubeEmbed from '../components/YouTubeEmbed'
import { useCountdown } from '../components/CountdownTimer'
import { preloadTimerSounds, isSoundOff } from '../lib/sounds'
import { unlockAudio, useWakeLock } from '../lib/audioUnlock'
import { dateKey } from '@letsgetbuff/shared'
import {
  getSessionStretches, getStretchLevel,
  explainStretchLevel, describeStretchLevel,
} from '@letsgetbuff/shared'
import type { StretchDef, StretchLevelId, StretchEntry, SetEntry } from '@letsgetbuff/shared'

const MUTE_KEY = 'letsgetbuff-mute'
const SESSION_ID = 'daily'
// Set by WorkoutView's "Start warm-up flow" button before navigating here.
export const START_WARMUP_FLAG = 'letsgetbuff-start-warmup'

function fmt(secs: number): string {
  const m = Math.floor(secs / 60)
  const s = Math.max(0, secs) % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

function timingSecs(lvl: { holdSeconds?: number; durationSeconds?: number }): number {
  return lvl.holdSeconds ?? lvl.durationSeconds ?? 30
}

// ── Countdown timer (hold or flow) ───────────────────────────────────────────

function StretchTimer({ seconds, label, onComplete, audioCtx, muted }: {
  seconds: number; label: string; onComplete: () => void
  audioCtx: AudioContext | null; muted: boolean
}) {
  // Shared countdown engine (audio ding + vibrate on reaching zero). This inline
  // timer has no ring or ±adjust, so it uses the hook directly rather than the
  // <CountdownTimer> overlay.
  const timer = useCountdown({ seconds, audioCtx, muted, onComplete: () => onComplete() })

  return (
    <div className="row gap-8" style={{ alignItems: 'center' }}>
      {timer.running ? (
        <span style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(timer.remaining)}</span>
      ) : (
        <button className="btn btn-primary btn-sm" onClick={timer.start} aria-label={`Start ${label} timer`}>
          ▶ {label} {fmt(seconds)}
        </button>
      )}
    </div>
  )
}

// ── One stretch card ─────────────────────────────────────────────────────────

function StretchCard({ stretch, dateStr, audioCtx, muted, focus }: {
  stretch: StretchDef; dateStr: string; audioCtx: AudioContext | null; muted: boolean; focus?: boolean
}) {
  const { state, dispatch } = useStore()
  // Suggested level from this stretch's own history: up after two felt-easy
  // sessions in a row, one level down after a 28+ day break (fast return).
  const levelInfo = explainStretchLevel(state, stretch.id, stretch.startLevel)
  const suggested = levelInfo.level
  const [override, setOverride] = useState<StretchLevelId | null>(null)
  const [showWhy, setShowWhy] = useState(false)
  const level: StretchLevelId = override ?? suggested
  const lvl = getStretchLevel(stretch, level)

  const needed = (lvl.perSide ?? stretch.perSide) ? 2 : 1
  const [sidesDone, setSidesDone] = useState(0)
  const [feltEasy, setFeltEasy] = useState(false)

  const priorEntry = (() => {
    for (const d of Object.keys(state.stretchSessions)) {
      const e = state.stretchSessions[d].entries[stretch.id]
      if (e && e.level === level) return true
    }
    return false
  })()
  const [showVideo, setShowVideo] = useState(!priorEntry)

  const logged = Boolean(state.stretchSessions[dateStr]?.entries[stretch.id])
  const secs = timingSecs(lvl)
  const sideLabel = needed === 2 ? (sidesDone === 0 ? 'Side 1' : 'Side 2') : 'Hold'

  const onSideDone = () => {
    const next = sidesDone + 1
    setSidesDone(next)
    if (next >= needed) {
      const holds: SetEntry[] = Array.from({ length: needed }, () => ({ seconds: secs }))
      const entry: StretchEntry = { holds, level, feltEasy }
      dispatch({ type: 'LOG_STRETCH', date: dateStr, sessionId: SESSION_ID, stretchId: stretch.id, entry })
    }
  }

  const changeLevel = (delta: number) => {
    const n = Math.min(3, Math.max(1, level + delta)) as StretchLevelId
    setOverride(n)
    setSidesDone(0)
  }

  return (
    <div className={`card mb-8${logged ? ' exercise-done' : ''}`} style={focus ? { padding: 16 } : undefined}>
      <div className="row gap-8" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="exercise-name" style={{ fontSize: focus ? 18 : 15 }}>{stretch.name}</span>
        {logged && <span className="badge badge-green">logged</span>}
      </div>
      <div className="row gap-8" style={{ alignItems: 'center', margin: '4px 0 8px' }}>
        <span className="muted" style={{ fontSize: 12 }}>{stretch.kind === 'flow' ? 'Flow' : 'Hold'} · {lvl.name}</span>
        <div className="row gap-4" style={{ marginLeft: 'auto', alignItems: 'center' }}>
          <button className="btn btn-secondary btn-sm" onClick={() => changeLevel(-1)} disabled={level <= 1} aria-label="Easier level">↓</button>
          <span style={{ fontSize: 12 }}>Level {level}/3{level !== suggested ? '*' : ''}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => changeLevel(1)} disabled={level >= 3} aria-label="Harder level">↑</button>
          <button
            className="btn btn-secondary btn-sm explain-btn"
            onClick={() => setShowWhy(w => !w)}
            aria-expanded={showWhy}
            aria-controls={`stretch-why-${stretch.id}`}
            aria-label={`Explain why ${stretch.name}`}
            title="Explain why"
          >?</button>
        </div>
      </div>

      {showWhy && (
        <div id={`stretch-why-${stretch.id}`} className="explain-panel mb-8" role="note">
          <p><strong>Why this stretch</strong><br />{stretch.purpose}</p>
          <p><strong>Why this level</strong><br />{describeStretchLevel(levelInfo)}{level !== suggested ? ` (You have overridden the suggestion of level ${suggested} for today.)` : ''}</p>
          <p><strong>When to move up</strong><br />{lvl.progressNote}</p>
        </div>
      )}

      {showVideo ? (
        <div className="mb-8">
          <YouTubeEmbed videoId={lvl.videoId} vertical={lvl.vertical} title={`${stretch.name} — ${lvl.name}`} />
          <button className="btn btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => setShowVideo(false)}>Hide video</button>
        </div>
      ) : (
        <button className="btn btn-secondary btn-sm mb-8" onClick={() => setShowVideo(true)}>▶ Watch video</button>
      )}

      <ul className="muted" style={{ fontSize: 13, margin: '0 0 10px', paddingLeft: 18 }}>
        {lvl.cues.map((c, i) => <li key={i}>{c}</li>)}
      </ul>

      <div className="row gap-8" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        {sidesDone < needed ? (
          <StretchTimer seconds={secs} label={sideLabel} onComplete={onSideDone} audioCtx={audioCtx} muted={muted} />
        ) : (
          <span className="badge badge-green">done ✓</span>
        )}
        <label className="row gap-4" style={{ alignItems: 'center', fontSize: 13, marginLeft: 'auto' }}>
          <input type="checkbox" checked={feltEasy} onChange={e => setFeltEasy(e.target.checked)} />
          Felt easy
        </label>
      </div>
      {stretch.safetyCues.length > 0 && (
        <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>
          ⚠ {stretch.safetyCues.map(c => c === 'knee' ? 'mind the knee' : 'keep the back safe').join(' · ')}
        </div>
      )}
    </div>
  )
}

// ── Focus mode ───────────────────────────────────────────────────────────────

export function StretchFocus({ stretches, startIndex, dateStr, audioCtx, muted, onClose }: {
  stretches: StretchDef[]; startIndex: number; dateStr: string
  audioCtx: AudioContext | null; muted: boolean; onClose: (finished: boolean) => void
}) {
  const [idx, setIdx] = useState(startIndex)
  useWakeLock(true) // keep the screen on mid-session (iOS locks kill the timers)
  const cur = stretches[idx]
  const isLast = idx >= stretches.length - 1
  const prevKind = idx > 0 ? stretches[idx - 1].kind : null
  const dividerHere = prevKind === 'flow' && cur.kind === 'hold'

  return (
    <div className="focus-overlay ui-v2 v2-focus" role="dialog" aria-label="Stretch focus mode" aria-modal="true">
      <div className="v2-header">
        <button className="v2-header-btn" onClick={() => onClose(false)} aria-label="Exit focus mode">Overview</button>
        <span className="v2-counter">{cur.kind === 'flow' ? 'Flow' : 'Static holds'} · {idx + 1}/{stretches.length}</span>
        <div className="v2-progress" aria-hidden="true">
          <div className="v2-progress-fill" style={{ width: `${((idx + 1) / stretches.length) * 100}%` }} />
        </div>
        <BugButton />
      </div>
      <div className="v2-body">
        {dividerHere && (
          <div className="card mb-8" role="note" style={{ borderColor: 'var(--accent)' }}>
            <strong>Now the static holds</strong>
            <div className="muted" style={{ fontSize: 12 }}>You're warm — ease into the longer holds.</div>
          </div>
        )}
        <StretchCard key={`${dateStr}-${cur.id}`} stretch={cur} dateStr={dateStr} audioCtx={audioCtx} muted={muted} focus />
      </div>
      <div className="v2-nav">
        <button className="v2-nav-btn" style={{ flex: 1 }} disabled={idx === 0} onClick={() => setIdx(i => i - 1)}>Prev</button>
        {!isLast ? (
          <button className="v2-nav-btn v2-nav-ready" style={{ flex: 2 }} onClick={() => setIdx(i => i + 1)}>Next →</button>
        ) : (
          <button className="v2-nav-btn v2-nav-ready" style={{ flex: 2 }} onClick={() => onClose(true)}>Finish ✓</button>
        )}
      </div>
    </div>
  )
}

// ── View ─────────────────────────────────────────────────────────────────────

export default function StretchView() {
  const { state, dispatch } = useStore()
  useEinkMode()
  const today = new Date()
  const todayStr = dateKey(today)
  const [dateStr, setDateStr] = useState(todayStr)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  // 'daily' = the full session (marks stretching done on finish); 'warmup' =
  // the flows-only pre-gym session (never marks the day done).
  const [focusSession, setFocusSession] = useState<'daily' | 'warmup'>('daily')
  const audioCtxRef = useRef<AudioContext | null>(null)
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === '1')

  useEffect(() => { preloadTimerSounds() }, [])

  // Arriving from the WorkoutView warm-up button: launch the flows-only session.
  useEffect(() => {
    if (sessionStorage.getItem(START_WARMUP_FLAG) === '1') {
      sessionStorage.removeItem(START_WARMUP_FLAG)
      setFocusSession('warmup')
      setFocusIndex(0)
    }
  }, [])

  const initAudio = () => {
    if (!audioCtxRef.current) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (Ctor && !isSoundOff()) audioCtxRef.current = new Ctor()
    }
    unlockAudio(audioCtxRef.current) // iOS: resume + in-gesture element unlock
    return audioCtxRef.current
  }

  const stretches = getSessionStretches(SESSION_ID)
  const flows = stretches.filter(s => s.kind === 'flow')
  const holds = stretches.filter(s => s.kind === 'hold')
  const session = state.stretchSessions[dateStr]

  const toggleMute = () => setMuted(m => { const n = !m; localStorage.setItem(MUTE_KEY, n ? '1' : '0'); return n })

  return (
    <div className="view-narrow">
      {focusIndex !== null && (
        <StretchFocus
          stretches={focusSession === 'warmup' ? getSessionStretches('warmup') : stretches}
          startIndex={focusIndex}
          dateStr={dateStr}
          audioCtx={initAudio()}
          muted={muted}
          onClose={(finished) => {
            // The pre-gym warm-up never marks the stretch day done.
            if (finished && focusSession === 'daily') dispatch({ type: 'MARK_STRETCH_DONE', date: dateStr, sessionId: SESSION_ID })
            setFocusIndex(null)
            setFocusSession('daily')
          }}
        />
      )}

      <div className="row gap-8 mb-8" style={{ flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0 }}>Stretch</h2>
        {session?.done && <span className="badge badge-green">Done</span>}
        <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
          {muted ? '🔇' : '🔔'}
        </button>
      </div>

      <div className="card mb-12">
        <input type="date" className="input mb-8" value={dateStr} max={todayStr} onChange={e => setDateStr(e.target.value)} aria-label="Stretch date" />
        <div className="muted" style={{ fontSize: 13 }}>
          Stretch any day you like — flow first, then the static holds.
        </div>
      </div>

      <button className="btn btn-primary btn-start-focus mb-12" onClick={() => { initAudio(); setFocusIndex(0) }} aria-label="Start stretch focus">
        ▶ Start session (flow → holds)
      </button>

      <h3 style={{ margin: '4px 0 8px' }}>Flow</h3>
      {flows.map(s => <StretchCard key={s.id} stretch={s} dateStr={dateStr} audioCtx={audioCtxRef.current} muted={muted} />)}

      <h3 style={{ margin: '12px 0 8px' }}>Static holds</h3>
      {holds.map(s => <StretchCard key={s.id} stretch={s} dateStr={dateStr} audioCtx={audioCtxRef.current} muted={muted} />)}

      <div style={{ marginTop: 16 }}>
        {session?.done ? (
          <button className="btn btn-secondary w-full" onClick={() => dispatch({ type: 'UNMARK_STRETCH_DONE', date: dateStr })}>Undo completion</button>
        ) : (
          <button className="btn btn-primary w-full" onClick={() => dispatch({ type: 'MARK_STRETCH_DONE', date: dateStr, sessionId: SESSION_ID })}>Mark stretching done</button>
        )}
      </div>
    </div>
  )
}
