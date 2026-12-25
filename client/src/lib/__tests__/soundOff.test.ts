import { test, expect, beforeEach, vi } from 'vitest'
import { isSoundOff, setSoundOff, playTimerEnd, playDoneSound, unlockCachedSounds } from '../sounds'
import { unlockAudio } from '../audioUnlock'

beforeEach(() => { localStorage.clear() })

test('sound off makes every entry point a no-op and never touches the context', () => {
  expect(isSoundOff()).toBe(false)
  setSoundOff(true)
  expect(isSoundOff()).toBe(true)
  const ctx = { createBuffer: vi.fn(), createOscillator: vi.fn(), resume: vi.fn(), state: 'suspended' } as unknown as AudioContext
  playTimerEnd(ctx)
  playDoneSound(ctx)
  unlockAudio(ctx)
  unlockCachedSounds()
  expect(ctx.createBuffer).not.toHaveBeenCalled()
  expect(ctx.createOscillator).not.toHaveBeenCalled()
  expect(ctx.resume).not.toHaveBeenCalled()
})
