/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach } from 'vitest'
import {
  acquireModalBodyLock,
  reconcileModalBodyLockWithDom,
  releaseModalBodyLock,
} from './modalBodyLock.ts'

describe('modalBodyLock', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    document.body.removeAttribute('style')
    document.documentElement.removeAttribute('style')
    document.documentElement.removeAttribute('data-app-modal-scroll-lock')
    window.scrollTo(0, 120)
  })

  it('pins body with position fixed and restores scrollY on release (IB-85)', () => {
    acquireModalBodyLock()
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.top).toBe('-120px')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(true)

    releaseModalBodyLock()
    expect(document.body.style.position).toBe('')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(false)
    expect(window.scrollY).toBe(120)
  })

  it('keeps pin until the outermost nested release', () => {
    acquireModalBodyLock()
    acquireModalBodyLock()
    releaseModalBodyLock()
    expect(document.body.style.position).toBe('fixed')
    releaseModalBodyLock()
    expect(document.body.style.position).toBe('')
  })

  it('reconcileModalBodyLockWithDom clears lock when overlay node is gone', () => {
    acquireModalBodyLock()
    reconcileModalBodyLockWithDom()
    expect(document.body.style.position).toBe('')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(false)
  })

  it('reconcileModalBodyLockWithDom clears orphan body pin when lockCount is already zero', () => {
    document.body.style.position = 'fixed'
    document.body.style.top = '-40px'
    document.documentElement.setAttribute('data-app-modal-scroll-lock', '')
    reconcileModalBodyLockWithDom()
    expect(document.body.style.position).toBe('')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(false)
  })

  it('preserves the scroll lock while dashboard navigation is open', () => {
    document.body.style.right = '3px'
    const nav = document.createElement('div')
    nav.setAttribute('data-dashboard-nav-overlay', '')
    document.body.appendChild(nav)
    acquireModalBodyLock()

    reconcileModalBodyLockWithDom()
    expect(document.body.style.position).toBe('fixed')
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(true)

    nav.remove()
    reconcileModalBodyLockWithDom()
    expect(document.body.style.position).toBe('')
    expect(document.body.style.right).toBe('3px')
    expect(document.documentElement.hasAttribute('data-app-modal-scroll-lock')).toBe(false)
  })
})