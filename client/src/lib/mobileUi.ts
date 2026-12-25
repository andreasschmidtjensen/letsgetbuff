import { useSyncExternalStore } from 'react'

/**
 * The phone layout is opt-in, per device: Settings switches it on, and Settings
 * or the phone menu switches it off. `?phone=0` / `?phone=1` in the URL does the
 * same, so a broken screen can never trap you. A display preference only — it
 * never reaches the server, and both layouts log to the same data.
 *
 * Which screens it then applies to: narrow ones, plus a phone turned
 * sideways mid-session (wide, but short and touch-driven). E-ink keeps its own
 * layout, so the `data-mobile` attribute that carries the phone palette is never
 * set together with `data-theme="eink"`.
 */
const QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)'

// jsdom has no matchMedia; without it the app renders the wide layout.
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null

export const PHONE_LAYOUT_KEY = 'letsgetbuff-phone-layout'

export function getPhoneLayout(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('phone')
    if (param === '0' || param === '1') localStorage.setItem(PHONE_LAYOUT_KEY, param)
    return localStorage.getItem(PHONE_LAYOUT_KEY) === '1'
  } catch {
    return false // storage blocked: stay on the classic layout
  }
}

let enabled = getPhoneLayout()
const listeners = new Set<() => void>()

export function syncMobileAttr(): void {
  const root = document.documentElement
  const on = enabled && Boolean(mq?.matches) && root.getAttribute('data-theme') !== 'eink'
  root.toggleAttribute('data-mobile', on)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', on ? '#ffffff' : '#0f0f0f')
}

function changed(): void {
  syncMobileAttr()
  listeners.forEach(l => l())
}

mq?.addEventListener('change', changed)

export function setPhoneLayout(on: boolean): void {
  enabled = on
  try {
    localStorage.setItem(PHONE_LAYOUT_KEY, on ? '1' : '0')
    // A leftover ?phone= would undo this choice on the next reload.
    const url = new URL(window.location.href)
    if (url.searchParams.has('phone')) {
      url.searchParams.delete('phone')
      window.history.replaceState(null, '', url)
    }
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  changed()
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

/** The setting itself, whatever the screen size. */
export function usePhoneLayoutSetting(): boolean {
  return useSyncExternalStore(subscribe, () => enabled, () => false)
}

/** Switched on, and this screen is phone-sized. The theme is the caller's check. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => enabled && Boolean(mq?.matches), () => false)
}
