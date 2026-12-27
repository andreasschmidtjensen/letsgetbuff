import { useState } from 'react'
import { DndContext, DragEndEvent, SensorDescriptor, SensorOptions } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useStore } from '../../store/store'
import {
  computeProgramWeek, getHomeLevel, getSessionStretches, getWorkout, HOME_WORKOUT, homeWorkoutMinutes,
  keyToDate, loadSuffix, scheduleFor, suggestHomeLevel, todayDayName,
} from '@letsgetbuff/shared'
import type { ActivityEntry, ExerciseDef, GymWorkout } from '@letsgetbuff/shared'
import { StretchFocus } from '../../views/StretchView'
import HomeWorkout from '../HomeWorkout'
import { formatElapsed } from '../workout/v2/sessionClock'
import BugButton from './BugButton'
import SortableItem from './SortableItem'
import { underFinger } from './dropTarget'
import { lastAndNext } from './SessionExercise'
import { targetText } from './SessionList'

type Pick = GymWorkout | 'stretch' | 'home' | 'move'

const isGym = (p: Pick): p is GymWorkout => p === 'A' || p === 'B' || p === 'AB'

const PICKS: { id: Pick; label: string; name: string }[] = [
  { id: 'A', label: 'A', name: 'Workout A' },
  { id: 'B', label: 'B', name: 'Workout B' },
  { id: 'AB', label: 'A+B', name: 'Workout A+B' },
  { id: 'stretch', label: 'Stretch', name: 'Stretch' },
  { id: 'home', label: 'Home', name: 'Home circuit' },
  { id: 'move', label: 'Run', name: 'Run or ride' },
]

function activityText(a: ActivityEntry): string {
  const name = { run: 'Run', bike: 'Ride', home: 'Home circuit', stretch: 'Stretch' }[a.type]
  return a.minutes ? `${name}, ${a.minutes} min` : name
}

interface StartScreenProps {
  workoutType: GymWorkout
  onWorkoutType: (t: GymWorkout) => void
  dateStr: string
  todayStr: string
  onDateChange: (date: string) => void
  programWeek: number
  exercises: ExerciseDef[]
  order: string[]
  bandFor: (exerciseId: string) => 1 | 2 | 3
  sensors: SensorDescriptor<SensorOptions>[]
  onDragEnd: (e: DragEndEvent) => void
  /** The other account you can train with, if there is one. */
  partnerName: string | null
  withPartner: boolean
  onWithPartner: (on: boolean) => void
  running: boolean
  done: boolean
  durationSec?: number
  onUndoDone: () => void
  onStart: () => void
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  muted: boolean
  readOnly?: boolean
  onMenu?: () => void
}

