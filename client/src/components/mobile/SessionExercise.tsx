import { useEffect, useState } from 'react'
import { useStore } from '../../store/store'
import { exerciseRepBand, keyToDate, loggedExerciseIds, repTargetFor, suggestNextWeight } from '@letsgetbuff/shared'
import type { ExerciseDef, GymWorkout, Session, SetEntry } from '@letsgetbuff/shared'
import { VideoPanel } from '../workout/timers'
import { lastSessionBefore } from '../workout/helpers'
import ExplainWhy from '../workout/ExplainWhy'
import { usePartnerLog } from '../workout/v2/usePartnerLog'
import { formatSide, sideLogged } from '../workout/v2/helpers'
import { getRestMode, setRestMode, type RestMode } from '../workout/v2/restMode'
import SetLogger, { type Lifter } from './SetLogger'

/** What a person did last time and what that suggests for today. */
export function lastAndNext(sessions: Record<string, Session>, ex: ExerciseDef, dateStr: string) {
  const prev = lastSessionBefore({ sessions }, ex.id, dateStr)
  const lastWeight = prev?.sets.find(s => s.kg !== undefined)?.kg
  const daysSinceLast = prev
    ? Math.round((keyToDate(dateStr).getTime() - keyToDate(prev.date).getTime()) / 86400000)
    : undefined
  return {
    prev, lastWeight, daysSinceLast,
    suggestion: suggestNextWeight(ex.progressionType, lastWeight, prev?.feltEasy ?? false, daysSinceLast),
  }
}

interface SessionExerciseProps {
  exercise: ExerciseDef
  dateStr: string
  programWeek: number
  workoutType: GymWorkout
  sessionId: number | null
  username: string
  partnerName: string | null
  partnerState: { sessions: Record<string, Session> } | null
  refreshPartner: () => void
  onRest: (lifterIds: string[], together: boolean, exerciseId: string) => void
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  muted: boolean
  readOnly?: boolean
}

/** The open exercise in the session list: its sets, and everything else tucked away. */
export default function SessionExercise(props: SessionExerciseProps) {
  const {
    exercise: ex, dateStr, programWeek, workoutType, sessionId, username, partnerName, partnerState,
    refreshPartner, onRest, audioCtx, onAudioCtxInit, muted, readOnly,
  } = props
  const { state, dispatch } = useStore()
  const [details, setDetails] = useState(false)
  const [mode, setMode] = useState<RestMode>(() => getRestMode(ex))
  const partner = usePartnerLog({
    exerciseId: ex.id, dateStr, sessionId, workoutType, partnerName, partnerState, refreshPartner, readOnly,
  })
  const shared = Boolean(partnerName && partnerState)

  // Your partner may have logged on their own phone since the last fetch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (partnerName) refreshPartner() }, [])

  const bandInfo = exerciseRepBand(state.sessions, ex.id, dateStr)
  const target = repTargetFor(ex, bandInfo.band)
  const entry = state.sessions[dateStr]?.entries[ex.id]
  const sets = entry?.sets ?? []
  const feltEasy = entry?.feltEasy ?? false
  const mine = lastAndNext(state.sessions, ex, dateStr)

  const save = (next: { sets: SetEntry[]; feltEasy: boolean }) =>
    dispatch({ type: 'LOG_EXERCISE', date: dateStr, exerciseId: ex.id, workout: workoutType, entry: next })

  const lifters: Lifter[] = [{
    id: username, label: 'You', sets, suggestion: mine.suggestion, onSave: s => save({ sets: s, feltEasy }),
  }]
  if (shared) {
    lifters.push({
      id: partnerName!, label: partnerName!, sets: partner.sets,
      suggestion: lastAndNext(partnerState!.sessions, ex, dateStr).suggestion, onSave: partner.saveSets,
    })
  }

  const chooseMode = (m: RestMode) => { setMode(m); setRestMode(ex.id, m) }

  return (
    <div className="m-card-body">
      {mine.prev && <p className="m-last">Last time {formatSide(mine.prev.sets.find(sideLogged), ex)}</p>}

      <SetLogger
        exercise={ex}
        targetSets={target.sets}
        targetReps={target.reps}
        targetSeconds={target.seconds}
        lifters={lifters}
        together={shared && mode === 'together'}
        onSetComplete={ids => onRest(ids, shared && mode === 'together', ex.id)}
        audioCtx={audioCtx}
        onAudioCtxInit={onAudioCtxInit}
        muted={muted}
        readOnly={readOnly}
      />

      {partner.error && <p className="m-error" role="alert">{partner.error}</p>}

      <div className="m-card-foot">
        <button className="m-quiet" onClick={() => setDetails(d => !d)} aria-expanded={details}>Form and notes</button>
        <span className="m-easy">
          <button className="m-toggle" aria-pressed={feltEasy} disabled={readOnly} onClick={() => save({ sets, feltEasy: !feltEasy })}>
            {shared ? 'Easy for you' : 'Felt easy'}
          </button>
          {shared && (
            <button className="m-toggle" aria-pressed={partner.feltEasy} disabled={readOnly} onClick={partner.toggleFeltEasy}>
              Easy for {partnerName}
            </button>
          )}
        </span>
      </div>

      {details && (
        <div className="m-details">
          {shared && (
            <div className="m-seg" role="group" aria-label="Rest">
              <button aria-pressed={mode === 'together'} onClick={() => chooseMode('together')}>Lift together</button>
              <button aria-pressed={mode === 'turns'} onClick={() => chooseMode('turns')}>Take turns</button>
            </div>
          )}
          {ex.safetyCues.includes('knee') && <p><strong>Knees track over toes, never cave inward.</strong></p>}
          {ex.safetyCues.includes('back') && <p><strong>Hinge at the hips, back stays flat.</strong></p>}
          {ex.notes && <p>{ex.notes}</p>}
          {ex.alternatives.length > 0 && <p>Instead: {ex.alternatives.join(', ')}</p>}
          {ex.videoUrls.length > 0 && <VideoPanel urls={ex.videoUrls} title={ex.name} />}
          <ExplainWhy
            exercise={ex}
            programWeek={programWeek}
            bandInfo={bandInfo}
            loggedIds={loggedExerciseIds(state.sessions)}
            lastWeight={mine.lastWeight}
            feltEasy={mine.prev?.feltEasy ?? false}
            daysSinceLast={mine.daysSinceLast}
          />
        </div>
      )}
    </div>
  )
}
