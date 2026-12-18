import { useEffect, useState } from 'react'
import { useStore } from '../../../store/store'
import { sendProxyLog } from '../../../store/persistence'
import { useTestMode } from '../../../store/testMode'
import { repTargetFor, exerciseRepBand, suggestNextWeight, keyToDate, loggedExerciseIds } from '@letsgetbuff/shared'
import { useWakeLock } from '../../../lib/audioUnlock'
import { useOpenBugReport } from '../../../store/bugReport'
import type { ExerciseDef, ExerciseEntry, SetEntry, Session } from '@letsgetbuff/shared'
import TestModeBanner from '../../TestModeBanner'
import { SessionTimer, VideoPanel } from '../timers'
import { lastSessionBefore } from '../helpers'
import ExplainWhy from '../ExplainWhy'
import ExerciseCardV2 from './ExerciseCardV2'
import RestDock from './RestDock'
import UiVersionChip from './UiVersionChip'
import { useRestLanes, TOGETHER_KEY } from './useRestLanes'
import { getRestMode, getRestSecs, setRestMode, type RestMode } from './restMode'
import { exerciseDoneInV2, formatSide, setComplete } from './helpers'

/**
 * Focus mode v2. Same job as v1's `FocusMode` — one exercise at a time, prev /
 * next, the same reducer actions and the same `sendProxyLog` — but rest lives in
 * the dock instead of a modal, so a countdown never blocks the phone the two of
 * you are sharing.
 */

interface FocusModeV2Props {
  exercises: ExerciseDef[]
  startIndex: number
  dateStr: string
  programWeek: number
  audioCtx: AudioContext | null
  onAudioCtxInit: () => AudioContext | null
  onClose: () => void
  readOnly?: boolean
  muted: boolean
  restDefaultSecs: number
  sessionId?: number | null
  workoutType?: string
  username: string
  partnerName?: string | null
  partnerState?: { sessions: Record<string, Session> } | null
  refreshPartner?: () => void
  sendPresence?: (exerciseId: string) => void
  sessionStartedAt?: number | null
  /** Finishing marks the day done and stops the session clock — see WorkoutView. */
  onFinish: () => void
}

