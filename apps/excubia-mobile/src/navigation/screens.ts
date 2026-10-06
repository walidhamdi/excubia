/**
 * Mobile-app screen registry.
 *
 * The app uses a `useState`-based screen selector — by design. Migrating to a
 * proper navigation library (e.g. React Navigation) is canonical Phase 5 work
 * and was explicitly deferred during this structural cleanup because it would
 * change behavior (URL handling, hardware back button, transitions, deep-link
 * surface). This file exists to give the in-app routing a single source of
 * truth that the future migration can target.
 */
export type ScreenName = 'login' | 'tickets' | 'ticket-detail' | 'report' | 'camera' | 'validation' | 'escalation'
