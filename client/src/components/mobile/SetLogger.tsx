import { useRef, useState } from 'react'
import type { ExerciseDef, SetEntry } from '@letsgetbuff/shared'
import { ExerciseTimer } from '../workout/timers'
import { formatLoggedSet, setComplete, setRepsDefault, setWeightDefault, sideLogged } from '../workout/v2/helpers'
import { CheckIcon, PlayIcon } from './icons'

/** One person whose sets are logged from the card. */
export interface Lifter {
  id: string
  label: string
  sets: SetEntry[]
  suggestion: number | null
  onSave: (sets: SetEntry[]) => void
}

type Field = 'kg' | 'left' | 'right'
type Draft = Partial<Record<Field, string>>

interface SetLoggerProps {
  exercise: ExerciseDef
  targetSets: number
  targetReps?: number
  targetSeconds?: number
  /** You, plus your partner in a shared session. */
  lifters: Lifter[]
  /** Resting together: one button logs the set for everyone. */
  together: boolean
  onSetComplete: (lifterIds: string[]) => void
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  muted: boolean
  readOnly?: boolean
}

/** Drop the empty sets an undo leaves at the end. */
function trim(sets: SetEntry[]): SetEntry[] {
  const out = [...sets]
  while (out.length > 0 && !sideLogged(out[out.length - 1]) && !sideLogged(out[out.length - 1]?.right)) out.pop()
  return out
}

