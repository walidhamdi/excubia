/**
 * Centralized runtime configuration for the Excubia mobile app.
 *
 * Expo exposes env vars prefixed `EXPO_PUBLIC_` at runtime (inlined at bundle
 * time). Define them in `.env` (git-ignored) or in the Expo build config.
 *
 * Phase 0 keeps the historical defaults so the app runs unchanged when no
 * `.env` is provided. Phase 1+ will tighten this.
 */
export const API = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';
