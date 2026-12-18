/**
 * Regression: re-opening a completed timed rep must offer a way to re-time it.
 *
 * The classic logger drops a confirmed set into a bare number input — for a
 * timed exercise (Plank, Side Plank) that means the countdown is gone and the
 * only way to fix a mis-logged hold is to type the seconds by hand. v2's card
 * always shows the logged value plus a control that re-runs the timer.
 */

import { test, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { useState } from 'react'
import { act } from 'react-dom/test-utils'
import { createRoot, type Root } from 'react-dom/client'
import type { ExerciseDef, SetEntry } from '@letsgetbuff/shared'
import ExerciseCardV2 from '../v2/ExerciseCardV2'

vi.mock('../../../lib/sounds', () => ({
  playTimerEnd: vi.fn(), playDoneSound: vi.fn(), preloadTimerSounds: vi.fn(),
  getTimerSound: () => 'beep', setTimerSound: vi.fn(), TIMER_SOUNDS: [],
}))

beforeAll(() => {
  const g = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  g.IS_REACT_ACT_ENVIRONMENT = true
})

const TIMED: ExerciseDef = {
  id: 'plank-test',
  name: 'Plank',
  progressionType: 'timed',
  requiresKg: false,
  safetyCues: [],
  videoUrls: [],
  alternatives: [],
} as unknown as ExerciseDef

const PER_SIDE: ExerciseDef = { ...TIMED, id: 'side-plank-test', name: 'Side Plank', perSide: true }

const REPS: ExerciseDef = { ...TIMED, id: 'row-test', name: 'Row', progressionType: 'dumbbell' } as ExerciseDef

let container: HTMLElement
let root: Root

function render(ui: React.ReactElement) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(ui) })
}

function buttons(): HTMLButtonElement[] {
  return [...container.querySelectorAll('button')] as HTMLButtonElement[]
}

function click(el: HTMLElement) {
  act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { act(() => { root.unmount() }); container.remove() })

test('a re-opened timed set shows its logged value and a way to re-time it', () => {
  const sets: SetEntry[] = [{ seconds: 42 }, {}, {}]
  render(
    <ExerciseCardV2
      exercise={TIMED}
      sets={sets}
      targetSets={3}
      targetSeconds={30}
      ownerLabel="Set"
      restMode="turns"
      shared={false}
      suggestion={null}
      onSave={() => {}}
      onSetComplete={() => {}}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )

  // The logged set is a chip; tapping it re-opens that set.
  const chip = buttons().find(b => b.textContent?.includes('42s'))
  expect(chip).toBeDefined()
  click(chip!)

  // The value is still on screen — never an empty state...
  expect(container.textContent).toContain('42s')
  // ...and the timer is available again, which is the bug this pins down.
  const redo = buttons().find(b => /Redo/.test(b.textContent ?? ''))
  expect(redo).toBeDefined()
})

test('an untouched timed set offers Start, not Redo', () => {
  render(
    <ExerciseCardV2
      exercise={TIMED}
      sets={[]}
      targetSets={3}
      targetSeconds={30}
      ownerLabel="Set"
      restMode="turns"
      shared={false}
      suggestion={null}
      onSave={() => {}}
      onSetComplete={() => {}}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )
  expect(buttons().some(b => /▶ Start/.test(b.textContent ?? ''))).toBe(true)
  expect(buttons().some(b => /Redo/.test(b.textContent ?? ''))).toBe(false)
})

test('an untouched exercise opens on set 1 and logs into the first slot', () => {
  const saved: SetEntry[][] = []
  render(
    <ExerciseCardV2
      exercise={REPS}
      sets={[]}
      targetSets={3}
      targetReps={10}
      ownerLabel="Set"
      restMode="turns"
      shared={false}
      suggestion={null}
      onSave={s => saved.push(s)}
      onSetComplete={() => {}}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )
  expect(container.textContent).toContain('SET 1 OF 3')
  click(buttons().find(b => /Log set 1/.test(b.textContent ?? ''))!)
  expect(saved.at(-1)).toEqual([{ reps: 10, rir: undefined }])
})

