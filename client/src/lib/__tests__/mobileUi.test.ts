import { test, expect, beforeEach } from 'vitest'
import { getPhoneLayout, setPhoneLayout, PHONE_LAYOUT_KEY } from '../mobileUi'

beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/') })

test('the phone layout is off until switched on, and can be switched off again', () => {
  expect(getPhoneLayout()).toBe(false)
  setPhoneLayout(true)
  expect(getPhoneLayout()).toBe(true)
  setPhoneLayout(false)
  expect(getPhoneLayout()).toBe(false)
})

test('?phone=0 gets you out and sticks', () => {
  localStorage.setItem(PHONE_LAYOUT_KEY, '1')
  window.history.replaceState(null, '', '/?phone=0')
  expect(getPhoneLayout()).toBe(false)
  window.history.replaceState(null, '', '/')
  expect(getPhoneLayout()).toBe(false)
})

test('the setting wins over a leftover URL parameter', () => {
  window.history.replaceState(null, '', '/?phone=1')
  expect(getPhoneLayout()).toBe(true)
  setPhoneLayout(false)
  expect(getPhoneLayout()).toBe(false)
})