export default function FocusModeV2(props: FocusModeV2Props) {
  useWakeLock(true) // keep the screen on mid-workout (iOS locks kill the timers)
  const {
    exercises, startIndex, dateStr, programWeek, audioCtx, onAudioCtxInit, onClose, readOnly,
    muted, restDefaultSecs, sessionId, workoutType, username, partnerName, partnerState,
    refreshPartner, sendPresence, sessionStartedAt, onFinish,
  } = props

  const { state, dispatch } = useStore()
  const { testMode } = useTestMode()
  const shared = Boolean(partnerName && partnerState)

  const [currentId, setCurrentId] = useState(
    exercises[Math.min(Math.max(startIndex, 0), exercises.length - 1)]?.id ?? exercises[0]?.id,
  )
  const [showVideo, setShowVideo] = useState(false)
  const openBugReport = useOpenBugReport()
  const [partnerOpen, setPartnerOpen] = useState(false)
  const [targetLane, setTargetLane] = useState<string | null>(null)
  // Optimistic partner sets + the reason a proxy write failed. Both are scoped to
  // the focused exercise.
  const [partnerPending, setPartnerPending] = useState<SetEntry[] | null>(null)
  const [partnerError, setPartnerError] = useState<string | null>(null)
  const [partnerEasyPending, setPartnerEasyPending] = useState<boolean | null>(null)

  const lanes = useRestLanes({ muted, audioCtx, resolveAudioCtx: onAudioCtxInit })

  let idx = exercises.findIndex(e => e.id === currentId)
  if (idx === -1) idx = Math.min(startIndex, exercises.length - 1)
  const ex = exercises[idx]

  useEffect(() => {
    if (ex) sendPresence?.(ex.id)
    setPartnerPending(null)
    setPartnerEasyPending(null)
    setPartnerError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId])

  // The refetch has landed — the server copy is now the truth.
  useEffect(() => { setPartnerPending(null); setPartnerEasyPending(null) }, [partnerState])

  // Rest mode is remembered per exercise, so the choice is made once.
  const [restModes, setRestModes] = useState<Record<string, RestMode>>({})
  const mode: RestMode = ex ? restModes[ex.id] ?? getRestMode(ex) : 'turns'
  const chooseMode = (m: RestMode) => {
    if (!ex) return
    setRestModes(r => ({ ...r, [ex.id]: m }))
    setRestMode(ex.id, m)
  }

  if (!ex) return null

  // Rep band from this exercise's own history (sessions before today).
  const bandInfo = exerciseRepBand(state.sessions, ex.id, dateStr)
  const target = repTargetFor(ex, bandInfo.band)
  const restSecs = getRestSecs(ex.id) ?? restDefaultSecs

  const selfSets = state.sessions[dateStr]?.entries[ex.id]?.sets ?? []
  const selfFeltEasy = state.sessions[dateStr]?.entries[ex.id]?.feltEasy ?? false
  // The partner's blob lives on the server, so a proxy write is shown optimistically
  // until the refetch lands — otherwise confirming a set for them looks dead.
  const partnerSets = partnerPending ?? partnerState?.sessions[dateStr]?.entries[ex.id]?.sets ?? []

  const prev = lastSessionBefore(state, ex.id, dateStr)
  const lastWeight = prev?.sets.find(s => s.kg !== undefined)?.kg
  const daysSinceLast = prev
    ? Math.round((keyToDate(dateStr).getTime() - keyToDate(prev.date).getTime()) / 86400000)
    : undefined
  const suggestion = suggestNextWeight(ex.progressionType, lastWeight, prev?.feltEasy ?? false, daysSinceLast)
  const loggedIds = loggedExerciseIds(state.sessions)

  const saveSelf = (sets: SetEntry[]) => {
    dispatch({ type: 'LOG_EXERCISE', date: dateStr, exerciseId: ex.id, entry: { sets, feltEasy: selfFeltEasy } as ExerciseEntry })
  }

  // "Felt easy" drives the next session's weight suggestion, so it has to be
  // reachable somewhere — the overview no longer carries it.
  const toggleFeltEasy = () => {
    dispatch({ type: 'LOG_EXERCISE', date: dateStr, exerciseId: ex.id, entry: { sets: selfSets, feltEasy: !selfFeltEasy } as ExerciseEntry })
  }

  // Together mode: each lifter rates the exercise on their own.
  const partnerFeltEasy = partnerEasyPending ?? partnerState?.sessions[dateStr]?.entries[ex.id]?.feltEasy ?? false
  const togglePartnerFeltEasy = () => {
    if (readOnly) return
    if (testMode) { setPartnerError('Test mode — nothing is written for your partner.'); return }
    if (!partnerName || sessionId == null || !workoutType) {
      setPartnerError('No active shared session — start one with your partner to log for them.')
      return
    }
    const next = !partnerFeltEasy
    setPartnerEasyPending(next)
    setPartnerError(null)
    sendProxyLog({ sessionId, date: dateStr, exerciseId: ex.id, workout: workoutType, entry: { sets: partnerSets, feltEasy: next } })
      .then(ok => {
        if (ok) { refreshPartner?.(); return }
        setPartnerEasyPending(null)
        setPartnerError(`Could not save for ${partnerName} — not logged. Check the connection and try again.`)
      })
  }

  // A proxy write is a server round-trip, so it has to say what happened —
  // silently dropping it is what made the partner card look broken.
  function savePartner(sets: SetEntry[]) {
    if (readOnly) return
    if (testMode) { setPartnerError('Test mode — nothing is written for your partner.'); return }
    if (!partnerName || sessionId == null || !workoutType) {
      setPartnerError('No active shared session — start one with your partner to log for them.')
      return
    }
    setPartnerPending(sets)
    setPartnerError(null)
    const feltEasy = partnerFeltEasy
    sendProxyLog({ sessionId, date: dateStr, exerciseId: ex.id, workout: workoutType, entry: { sets, feltEasy } })
      .then(ok => {
        if (ok) { refreshPartner?.(); return }
        setPartnerPending(null)
        setPartnerError(`Could not save for ${partnerName} — not logged. Check the connection and try again.`)
      })
  }

  // A completed set starts that person's rest. Together mode uses one merged
  // lane, and a second confirm inside a running window joins it rather than
  // restarting it.
  const startRest = (who: string) => {
    if (mode === 'together' && shared) {
      lanes.startOrJoin(TOGETHER_KEY, [username, partnerName!], restSecs)
      setTargetLane(TOGETHER_KEY)
    } else {
      lanes.start(who, [who], restSecs)
      setTargetLane(who)
    }
  }

  // The partner card was logging blind — no suggested weight, no "last" reference.
  // Their history is already loaded, so derive both the same way as for yourself.
  const partnerPrev = partnerState ? lastSessionBefore(partnerState, ex.id, dateStr) : null
  const partnerLastWeight = partnerPrev?.sets.find(s => s.kg !== undefined)?.kg
  const partnerDaysSince = partnerPrev
    ? Math.round((keyToDate(dateStr).getTime() - keyToDate(partnerPrev.date).getTime()) / 86400000)
    : undefined
  const partnerSuggestion = suggestNextWeight(ex.progressionType, partnerLastWeight, partnerPrev?.feltEasy ?? false, partnerDaysSince)

  // Rest gate: while your lane is counting down the card logs nothing. In together
  // mode both of you sit behind the one merged lane.
  // Dual entry: one card, both people's numbers, one confirm. Per-side included —
  // you switch sides at the same time, so a side is confirmed once for both.
  const dualEntry = mode === 'together' && shared

  const selfLaneKey = mode === 'together' && shared ? TOGETHER_KEY : username
  const partnerLaneKey = mode === 'together' && shared ? TOGETHER_KEY : partnerName ?? ''
  const liveLane = (key: string) => lanes.lanes.find(l => l.key === key && !l.done) ?? null
  const selfLane = liveLane(selfLaneKey)
  const partnerLane = liveLane(partnerLaneKey)

  const selfDone = exerciseDoneInV2(state.sessions, dateStr, ex)
  const partnerDone = shared ? exerciseDoneInV2(partnerState!.sessions, dateStr, ex) : true
  const allDone = selfDone && partnerDone

  const partnerLoggedSets = partnerSets.filter(s => setComplete(s, ex)).length
  const partnerLast = [...partnerSets].reverse().find(s => setComplete(s, ex))

  const goPrev = () => { if (idx > 0) setCurrentId(exercises[idx - 1].id); setPartnerOpen(false) }
  const goNext = () => { if (idx < exercises.length - 1) setCurrentId(exercises[idx + 1].id); setPartnerOpen(false) }
  const isLast = idx >= exercises.length - 1

  return (
    <div className="focus-overlay ui-v2 v2-focus" role="dialog" aria-label="Focus workout mode" aria-modal="true">
      <TestModeBanner />
      <div className="v2-header">
        <button className="v2-header-btn" onClick={onClose} aria-label="Exit focus mode">Overview</button>
        <span className="v2-counter">{idx + 1}/{exercises.length}</span>
        <div className="v2-progress" aria-hidden="true">
          <div className="v2-progress-fill" style={{ width: `${((idx + 1) / exercises.length) * 100}%` }} />
        </div>
        {sessionStartedAt != null && <SessionTimer startedAt={sessionStartedAt} />}
        {openBugReport && (
          <button className="v2-header-btn" onClick={openBugReport} title="Report a bug" aria-label="Report a bug">🐛</button>
        )}
        <UiVersionChip />
      </div>

      <div className="v2-body">
        <div className="v2-title-row">
          <div>
            <div className="v2-ex-name">{ex.name}</div>
            <div className="v2-ex-target">
              {target.sets}×{target.seconds ?? target.reps}{ex.perSide ? '/side' : ''}{target.addLoad ? ' +load' : ''}
            </div>
          </div>
          <div className="v2-title-actions">
            <ExplainWhy
              exercise={ex}
              programWeek={programWeek}
              bandInfo={bandInfo}
              loggedIds={loggedIds}
              lastWeight={lastWeight}
              feltEasy={prev?.feltEasy ?? false}
              daysSinceLast={daysSinceLast}
              compact
            />
            {ex.videoUrls.length > 0 && (
              <button className="v2-form-btn" onClick={() => setShowVideo(v => !v)} aria-expanded={showVideo}>
                ▶ Form
              </button>
            )}
          </div>
        </div>

        {showVideo && ex.videoUrls.length > 0 && (
          <VideoPanel urls={ex.videoUrls} title={ex.name} />
        )}

        {shared && (
          <div className="v2-mode-card">
            <div className="v2-seg" role="group" aria-label="Rest mode">
              <button
                className={`v2-seg-half${mode === 'together' ? ' v2-seg-on' : ''}`}
                onClick={() => chooseMode('together')}
                aria-pressed={mode === 'together'}
              >
                Together
              </button>
              <button
                className={`v2-seg-half${mode === 'turns' ? ' v2-seg-on' : ''}`}
                onClick={() => chooseMode('turns')}
                aria-pressed={mode === 'turns'}
              >
                Take turns
              </button>
            </div>
          </div>
        )}

        <ExerciseCardV2
          key={`v2-self-${dateStr}-${ex.id}`}
          exercise={ex}
          sets={selfSets}
          targetSets={target.sets}
          targetReps={target.reps}
          targetSeconds={target.seconds}
          ownerLabel={shared ? 'You' : 'Set'}
          restMode={mode}
          shared={shared}
          lastSet={prev?.sets[0]}
          suggestion={suggestion}
          restRemaining={selfLane?.remaining ?? null}
          restPaused={selfLane?.paused ?? false}
          together={dualEntry ? {
            label: partnerName!,
            sets: partnerSets,
            suggestion: partnerSuggestion,
            lastSet: partnerPrev?.sets[0],
            onSave: savePartner,
          } : undefined}
          onSave={saveSelf}
          onSetComplete={() => startRest(username)}
          audioCtx={audioCtx}
          onAudioCtxInit={onAudioCtxInit}
          muted={muted}
          readOnly={readOnly}
        />

        {shared && partnerError && (
          <div className="v2-partner-error" role="alert">{partnerError}</div>
        )}

        {/* Together mode logs both people from the one card above, so the partner
            gets a mirror of what was written, not a second set of inputs. */}
        {dualEntry ? (
          <div className="v2-partner-mirror">
            <div className="v2-partner-head">
              <span className="v2-partner-name">{partnerName}</span>
              <span className="v2-partner-sub">
                {partnerPending ? 'saving…' : `${partnerLoggedSets}/${target.sets}`}
              </span>
            </div>
            {partnerSets.length > 0 && (
              <div className="v2-chips" role="group" aria-label={`${partnerName}'s logged sets`}>
                {partnerSets.map((s, i) => (
                  setComplete(s, ex) ? <span key={i} className="v2-chip">{i + 1} ✓ {formatSide(s, ex)}</span> : null
                ))}
              </div>
            )}
          </div>
        ) : shared && (
          partnerOpen ? (
            <div className="v2-partner-open">
              <div className="v2-partner-head">
                <span className="v2-partner-name">{partnerName}</span>
                <button className="v2-header-btn" onClick={() => setPartnerOpen(false)} aria-label="Collapse partner logging">Close</button>
              </div>
              <ExerciseCardV2
                key={`v2-partner-${dateStr}-${ex.id}`}
                exercise={ex}
                sets={partnerSets}
                targetSets={target.sets}
                targetReps={target.reps}
                targetSeconds={target.seconds}
                ownerLabel={partnerName!}
                restMode={mode}
                shared={shared}
                lastSet={partnerPrev?.sets[0]}
                suggestion={partnerSuggestion}
                restRemaining={partnerLane?.remaining ?? null}
                restPaused={partnerLane?.paused ?? false}
                onSave={savePartner}
                onSetComplete={() => startRest(partnerName!)}
                audioCtx={audioCtx}
                onAudioCtxInit={onAudioCtxInit}
                muted={muted}
                readOnly={readOnly}
              />
            </div>
          ) : (
            <button className="v2-partner-row" onClick={() => setPartnerOpen(true)}>
              <span>
                <span className="v2-partner-name">{partnerName}</span>
                <span className="v2-partner-sub">
                  set {Math.min(partnerLoggedSets + 1, target.sets)} of {target.sets}
                  {partnerLast ? ` · ${formatSide(partnerLast, ex)}` : ''}
                </span>
              </span>
              <span className="v2-partner-hint">tap to log for {partnerName}</span>
            </button>
          )
        )}

        {/* The safety cue, "felt easy" and the notes moved off the overview and
            live here, where you are actually doing the exercise. */}
        <div className="v2-extras">
          {ex.safetyCues.length > 0 && (
            <div className="v2-safety" role="note">
              {ex.safetyCues.includes('knee') && 'Knees track over toes, never cave inward. '}
              {ex.safetyCues.includes('back') && 'Hinge at hips, back stays flat.'}
            </div>
          )}
          <label className="v2-easy">
            <input type="checkbox" checked={selfFeltEasy} onChange={toggleFeltEasy} disabled={readOnly} />
            <span>{shared && partnerName ? 'You: felt easy (suggest heavier next time)' : 'Felt easy (suggest heavier next time)'}</span>
          </label>
          {shared && partnerName && (
            <label className="v2-easy">
              <input type="checkbox" checked={partnerFeltEasy} onChange={togglePartnerFeltEasy} disabled={readOnly} aria-label={`Felt easy for ${partnerName}`} />
              <span>{partnerName}: felt easy</span>
            </label>
          )}
          {ex.notes && <div className="v2-notes">{ex.notes}</div>}
          {ex.alternatives.length > 0 && <div className="v2-notes">Alt: {ex.alternatives.join(', ')}</div>}
        </div>
      </div>

      <RestDock
        lanes={lanes.lanes}
        targetKey={targetLane}
        onTarget={setTargetLane}
        youName={username}
        showNames={shared}
        onAdjust={lanes.adjust}
        onTogglePause={lanes.togglePause}
        onSkip={lanes.clear}
      />

      <div className="v2-nav">
        <button className="v2-nav-btn" style={{ flex: 1 }} disabled={idx === 0} onClick={goPrev} aria-label="Previous exercise">Prev</button>
        {!isLast ? (
          <button
            className={`v2-nav-btn v2-nav-next${allDone ? ' v2-nav-ready focus-next-ready' : ''}`}
            style={{ flex: 2 }}
            onClick={goNext}
            aria-label="Next exercise"
          >
            {allDone ? 'Next exercise →' : 'Next'}
          </button>
        ) : (
          <button
            className={`v2-nav-btn v2-nav-next${allDone ? ' v2-nav-ready focus-next-ready' : ''}`}
            style={{ flex: 2 }}
            onClick={() => {
              // Finishing clears every rest lane and stops the session clock —
              // an abandoned countdown that keeps ticking after the workout is
              // over is noise, and the elapsed time is meaningless once done.
              lanes.clearAll()
              onFinish()
              onClose()
            }}
            aria-label="Finish workout and mark the day done"
          >
            {allDone ? 'Finish ✓' : 'Finish'}
          </button>
        )}
      </div>
    </div>
  )
}
