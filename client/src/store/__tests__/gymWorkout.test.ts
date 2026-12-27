import { describe, it, expect } from 'vitest'
import { EMPTY_STATE } from '@letsgetbuff/shared'
import type { GymWorkout } from '@letsgetbuff/shared'
import { reducer } from '../reducer'

const date = '2026-12-26'
const log = (state: typeof EMPTY_STATE, exerciseId: string, workout: GymWorkout) =>
  reducer(state, { type: 'LOG_EXERCISE', date, exerciseId, workout, entry: { sets: [{ reps: 10 }], feltEasy: false } })

describe('LOG_EXERCISE — A+B', () => {
  it('turns a day begun as A into A+B and keeps what was logged', () => {
    const s = log(log(EMPTY_STATE, 'rdl', 'A'), 'leg-press', 'AB').sessions[date]
    expect(s.workout).toBe('AB')
    expect(Object.keys(s.entries)).toEqual(['rdl', 'leg-press'])
  })

  it('does not turn an A+B day back into B', () => {
    expect(log(log(EMPTY_STATE, 'rdl', 'AB'), 'leg-press', 'B').sessions[date].workout).toBe('AB')
  })
})
