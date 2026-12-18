import { useState } from 'react'
import type { ExerciseDef, SetEntry } from '@letsgetbuff/shared'
import { ExerciseTimer } from '../timers'
import { formatDuration } from '../helpers'
import { formatSide, sideLogged } from './helpers'

/**
 * A per-side set: one set with two halves, logged together in one click (reps
 * per side, or one timer applied to both sides). The set only counts when both
 * halves are logged.
 *
 * Every logged half keeps a `↻ Redo` button. That is the fix for the reported
 * bug: re-opening a completed timed rep used to drop you into a bare number
 * input with no way to re-run the countdown.
 */

type Side = 'left' | 'right'

interface SideSetStepperProps {
  exercise: ExerciseDef
  setIndex: number
  totalSets: number
  /** The logged set so far: the outer entry is the left half, `.right` the right. */
  value: SetEntry | undefined
  targetSeconds?: number
  targetReps?: number
  onLogSide: (side: Side, half: SetEntry) => void
  /** Logs both halves of the set in one write. */
  onLogBoth: (left: SetEntry, right: SetEntry) => void
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  muted: boolean
  readOnly?: boolean
  /**
   * Together mode: the second person's half of the same side. You switch sides
   * at the same time, so one confirm logs the side for both — each at their own
   * reps, and on one shared clock when the exercise is timed.
   */
  together?: {
    label: string
    value: SetEntry | undefined
    onLogSide: (side: Side, half: SetEntry) => void
    onLogBoth: (left: SetEntry, right: SetEntry) => void
  }
}

