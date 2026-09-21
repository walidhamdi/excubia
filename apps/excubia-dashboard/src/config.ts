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

/**
 * Notifications temps réel (cloche + panneau). COUPÉES.
 *
 * Elles étaient devenues du bruit pur : la sonde de découverte réémet
 * « Jetson hors ligne » toutes les 30 s pour chaque boîtier muet, sans mémoire
 * de l'avoir déjà signalé. Le panneau se remplissait jusqu'à noyer tout le
 * reste — et une notification qu'on apprend à ignorer est pire qu'aucune.
 *
 * Ce qui reste : la présence hors ligne, lisible dans la Flotte et sur la
 * machine. On retire l'alerte, pas l'information.
 *
 * Pour rallumer : passer cette constante à `true` ET
 * `NOTIFICATIONS_ENABLED=true` côté serveur (les deux moitiés se répondent).
 * Rien n'a été supprimé — tout est gardé derrière ce drapeau, marqué
 * `NOTIF-DISABLED` pour être retrouvable.
 *
 * TODO(notifications) : avant de rallumer tel quel, ne notifier que ce qui
 * mérite d'interrompre quelqu'un — un ordre CRITICAL, pas un boîtier muet.
 */
export const NOTIFICATIONS_ENABLED = false