/** The phone's opening screen: pick a session, see what's in it, start it. */
export default function StartScreen(props: StartScreenProps) {
  const {
    workoutType, onWorkoutType, dateStr, todayStr, onDateChange, programWeek, exercises, order, bandFor, sensors, onDragEnd,
    partnerName, withPartner, onWithPartner, running, done, durationSec, onUndoDone, onStart,
    audioCtx, onAudioCtxInit, muted, readOnly, onMenu,
  } = props
  const { state, dispatch } = useStore()
  const [other, setOther] = useState<Exclude<Pick, GymWorkout> | null>(null)
  const [playing, setPlaying] = useState<'stretch' | 'home' | null>(null)
  const [moveType, setMoveType] = useState<'run' | 'bike'>('run')
  const [minutes, setMinutes] = useState('30')
  const pick: Pick = other ?? workoutType

  const levels = Object.fromEntries(HOME_WORKOUT.exercises.map(e => [e.id, suggestHomeLevel(state, e.id, dateStr)]))
  const stretches = getSessionStretches('daily')
  const activities = state.activities[dateStr] ?? []
  const stretchDone = Boolean(state.stretchSessions[dateStr]?.done)

  // "Today", or the next day the plan puts this workout on.
  const when = (): string => {
    if (!state.startDate || workoutType === 'AB') return ''
    for (let i = 0; i < 8; i++) {
      const d = keyToDate(todayStr)
      d.setDate(d.getDate() + i)
      const week = computeProgramWeek(state.startDate, state.skippedWeeks, state.sessions, d)
      if (scheduleFor(week)[todayDayName(d)] === (workoutType === 'A' ? 'gym-a' : 'gym-b')) {
        return i === 0 ? 'planned today' : `planned ${d.toLocaleDateString('en-GB', { weekday: 'long' })}`
      }
    }
    return ''
  }

  const choose = (p: Pick) => {
    if (isGym(p)) { setOther(null); onWorkoutType(p) } else setOther(p)
  }

  const date = keyToDate(dateStr)
  const dateLabel = `${date.toLocaleDateString('en-GB', { weekday: 'long' })} ${dateStr.slice(8)}.${dateStr.slice(5, 7)}`
  const mins = Number(minutes)

  return (
    <div className="m-start">
      {playing === 'stretch' && (
        <div className="m-tint-stretch">
          <StretchFocus
            stretches={stretches}
            startIndex={0}
            dateStr={dateStr}
            audioCtx={audioCtx}
            muted={muted}
            onClose={finished => {
              if (finished) dispatch({ type: 'MARK_STRETCH_DONE', date: dateStr, sessionId: 'daily' })
              setPlaying(null)
            }}
          />
        </div>
      )}
      {playing === 'home' && (
        <div className="m-tint-home">
          <HomeWorkout audioCtx={audioCtx} muted={muted} levels={levels} onClose={() => setPlaying(null)} />
        </div>
      )}

      <header className="m-bar">
        <label className="m-date">
          {dateLabel}
          <input
            type="date"
            value={dateStr}
            max={todayStr}
            aria-label="Session date"
            onClick={e => { try { e.currentTarget.showPicker() } catch { /* the tap opens it anyway */ } }}
            onChange={e => { if (e.target.value) onDateChange(e.target.value) }}
          />
        </label>
        <span className="m-bar-tools"><BugButton /><button className="m-bar-btn" onClick={onMenu}>Menu</button></span>
      </header>

      <nav className="m-picks" aria-label="Choose a session">
        {PICKS.map(p => (
          <button key={p.id} className={`m-pick m-tint-${p.id.toLowerCase()}`} aria-pressed={pick === p.id} aria-label={p.name} onClick={() => choose(p.id)}>
            {p.label}
          </button>
        ))}
      </nav>

      <section className={`m-panel m-tint-${pick.toLowerCase()}`}>
        <h1>{PICKS.find(p => p.id === pick)!.name}</h1>

        {isGym(pick) && (
          <>
            <p className="m-sub">{[getWorkout(workoutType)?.name, `week ${programWeek}`, when()].filter(Boolean).join(', ')}</p>
            <div className="m-panel-scroll">
              <DndContext sensors={sensors} collisionDetection={underFinger} onDragEnd={onDragEnd}>
                <SortableContext items={order} strategy={verticalListSortingStrategy}>
                  <ul className="m-list">
                    {exercises.map(ex => {
                      const kg = ex.requiresKg ? lastAndNext(state.sessions, ex, dateStr).suggestion : null
                      return (
                        <SortableItem key={ex.id} id={ex.id} name={ex.name} disabled={readOnly} className="m-row">
                          <span className="m-row-name">{ex.name}</span>
                          <span className="m-row-meta">
                            {targetText(ex, bandFor(ex.id))}
                            {kg !== null && <strong>{kg} kg{loadSuffix(ex)}</strong>}
                          </span>
                        </SortableItem>
                      )
                    })}
                  </ul>
                </SortableContext>
              </DndContext>
            </div>
            {done && (
              <p className="m-done">
                Done{durationSec !== undefined ? ` in ${formatElapsed(durationSec)}` : ''}
                {!readOnly && <button className="m-quiet" onClick={onUndoDone}>Undo</button>}
              </p>
            )}
            {partnerName && !readOnly && !done && (
              <div className="m-seg" role="group" aria-label="Who is training">
                <button aria-pressed={!withPartner} onClick={() => onWithPartner(false)}>Alone</button>
                <button aria-pressed={withPartner} onClick={() => onWithPartner(true)}>With {partnerName}</button>
              </div>
            )}
            <button className="m-go" onClick={onStart} disabled={exercises.length === 0}>
              {readOnly ? 'Open' : done ? 'Reopen' : running ? 'Continue' : 'Start'}
            </button>
          </>
        )}

        {pick === 'stretch' && (
          <>
            <p className="m-sub">{stretchDone ? 'Done' : 'Flow, then static holds'}</p>
            <ul className="m-panel-scroll m-list">
              {stretches.map(s => <li key={s.id} className="m-row"><span className="m-row-name">{s.name}</span></li>)}
            </ul>
            <button className="m-go" onClick={() => { onAudioCtxInit(); setPlaying('stretch') }}>Start</button>
          </>
        )}

        {pick === 'home' && (
          <>
            <p className="m-sub">About {homeWorkoutMinutes()} min, no equipment</p>
            <ul className="m-panel-scroll m-list">
              {HOME_WORKOUT.exercises.map(e => <li key={e.id} className="m-row"><span className="m-row-name">{getHomeLevel(e, levels[e.id]).name}</span></li>)}
            </ul>
            <button className="m-go" onClick={() => { onAudioCtxInit(); setPlaying('home') }}>Start</button>
          </>
        )}

        {pick === 'move' && (
          <>
            <div className="m-panel-scroll">
              <div className="m-seg" role="group" aria-label="Activity">
                <button aria-pressed={moveType === 'run'} onClick={() => setMoveType('run')}>Run</button>
                <button aria-pressed={moveType === 'bike'} onClick={() => setMoveType('bike')}>Ride</button>
              </div>
              <label className="m-minutes">
                <input type="number" inputMode="numeric" min={1} value={minutes} onFocus={e => e.target.select()} onChange={e => setMinutes(e.target.value)} aria-label="Minutes" />
                min
              </label>
              <ul className="m-list">
                {activities.map((a, i) => (
                  <li key={i} className="m-row">
                    <span className="m-row-name">{activityText(a)}</span>
                    {!readOnly && <button className="m-quiet" onClick={() => dispatch({ type: 'REMOVE_ACTIVITY', date: dateStr, index: i })} aria-label={`Remove ${activityText(a)}`}>Remove</button>}
                  </li>
                ))}
              </ul>
            </div>
            <button className="m-go" disabled={readOnly || !(mins > 0)} onClick={() => dispatch({ type: 'ADD_ACTIVITY', date: dateStr, activity: { type: moveType, minutes: mins } })}>
              Log {moveType === 'run' ? 'run' : 'ride'}
            </button>
          </>
        )}
      </section>
    </div>
  )
}
