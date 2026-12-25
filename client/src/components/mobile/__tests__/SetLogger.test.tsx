import { test, expect, beforeAll, afterEach, vi } from 'vitest'
import { useState } from 'react'
import { act } from 'react-dom/test-utils'
import { createRoot, type Root } from 'react-dom/client'
import type { ExerciseDef, SetEntry } from '@letsgetbuff/shared'
import SetLogger from '../SetLogger'

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const PRESS = {
  id: 'press', name: 'Press', progressionType: 'dumbbell', requiresKg: true, safetyCues: [], videoUrls: [], alternatives: [],
} as unknown as ExerciseDef

let container: HTMLElement
let root: Root
let log: Record<string, SetEntry[]>
const onSetComplete = vi.fn()

function Harness({ ex, people, together, start }: { ex: ExerciseDef; people: string[]; together: boolean; start: SetEntry[] }) {
  const [sets, setSets] = useState<Record<string, SetEntry[]>>(() => Object.fromEntries(people.map(p => [p, start])))
  log = sets
  return (
    <SetLogger
      exercise={ex} targetSets={3} targetReps={8} together={together}
      lifters={people.map(p => ({
        id: p, label: p, sets: sets[p], suggestion: p === 'You' ? 45 : 30,
        onSave: s => setSets(all => ({ ...all, [p]: s })),
      }))}
      onSetComplete={onSetComplete} audioCtx={null} onAudioCtxInit={() => null} muted
    />
  )
}

function render(ex: ExerciseDef, people = ['You'], together = false, start: SetEntry[] = []) {
  onSetComplete.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(<Harness ex={ex} people={people} together={together} start={start} />) })
}
const byLabel = <T extends HTMLElement>(label: string) => container.querySelector<T>(`[aria-label="${label}"]`)!
const press = (label: string) => act(() => { byLabel(label).click() })
function type(label: string, value: string, blur = false) {
  const input = byLabel<HTMLInputElement>(label)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  if (blur) act(() => { input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
}

afterEach(() => { act(() => { root.unmount() }); container.remove() })

test('one tap logs the suggested weight and target reps, and starts rest', () => {
  render(PRESS)
  press('Log set 1')
  expect(log.You).toEqual([{ kg: 45, reps: 8 }])
  expect(onSetComplete).toHaveBeenCalledWith(['You'])
})

test('changed numbers are logged and carry to the next set', () => {
  render(PRESS)
  type('Weight, set 1', '47.5')
  type('Reps, set 1', '7')
  press('Log set 1')
  press('Log set 2')
  expect(log.You).toEqual([{ kg: 47.5, reps: 7 }, { kg: 47.5, reps: 7 }])
})

test('tapping a finished set undoes it', () => {
  render(PRESS, ['You'], false, [{ kg: 45, reps: 8 }])
  press('Undo set 1')
  expect(log.You).toEqual([])
})

test('editing a finished set saves it, and the tap that leaves the field does not undo it', () => {
  render(PRESS, ['You'], false, [{ kg: 45, reps: 8, rir: 2 }])
  type('Reps, set 1', '10', true)
  press('Undo set 1')
  expect(log.You).toEqual([{ kg: 45, reps: 10, rir: 2 }])
})

test('an empty reps field logs nothing', () => {
  render(PRESS)
  type('Reps, set 1', '')
  press('Log set 1')
  expect(log.You).toEqual([])
})

test('a per-side set stores both halves in one entry', () => {
  render({ ...PRESS, perSide: true } as ExerciseDef)
  type('Reps right, set 1', '6')
  press('Log set 1')
  expect(log.You).toEqual([{ kg: 45, reps: 8, right: { reps: 6 } }])
})

test('lifting together, one tap logs both at their own weight', () => {
  render(PRESS, ['You', 'Partner'], true)
  press('Log set 1 for both')
  expect(log).toEqual({ You: [{ kg: 45, reps: 8 }], Partner: [{ kg: 30, reps: 8 }] })
  expect(onSetComplete).toHaveBeenCalledWith(['You', 'Partner'])
})

test('taking turns, each set is logged on its own and one can be a set ahead', () => {
  render(PRESS, ['You', 'Partner'])
  press('Log set 1 for You')
  press('Log set 2 for You')
  expect(log.Partner).toEqual([])
  press('Log set 1 for Partner')
  expect(log.Partner).toEqual([{ kg: 30, reps: 8 }])
})