test('each lifter carries their latest weight forward and can reopen a set at its original weight', () => {
  function Workout() {
    const [sets, setSets] = useState<SetEntry[]>([])
    const [partnerSets, setPartnerSets] = useState<SetEntry[]>([])
    return (
      <ExerciseCardV2
        exercise={{ ...REPS, requiresKg: true }}
        sets={sets}
        targetSets={3}
        targetReps={10}
        ownerLabel="You"
        restMode="together"
        shared
        suggestion={15}
        onSave={setSets}
        onSetComplete={() => {}}
        audioCtx={null}
        onAudioCtxInit={() => null}
        muted
        together={{ label: 'Partner', sets: partnerSets, suggestion: 25, onSave: setPartnerSets }}
      />
    )
  }

  render(<Workout />)
  const weight = (label: string) => container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
  const yours = () => weight('Weight in kg')
  const partner = () => weight('Weight in kg for Partner')
  const edit = (input: HTMLInputElement, value: string) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setValue.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const log = (set: number) => click(buttons().find(b => b.textContent?.includes(`Log set ${set} for both`))!)

  expect([yours().value, partner().value]).toEqual(['15', '25'])
  edit(yours(), '20')
  edit(partner(), '30')
  log(1)
  expect([yours().value, partner().value]).toEqual(['20', '30'])

  edit(yours(), '0')
  log(2)
  expect([yours().value, partner().value]).toEqual(['0', '30'])

  edit(partner(), '35')
  click(buttons().find(b => b.getAttribute('aria-label')?.startsWith('Set 1:'))!)
  expect([yours().value, partner().value]).toEqual(['20', '30'])
})

test('changed reps carry into the following sets', () => {
  function Workout() {
    const [sets, setSets] = useState<SetEntry[]>([])
    return (
      <ExerciseCardV2
        exercise={REPS}
        sets={sets}
        targetSets={3}
        targetReps={10}
        ownerLabel="You"
        restMode="turns"
        shared={false}
        suggestion={null}
        onSave={setSets}
        onSetComplete={() => {}}
        audioCtx={null}
        onAudioCtxInit={() => null}
        muted
      />
    )
  }
  render(<Workout />)
  const reps = () => container.querySelector<HTMLInputElement>('[aria-label="Reps"]')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  expect(reps().value).toBe('10')
  act(() => { setValue.call(reps(), '8'); reps().dispatchEvent(new Event('input', { bubbles: true })) })
  click(buttons().find(b => b.textContent?.includes('Log set 1'))!)
  expect(reps().value).toBe('8')
})

test('a completed per-side set keeps a Redo on each half', () => {
  render(
    <ExerciseCardV2
      exercise={PER_SIDE}
      sets={[{ seconds: 30, right: { seconds: 27 } }]}
      targetSets={3}
      targetSeconds={30}
      ownerLabel="Set"
      restMode="together"
      shared={false}
      suggestion={null}
      onSave={() => {}}
      onSetComplete={() => {}}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )
  const chip = buttons().find(b => b.textContent?.includes('30s / 27s'))
  expect(chip).toBeDefined()
  click(chip!)
  expect(buttons().filter(b => /Redo/.test(b.textContent ?? '')).length).toBe(2)
})

test('a half-logged per-side set asks for the other side, not for rest', () => {
  render(
    <ExerciseCardV2
      exercise={PER_SIDE}
      sets={[{ seconds: 30 }]}
      targetSets={3}
      targetSeconds={30}
      ownerLabel="Set"
      restMode="together"
      shared={false}
      suggestion={null}
      onSave={() => {}}
      onSetComplete={() => {}}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )
  // The logged half is shown and the right side is the one on offer — a
  // half-logged set never completes, so no rest is started.
  expect(container.textContent).toContain('30s')
  expect(buttons().some(b => /Start right/.test(b.textContent ?? ''))).toBe(true)
})

test('a per-side rep set logs both sides with one click', () => {
  const saved: SetEntry[][] = []
  const done: number[] = []
  render(
    <ExerciseCardV2
      exercise={{ ...REPS, perSide: true }}
      sets={[]}
      targetSets={3}
      targetReps={10}
      ownerLabel="Set"
      restMode="turns"
      shared={false}
      suggestion={null}
      onSave={s => saved.push(s)}
      onSetComplete={i => done.push(i)}
      audioCtx={null}
      onAudioCtxInit={() => ({}) as AudioContext}
      muted
    />,
  )
  const right = container.querySelector<HTMLInputElement>('[aria-label="Reps for the right side"]')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => { setValue.call(right, '8'); right.dispatchEvent(new Event('input', { bubbles: true })) })
  click(buttons().find(b => /Log set 1/.test(b.textContent ?? ''))!)
  expect(saved.at(-1)![0]).toMatchObject({ reps: 10, right: { reps: 8 } })
  expect(done).toEqual([0])
})
