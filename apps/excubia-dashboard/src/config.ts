/**
 * Centralized runtime configuration for the Excubia dashboard.
 *
 * Values come from Vite's `import.meta.env` and are inlined at build time.
 * Anything used at runtime must be prefixed `VITE_` in `.env` / `.env.example`.
 *
 * Phase 0 keeps the historical defaults so the app runs unchanged when no
 * `.env` is provided. Phase 1+ will tighten this (no defaults for secrets).
 */
export const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';
