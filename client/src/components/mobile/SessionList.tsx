import { useEffect, useRef, useState } from 'react'
import { DndContext, DragEndEvent, SensorDescriptor, SensorOptions } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useStore } from '../../store/store'
import { useWakeLock } from '../../lib/audioUnlock'
import { exerciseRepBand, repTargetFor, workoutLabel } from '@letsgetbuff/shared'
import type { ExerciseDef, GymWorkout, Session } from '@letsgetbuff/shared'
import TestModeBanner from '../TestModeBanner'
import { ExerciseTimer, SessionTimer } from '../workout/timers'
import { formatDuration, type WarmupStep } from '../workout/helpers'
import { exerciseDoneInV2, setComplete } from '../workout/v2/helpers'
import { useRestLanes, TOGETHER_KEY } from '../workout/v2/useRestLanes'
import { getRestSecs } from '../workout/v2/restMode'
import SortableItem from './SortableItem'
import { underFinger } from './dropTarget'
import SessionExercise from './SessionExercise'
import RestBar from './RestBar'
import BugButton from './BugButton'
import { CheckIcon, PlayIcon } from './icons'

const WARMUP = 'warmup'

export function targetText(ex: ExerciseDef, band: 1 | 2 | 3): string {
  const t = repTargetFor(ex, band)
  return `${t.sets} × ${t.seconds !== undefined ? `${t.seconds} s` : t.reps}${ex.perSide ? ' / side' : ''}`
}

interface SessionListProps {
  workoutType: GymWorkout
  exercises: ExerciseDef[]
  order: string[]
  sensors: SensorDescriptor<SensorOptions>[]
  onDragEnd: (e: DragEndEvent) => void
  warmup: WarmupStep[]
  dateStr: string
  programWeek: number
  startedAt: number | null
  restDefaultSecs: number
  sessionId: number | null
  username: string
  partnerName: string | null
  partnerState: { sessions: Record<string, Session> } | null
  partnerPresence: Map<string, string>
  refreshPartner: () => void
  sendPresence: (exerciseId: string) => void
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  muted: boolean
  readOnly?: boolean
  onClose: () => void
  onFinish: () => void
}

/**
 * The running session: every exercise in one list, the current one open. Rows
 * can be dragged at any time — the order is the same live order your partner
 * sees, and the open exercise stays open wherever it moves.
 */
