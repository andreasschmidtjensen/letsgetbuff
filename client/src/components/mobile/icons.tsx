const base = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 3, 'aria-hidden': true } as const

export const CheckIcon = () => <svg {...base}><path d="M5 12.5l5 5L19 7" /></svg>
export const PlayIcon = () => <svg {...base} fill="currentColor" strokeWidth={0}><path d="M8 5v14l11-7z" /></svg>
export const BackIcon = () => <svg {...base} strokeWidth={2.5}><path d="M15 5l-7 7 7 7" /></svg>
export const DragIcon = () => (
  <svg {...base} strokeWidth={2.5} strokeLinecap="round"><path d="M5 9h14M5 15h14" /></svg>
)
