import type { ReactNode } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { DragIcon } from './icons'

/** One draggable list row. Only the handle drags, so the rest stays tappable. */
export default function SortableItem({ id, name, className, disabled, children }: {
  id: string; name: string; className?: string; disabled?: boolean; children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled })
  return (
    <li
      ref={setNodeRef}
      data-exercise={id}
      className={`${className ?? ''}${isDragging ? ' m-dragging' : ''}`}
      // Translate, not Transform: rows differ in height, and Transform would
      // stretch the open exercise to the size of the row it passes.
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {!disabled && (
        <button ref={setActivatorNodeRef} className="m-handle" {...attributes} {...listeners} aria-label={`Move ${name}`}>
          <DragIcon />
        </button>
      )}
      {children}
    </li>
  )
}