export default function SessionList(props: SessionListProps) {
  useWakeLock(true) // keep the screen on mid-workout (iOS locks kill the timers)
  const {
    workoutType, exercises, order, sensors, onDragEnd, warmup, dateStr, programWeek, startedAt, restDefaultSecs,
    sessionId, username, partnerName, partnerState, partnerPresence, refreshPartner, sendPresence,
    audioCtx, onAudioCtxInit, muted, readOnly, onClose, onFinish,
  } = props
  const { state } = useStore()
  const lanes = useRestLanes({ muted, audioCtx, resolveAudioCtx: onAudioCtxInit })
  const listRef = useRef<HTMLUListElement>(null)

  const isDone = (ex: ExerciseDef) =>
    exerciseDoneInV2(state.sessions, dateStr, ex) &&
    (!partnerName || !partnerState || exerciseDoneInV2(partnerState.sessions, dateStr, ex))
  const setsLogged = (ex: ExerciseDef) =>
    (state.sessions[dateStr]?.entries[ex.id]?.sets ?? []).filter(s => setComplete(s, ex)).length
  // In list order: the next one down, else the first one skipped earlier.
  const nextAfter = (id: string): ExerciseDef | undefined => {
    const at = exercises.findIndex(e => e.id === id)
    return [...exercises.slice(at + 1), ...exercises.slice(0, Math.max(at, 0))].find(e => !isDone(e))
  }

  const [current, setCurrent] = useState<string | null>(() => {
    const started = exercises.some(e => setsLogged(e) > 0)
    if (!started && warmup.length > 0) return WARMUP
    return exercises.find(e => !isDone(e))?.id ?? null
  })
  const [warmDone, setWarmDone] = useState<boolean[]>(() => warmup.map(() => false))
  const [warmTiming, setWarmTiming] = useState<number | null>(null)

  const openExercise = (id: string) => {
    setCurrent(c => (c === id ? null : id))
    sendPresence(id)
  }
  useEffect(() => {
    if (!current || current === WARMUP) return
    listRef.current?.querySelector(`[data-exercise="${current}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  const startRest = (ids: string[], together: boolean, exerciseId: string) => {
    const secs = getRestSecs(exerciseId) ?? restDefaultSecs
    if (together) lanes.start(TOGETHER_KEY, ids, secs)
    else ids.forEach(id => lanes.start(id, [id], secs))
  }

  const finish = () => { lanes.clearAll(); onFinish() }
  const next = current ? nextAfter(current) : undefined
  const currentDone = exercises.some(e => e.id === current && isDone(e))
  const allDone = exercises.length > 0 && exercises.every(isDone)

  return (
    <div className={`m-screen m-session m-tint-${workoutType.toLowerCase()}`} role="dialog" aria-modal="true" aria-label={`Workout ${workoutLabel(workoutType)}`}>
      <TestModeBanner />
      {warmTiming !== null && (
        <ExerciseTimer
          targetSecs={warmup[warmTiming].seconds}
          onComplete={() => { setWarmDone(d => d.map((v, i) => v || i === warmTiming)); setWarmTiming(null) }}
          onCancel={() => setWarmTiming(null)}
          audioCtx={audioCtx}
          onAudioCtxInit={onAudioCtxInit}
          muted={muted}
        />
      )}
      <header className="m-bar">
        <button className="m-bar-btn" onClick={onClose}>Close</button>
        <strong>Workout {workoutLabel(workoutType)}</strong>
        <span className="m-bar-tools"><BugButton />{startedAt != null && <SessionTimer startedAt={startedAt} />}</span>
      </header>

      <div className="m-scroll">
        {warmup.length > 0 && (
          <section className={current === WARMUP ? 'm-card' : 'm-row'}>
            <button className="m-row-main" aria-expanded={current === WARMUP} onClick={() => setCurrent(c => (c === WARMUP ? null : WARMUP))}>
              <span className="m-row-name">Warm-up</span>
              <span className="m-row-meta">{warmDone.every(Boolean) ? 'Done' : formatDuration(warmup.reduce((n, s) => n + s.seconds, 0))}</span>
            </button>
            {current === WARMUP && (
              <div className="m-card-body">
                {warmup.map((s, i) => (
                  <div key={i} className="m-set m-set-current">
                    <span className="m-warm-label">{s.label}</span>
                    <button
                      className={`m-check${warmDone[i] ? ' m-check-done' : ''}`}
                      onClick={() => { onAudioCtxInit(); setWarmTiming(i) }}
                      aria-label={`Start ${formatDuration(s.seconds)} timer: ${s.label}`}
                    >
                      {warmDone[i] ? <CheckIcon /> : <PlayIcon />}
                    </button>
                  </div>
                ))}
                {next && <button className="m-next" onClick={() => openExercise(next.id)}>Go to {next.name}</button>}
              </div>
            )}
          </section>
        )}

        <DndContext sensors={sensors} collisionDetection={underFinger} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ul className="m-list" ref={listRef}>
              {exercises.map(ex => {
                const open = ex.id === current
                const logged = setsLogged(ex)
                const done = isDone(ex)
                const total = repTargetFor(ex, exerciseRepBand(state.sessions, ex.id, dateStr).band).sets
                const here = [...partnerPresence].find(([, id]) => id === ex.id)?.[0]
                return (
                  <SortableItem key={ex.id} id={ex.id} name={ex.name} disabled={readOnly} className={`${open ? 'm-card' : 'm-row'}${done ? ' m-row-done' : ''}`}>
                    <button className="m-row-main" aria-expanded={open} onClick={() => openExercise(ex.id)}>
                      <span className="m-row-name">{ex.name}</span>
                      {here && <span className="m-here">{here}</span>}
                      <span className="m-row-meta">
                        {done ? 'Done' : logged > 0 ? `${logged} of ${total}` : targetText(ex, exerciseRepBand(state.sessions, ex.id, dateStr).band)}
                      </span>
                    </button>
                    {open && (
                      <>
                        <SessionExercise
                          exercise={ex}
                          dateStr={dateStr}
                          programWeek={programWeek}
                          workoutType={workoutType}
                          sessionId={sessionId}
                          username={username}
                          partnerName={partnerName}
                          partnerState={partnerState}
                          refreshPartner={refreshPartner}
                          onRest={startRest}
                          audioCtx={audioCtx}
                          onAudioCtxInit={onAudioCtxInit}
                          muted={muted}
                          readOnly={readOnly}
                        />
                        {currentDone && next && <button className="m-next" onClick={() => openExercise(next.id)}>Next: {next.name}</button>}
                      </>
                    )}
                  </SortableItem>
                )
              })}
            </ul>
          </SortableContext>
        </DndContext>

        <button className={`m-finish${allDone ? ' m-finish-ready' : ''}`} onClick={finish}>{readOnly ? 'Close' : 'Finish workout'}</button>
      </div>

      <RestBar
        lanes={lanes.lanes}
        username={username}
        shared={Boolean(partnerName)}
        onAdjust={lanes.adjust}
        onTogglePause={lanes.togglePause}
        onSkip={lanes.clear}
      />
    </div>
  )
}
