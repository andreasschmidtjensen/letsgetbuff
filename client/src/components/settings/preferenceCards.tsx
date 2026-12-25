import { useState, useEffect } from 'react'
import { useTestMode } from '../../store/testMode'
import { useUiVersion } from '../../store/uiVersion'
import { setPhoneLayout, usePhoneLayoutSetting } from '../../lib/mobileUi'
import { TIMER_SOUNDS, getTimerSound, setTimerSound, playTimerEnd, preloadTimerSounds, isSoundOff, setSoundOff, type TimerSound } from '../../lib/sounds'
import { unlockAudio } from '../../lib/audioUnlock'

const REST_SECS_KEY = 'letsgetbuff-rest-secs'
const REST_SECS_DEFAULT = 90
const REST_SECS_OPTIONS = [
  { value: 60,  label: '1 min' },
  { value: 90,  label: '90 sec' },
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
]

// ── Rest timer preference card ────────────────────────────────────────────────

export function RestTimerCard() {
  const [secs, setSecs] = useState(() => {
    const saved = localStorage.getItem(REST_SECS_KEY)
    return saved ? Number(saved) : REST_SECS_DEFAULT
  })

  const change = (val: number) => {
    setSecs(val)
    localStorage.setItem(REST_SECS_KEY, String(val))
  }

  return (
    <div className="card mb-12">
      <div className="card-title">Rest timer default</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        Duration shown after each completed set (except the last). You can still adjust ±15s on the fly during a workout.
        Until you pick a value the default is 90 sec, rising to 2½ min from week 17 (heavier 4×6 sets).
      </p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Rest timer duration">
        {REST_SECS_OPTIONS.map(opt => (
          <button
            key={opt.value}
            className={`btn btn-sm ${secs === opt.value ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => change(opt.value)}
            aria-pressed={secs === opt.value}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Timer sound preference ──────────────────────────────────────────────────────

export function TimerSoundCard() {
  const [sound, setSound] = useState<TimerSound>(() => getTimerSound())
  const [off, setOff] = useState(() => isSoundOff())

  // Warm the recordings so previews play without a load hiccup.
  useEffect(() => { preloadTimerSounds() }, [])

  const preview = (s: TimerSound) => {
    // No Web Audio (some WebKit builds)? A null ctx rides the element route.
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    const ctx = Ctor && s !== 'shout' ? new Ctor() : null
    unlockAudio(ctx) // iOS: also unlocks the <audio> elements the alarms use
    playTimerEnd(ctx, s)
    if (ctx) setTimeout(() => ctx.close().catch(() => {}), 2500)
  }

  const toggleOff = () => {
    const next = !off
    setSoundOff(next)
    setOff(next)
  }

  const choose = (s: TimerSound) => {
    setSound(s)
    setTimerSound(s)
    if (off) return
    preview(s)  // play it so the choice is audible immediately
  }

  return (
    <div className="card mb-12">
      <div className="card-title">Timer sound</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        Played when a rest or exercise timer runs out. Tap one to hear it.
      </p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        <input type="checkbox" checked={off} onChange={toggleOff} aria-label="Turn all sound off" />
        <span>Sound off — no sounds, and the app leaves your music alone</span>
      </label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', opacity: off ? 0.5 : 1 }} role="group" aria-label="Timer sound">
        {TIMER_SOUNDS.map(opt => (
          <button
            key={opt.value}
            className={`btn btn-sm ${sound === opt.value ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => choose(opt.value)}
            aria-pressed={sound === opt.value}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Phone layout (opt-in, frontend-only) ───────────────────────────────────────

export function PhoneLayoutCard() {
  const on = usePhoneLayoutSetting()
  return (
    <div className="card mb-12">
      <div className="card-title">New phone layout</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        Pick and start a session from one screen, and sort exercises while you train. Switch back
        at any time, even mid-workout: both layouts use the same logs. Only on this device, and not
        in e-ink mode or on wide screens.
      </p>
      <button
        className={`btn btn-sm ${on ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => setPhoneLayout(!on)}
        aria-pressed={on}
      >
        {on ? 'New phone layout: On' : 'New phone layout: Off'}
      </button>
    </div>
  )
}

// ── New workout screens (v2 UI flag, frontend-only) ────────────────────────────

export function UiVersionCard() {
  const { v2, setV2 } = useUiVersion()
  return (
    <div className="card mb-12" style={v2 ? { borderColor: 'var(--accent)' } : undefined}>
      <div className="card-title">⚡ New workout screens (beta)</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        The redesigned workout and focus screens, with a two-lane rest dock so both of you can
        rest at once. Your logs are the same either way — switching is instant and safe
        mid-workout. Only on this device.
      </p>
      <button
        className={`btn btn-sm ${v2 ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => setV2(!v2)}
        aria-pressed={v2}
      >
        {v2 ? 'New screens: On' : 'New screens: Off'}
      </button>
    </div>
  )
}

// ── Test mode toggle (all users, frontend-only) ────────────────────────────────

export function TestModeCard() {
  const { testMode, setTestMode } = useTestMode()
  return (
    <div className="card mb-12" style={testMode ? { borderColor: 'var(--accent)' } : undefined}>
      <div className="card-title">🧪 Test mode</div>
      <p className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        Try workouts, sets and timers freely — nothing is saved to your log or the server.
        Turn it off to return to your real data. This setting is only on this device.
      </p>
      <button
        className={`btn btn-sm ${testMode ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => setTestMode(!testMode)}
        aria-pressed={testMode}
      >
        {testMode ? 'Test mode: On' : 'Test mode: Off'}
      </button>
    </div>
  )
}

// The stretch schedule toggle was removed with the fixed Mon/Wed/Fri stretch
// days (schema v4): stretching is now a user-added activity like runs and
// rides. AppState.stretchSchedule stays in the shape so old backups round-trip.
