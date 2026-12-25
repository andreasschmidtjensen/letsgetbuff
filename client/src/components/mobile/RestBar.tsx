import type { LaneView } from '../workout/v2/useRestLanes'
import { TOGETHER_KEY } from '../workout/v2/useRestLanes'
import { clock } from '../workout/v2/helpers'

/** Rest countdowns, pinned under the list so they never cover the next set. */
export default function RestBar({ lanes, username, shared, onAdjust, onTogglePause, onSkip }: {
  lanes: LaneView[]
  username: string
  shared: boolean
  onAdjust: (key: string, delta: number) => void
  onTogglePause: (key: string) => void
  onSkip: (key: string) => void
}) {
  if (lanes.length === 0) return null
  return (
    <div className="m-rests">
      {lanes.map(l => {
        const who = l.key === TOGETHER_KEY ? 'Both' : l.key === username ? 'You' : l.key
        const partner = l.key !== TOGETHER_KEY && l.key !== username
        return (
          <div key={l.key} className={`m-rest${partner ? ' m-rest-partner' : ''}`} role="group" aria-label={shared ? `Rest, ${who}` : 'Rest'}>
            {l.done ? (
              <span className="m-rest-time">Go</span>
            ) : (
              <button className="m-rest-time" onClick={() => onTogglePause(l.key)} aria-label={`${clock(l.remaining)} left. ${l.paused ? 'Resume' : 'Pause'} rest`}>
                {clock(l.remaining)}
              </button>
            )}
            <span className="m-rest-who">{l.paused ? 'Paused' : shared ? who : ''}</span>
            {!l.done && (
              <>
                <button className="m-rest-btn" onClick={() => onAdjust(l.key, -15)} aria-label="Subtract 15 seconds">−15</button>
                <button className="m-rest-btn" onClick={() => onAdjust(l.key, 15)} aria-label="Add 15 seconds">+15</button>
              </>
            )}
            <button className="m-rest-btn m-rest-skip" onClick={() => onSkip(l.key)}>{l.done ? 'OK' : 'Skip'}</button>
          </div>
        )
      })}
    </div>
  )
}