export default function SideSetStepper(props: SideSetStepperProps) {
  const { exercise, setIndex, value, targetSeconds, targetReps, onLogSide, onLogBoth, audioCtx, onAudioCtxInit, muted, readOnly, together } = props
  // 'both' = the whole set; a side = re-timing just that logged half.
  const [timing, setTiming] = useState<Side | 'both' | null>(null)
  // Undefined = untouched, so the field falls back to the logged / target reps.
  const [reps, setReps] = useState<Partial<Record<Side, string>>>({})
  const [reps2, setReps2] = useState<Partial<Record<Side, string>>>({})
  // Set while redoing one already-logged half.
  const [redo, setRedo] = useState<Side | null>(null)

  const leftDone = sideLogged(value)
  const rightDone = sideLogged(value?.right)
  const timed = targetSeconds !== undefined

  const half = (side: Side): SetEntry | undefined => (side === 'left' ? value : value?.right)
  const half2 = (side: Side): SetEntry | undefined =>
    side === 'left' ? together?.value : together?.value?.right

  const logTimed = (who: Side | 'both', achieved: number) => {
    setTiming(null)
    if (readOnly) return
    setRedo(null)
    // One clock — you hold the same side at the same time.
    if (who === 'both') {
      if (together) together.onLogBoth({ ...half2('left'), seconds: achieved }, { ...half2('right'), seconds: achieved })
      onLogBoth({ ...half('left'), seconds: achieved }, { ...half('right'), seconds: achieved })
    } else {
      if (together) together.onLogSide(who, { ...half2(who), seconds: achieved })
      onLogSide(who, { ...half(who), seconds: achieved })
    }
  }

  const fallback = targetReps !== undefined ? String(targetReps) : ''
  const repsValue = (side: Side): string =>
    reps[side] ?? (half(side)?.reps !== undefined ? String(half(side)!.reps) : fallback)
  const reps2Value = (side: Side): string =>
    reps2[side] ?? (half2(side)?.reps !== undefined ? String(half2(side)!.reps) : fallback)

  const valid = (raw: string) => {
    const n = Number(raw)
    return raw !== '' && Number.isFinite(n) && n > 0 ? n : null
  }

  const logReps = () => {
    if (readOnly) return
    const sides: Side[] = redo ? [redo] : ['left', 'right']
    const mine = sides.map(s => valid(repsValue(s)))
    if (mine.some(n => n === null)) return
    const theirs = together ? sides.map(s => valid(reps2Value(s))) : []
    if (theirs.some(n => n === null)) return
    setRedo(null)
    if (redo) {
      if (together) together.onLogSide(redo, { ...half2(redo), reps: theirs[0]! })
      onLogSide(redo, { ...half(redo), reps: mine[0]! })
    } else {
      if (together) together.onLogBoth({ ...half2('left'), reps: theirs[0]! }, { ...half2('right'), reps: theirs[1]! })
      onLogBoth({ ...half('left'), reps: mine[0]! }, { ...half('right'), reps: mine[1]! })
    }
    setReps({})
    setReps2({})
  }

  const both = !(leftDone && rightDone)
  const active: Side | 'both' | null = redo ?? (both ? 'both' : null)
  const shownSides: Side[] = active === 'both' ? ['left', 'right'] : active ? [active] : []

  const timerOverlay = timing && (
    <ExerciseTimer
      targetSecs={(timing === 'both' ? half('left') : half(timing))?.seconds ?? targetSeconds ?? 30}
      onComplete={achieved => logTimed(timing, achieved)}
      onCancel={() => setTiming(null)}
      audioCtx={audioCtx}
      onAudioCtxInit={onAudioCtxInit}
      muted={muted}
    />
  )

  // Both sides logged: show what was logged, each half re-runnable on its own.
  if (active === null) {
    return (
      <div className="v2-side-block">
        {timerOverlay}
        {(['left', 'right'] as Side[]).map(s => (
          <div key={s} className="v2-side-row">
            <span className="v2-side-row-label">{s.toUpperCase()}</span>
            <span className="v2-side-row-val">{formatSide(half(s), exercise)}</span>
            <button
              className="v2-redo"
              onClick={() => { setRedo(s); if (timed) setTiming(s) }}
              aria-label={`Redo the ${s} side of set ${setIndex + 1}`}
              disabled={readOnly}
            >
              ↻ Redo
            </button>
          </div>
        ))}
      </div>
    )
  }

  const repInputs = (who: 'me' | 'partner') => (
    <div className="v2-side-reps">
      {together && <span className={`v2-who${who === 'partner' ? ' v2-who-partner' : ''}`}>{who === 'me' ? 'YOU' : together.label.toUpperCase()}</span>}
      {shownSides.map(side => (
        <label key={side} className="v2-field-col">
          <span className="v2-field-cap">{side.toUpperCase()}</span>
          <input
            type="number"
            className="v2-field"
            inputMode="numeric"
            min={0}
            placeholder={fallback}
            value={who === 'me' ? repsValue(side) : reps2Value(side)}
            onChange={e => (who === 'me' ? setReps : setReps2)(r => ({ ...r, [side]: e.target.value }))}
            aria-label={`Reps for the ${side} side${who === 'partner' ? ` for ${together!.label}` : ''}`}
          />
        </label>
      ))}
    </div>
  )

  const target = active === 'both' ? 'both sides' : `${active} side`
  return (
    <div className="v2-side-block">
      {timerOverlay}
      {timed ? (
        <button
          className="v2-primary"
          onClick={() => setTiming(active)}
          disabled={readOnly}
          aria-label={`Start the timer for ${target} of set ${setIndex + 1}`}
        >
          ▶ Start {active === 'both' ? 'both sides' : active}{together ? ' for both' : ''} · {formatDuration((active === 'both' ? half('left') : half(active))?.seconds ?? targetSeconds ?? 0)}
        </button>
      ) : (
        <>
          {repInputs('me')}
          {together && repInputs('partner')}
          <button className="v2-primary" onClick={logReps} disabled={readOnly}>
            ✓ Log {active === 'both' ? `set ${setIndex + 1}` : active}{together ? ' for both' : ''}
          </button>
        </>
      )}
      {redo && <div className="v2-side-caption">redoing {redo}</div>}
    </div>
  )
}