export default function SetLogger(props: SetLoggerProps) {
  const { exercise: ex, targetSets, targetReps, targetSeconds, lifters, together, onSetComplete, audioCtx, onAudioCtxInit, muted, readOnly } = props
  const timed = targetSeconds !== undefined
  const shared = lifters.length > 1
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [reopened, setReopened] = useState<number | null>(null)
  const [timing, setTiming] = useState<{ index: number; side: 'left' | 'right'; ids: string[] } | null>(null)

  // Leaving a field saves it, and the tap that left it may land on the check:
  // that tap means "save", not "undo what was just saved".
  const committed = useRef({ key: '', at: 0 })

  const total = Math.max(targetSets, ...lifters.map(l => l.sets.length))
  const isDone = (l: Lifter, i: number) => setComplete(l.sets[i], ex)
  const firstOpen = (l: Lifter) => {
    for (let i = 0; i < total; i++) if (!isDone(l, i)) return i
    return total
  }
  // Taking turns, one of you can be a set ahead: keep both current sets open.
  const open = lifters.map(firstOpen)
  const from = Math.min(...open)
  const to = Math.max(...open)

  const key = (l: Lifter, i: number) => `${l.id}:${i}`
  const value = (l: Lifter, i: number, field: Field): string => {
    const draft = drafts[key(l, i)]?.[field]
    if (draft !== undefined) return draft
    if (field === 'kg') return String(setWeightDefault(l.sets, i, l.suggestion) ?? '')
    const half = field === 'left' ? l.sets[i] : l.sets[i]?.right
    if (timed) return String(half?.seconds ?? targetSeconds)
    if (half?.reps !== undefined) return String(half.reps)
    const halves = field === 'left' ? l.sets : l.sets.map(s => s?.right ?? {})
    return String(setRepsDefault(halves, i, targetReps) ?? '')
  }
  const num = (raw: string): number | undefined => {
    const n = Number(raw)
    return raw !== '' && Number.isFinite(n) && n >= 0 ? n : undefined
  }
  const valid = (l: Lifter, i: number) =>
    (num(value(l, i, 'left')) ?? 0) > 0 && (!ex.perSide || (num(value(l, i, 'right')) ?? 0) > 0)

  const write = (l: Lifter, i: number, entry: SetEntry) => {
    const next = [...l.sets]
    while (next.length <= i) next.push({})
    next[i] = entry
    l.onSave(trim(next))
    setDrafts(d => { const rest = { ...d }; delete rest[key(l, i)]; return rest })
  }

  /** The set as the fields read now. */
  const fromFields = (l: Lifter, i: number): SetEntry => {
    const amount = (f: Field) => (timed ? { seconds: num(value(l, i, f)) } : { reps: num(value(l, i, f)) })
    const entry: SetEntry = { ...l.sets[i], ...amount('left') }
    if (ex.requiresKg) entry.kg = num(value(l, i, 'kg'))
    if (ex.perSide) entry.right = { ...l.sets[i]?.right, ...amount('right') }
    return entry
  }

  const press = (group: Lifter[], i: number) => {
    if (readOnly) return
    const todo = group.filter(l => !isDone(l, i))
    if (todo.length === 0) { // pressed a finished set: undo it
      if (group.some(l => key(l, i) === committed.current.key) && Date.now() - committed.current.at < 500) return
      group.forEach(l => write(l, i, {}))
      return
    }
    if (timed) {
      onAudioCtxInit()
      const side = ex.perSide && todo.every(l => sideLogged(l.sets[i])) ? 'right' : 'left'
      setTiming({ index: i, side, ids: todo.map(l => l.id) })
      return
    }
    if (!todo.every(l => valid(l, i))) return
    todo.forEach(l => write(l, i, fromFields(l, i)))
    setReopened(null)
    onSetComplete(todo.map(l => l.id))
  }

  const logTimed = (achieved: number) => {
    if (!timing) return
    const { index: i, side, ids } = timing
    setTiming(null)
    const group = lifters.filter(l => ids.includes(l.id))
    group.forEach(l => {
      const base = l.sets[i] ?? {}
      const entry: SetEntry = side === 'left' ? { ...base, seconds: achieved } : { ...base, right: { ...base.right, seconds: achieved } }
      if (ex.requiresKg) entry.kg = num(value(l, i, 'kg'))
      write(l, i, entry)
    })
    if (!ex.perSide || side === 'right') onSetComplete(ids)
  }

  // Changing a logged set saves when you leave the field; typing the seconds of
  // a hold logs it without running the timer.
  const commit = (l: Lifter, i: number) => {
    if (readOnly || !drafts[key(l, i)]) return
    if (isDone(l, i) ? valid(l, i) : timed && valid(l, i) && drafts[key(l, i)]?.left !== undefined) {
      committed.current = { key: key(l, i), at: Date.now() }
      write(l, i, fromFields(l, i))
    }
  }

  const field = (l: Lifter, i: number, f: Field, unit: string, name: string) => (
    <label className="m-field">
      <input
        type="number"
        inputMode={f === 'kg' ? 'decimal' : 'numeric'}
        min={0}
        step={f === 'kg' ? 0.5 : 1}
        value={value(l, i, f)}
        disabled={readOnly}
        onFocus={e => e.target.select()}
        onChange={e => {
          const v = e.target.value
          setDrafts(d => ({ ...d, [key(l, i)]: { ...d[key(l, i)], [f]: v } }))
        }}
        onBlur={() => commit(l, i)}
        aria-label={`${name}, set ${i + 1}${shared ? `, ${l.label}` : ''}`}
      />
      <span>{unit}</span>
    </label>
  )

  const fields = (l: Lifter, i: number) => {
    const unit = timed ? 's' : 'reps'
    const name = timed ? 'Seconds' : 'Reps'
    return (
      <>
        {ex.requiresKg && field(l, i, 'kg', 'kg', 'Weight')}
        {ex.perSide ? (
          <>
            {field(l, i, 'left', timed ? 's left' : 'left', `${name} left`)}
            {field(l, i, 'right', timed ? 's right' : 'right', `${name} right`)}
          </>
        ) : field(l, i, 'left', unit, name)}
      </>
    )
  }

  const button = (group: Lifter[], i: number, enabled: boolean) => {
    const done = group.every(l => isDone(l, i))
    const who = !shared ? '' : group.length > 1 ? ' for both' : ` for ${group[0].label}`
    const side = ex.perSide && timed ? (group.every(l => sideLogged(l.sets[i])) ? ' right side' : ' left side') : ''
    const label = done ? `Undo set ${i + 1}${who}` : timed ? `Start timer for set ${i + 1}${side}${who}` : `Log set ${i + 1}${who}`
    return (
      <button className={`m-check${done ? ' m-check-done' : ''}`} disabled={readOnly || !enabled} onClick={() => press(group, i)} aria-label={label}>
        {done ? <CheckIcon /> : timed && enabled ? <PlayIcon /> : null}
      </button>
    )
  }

  const timer = timing && (
    <ExerciseTimer
      targetSecs={num(value(lifters.find(l => l.id === timing.ids[0])!, timing.index, timing.side)) || targetSeconds || 30}
      onComplete={logTimed}
      onCancel={() => setTiming(null)}
      audioCtx={audioCtx}
      onAudioCtxInit={onAudioCtxInit}
      muted={muted}
    />
  )

  const indexes = Array.from({ length: total }, (_, i) => i)

  if (!shared) {
    const me = lifters[0]
    return (
      <div className="m-sets">
        {timer}
        {indexes.map(i => (
          <div key={i} className={`m-set${i === from ? ' m-set-current' : isDone(me, i) ? '' : ' m-set-later'}`}>
            <span className="m-set-no">{i + 1}</span>
            {fields(me, i)}
            {button([me], i, i === from || isDone(me, i))}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="m-sets">
      {timer}
      {indexes.map(i => {
        if (!(reopened === i || (i >= from && i <= to))) {
          const done = lifters.every(l => isDone(l, i))
          return (
            <button key={i} className="m-set-line" disabled={!done} onClick={() => setReopened(i)} aria-label={done ? `Change set ${i + 1}` : `Set ${i + 1}, not started`}>
              <span className="m-set-no">{i + 1}</span>
              {done
                ? lifters.map(l => <span key={l.id} className="m-set-line-val">{formatLoggedSet(l.sets[i], ex)}</span>)
                : <span className="m-set-line-val">Later</span>}
              {done && <CheckIcon />}
            </button>
          )
        }
        return (
          <div key={i} className="m-group">
            <div className="m-group-rows">
              {lifters.map((l, n) => (
                <div key={l.id} className={`m-set m-set-current${n > 0 ? ' m-set-partner' : ''}`}>
                  <span className="m-set-who">{l.label}<small>set {i + 1}</small></span>
                  {fields(l, i)}
                  {!together && button([l], i, i === firstOpen(l) || isDone(l, i))}
                </div>
              ))}
            </div>
            {together && button(lifters, i, true)}
          </div>
        )
      })}
    </div>
  )
}
