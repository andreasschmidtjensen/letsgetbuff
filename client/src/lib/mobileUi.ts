import { useSyncExternalStore } from 'react'

/**
 * Which devices get the phone layout: narrow screens, plus a phone turned
 * sideways mid-session (wide, but short and touch-driven). E-ink keeps its own
 * layout, so the `data-mobile` attribute that carries the phone palette is never
 * set together with `data-theme="eink"`.
 */
const QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)'

// jsdom has no matchMedia; without it the app renders the wide layout.
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null

export function syncMobileAttr(): void {
  const root = document.documentElement
  const on = Boolean(mq?.matches) && root.getAttribute('data-theme') !== 'eink'
  root.toggleAttribute('data-mobile', on)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', on ? '#ffffff' : '#0f0f0f')
}

mq?.addEventListener('change', syncMobileAttr)

function subscribe(cb: () => void): () => void {
  mq?.addEventListener('change', cb)
  return () => mq?.removeEventListener('change', cb)
}

/** True on a phone-sized screen, whatever the theme. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(mq?.matches), () => false)
}
