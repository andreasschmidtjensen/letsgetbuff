import { closestCenter, type CollisionDetection } from '@dnd-kit/core'

/**
 * Drop where the finger is. closestCenter compares the dragged row's middle,
 * which for the tall open exercise sits far below the handle being held, so it
 * would land several places too low. Keyboard sorting has no pointer and keeps
 * closestCenter.
 */
export const underFinger: CollisionDetection = args => {
  const y = args.pointerCoordinates?.y
  if (y === undefined) return closestCenter(args)
  const hits = args.droppableContainers.flatMap(c => {
    const rect = args.droppableRects.get(c.id)
    if (!rect) return []
    const distance = Math.max(rect.top - y, y - rect.bottom, 0)
    return [{ id: c.id, data: { droppableContainer: c, value: distance } }]
  })
  return hits.sort((a, b) => a.data.value - b.data.value)
}
