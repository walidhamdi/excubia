export const C = {
  bg: '#050a12', s1: '#0c1322', s2: '#131d33', s3: '#1a2744',
  b: '#1c2e50', cy: '#00e5ff', pu: '#8b5cf6', am: '#f59e0b',
  rd: '#ef4444', gn: '#10b981', pk: '#ec4899', wh: '#f1f5f9',
  t: '#cbd5e1', td: '#4a5e80'
}

/**
 * Couvre `MachineStatus` ET `MachineStateCategory`.
 *
 * Les deux ensembles se recoupent sans se confondre : `TELEMETRY_LOSS` et
 * `SLEEP` n'existent QUE côté catégorie — ce sont les deux états qu'une
 * `Machine.status` ne peut pas exprimer, et c'est pourquoi l'écran lit
 * désormais la catégorie en priorité.
 */
export const statusColor: Record<string, string> = {
  RUNNING: C.gn, IDLE: C.am, ERROR: C.rd, OFF: C.td, MAINTENANCE: C.pu, PLANNED_STOP: '#6366f1',
  // Boîtier muet : gris-bleu volontairement terne. Ce n'est pas une panne de la
  // machine — c'est une absence d'information, et la couleur ne doit pas
  // prétendre en savoir plus que nous.
  TELEMETRY_LOSS: '#64748b',
  SLEEP: '#0ea5e9',
}

/** Libellé court affiché dans le badge. */
export const statusLabel: Record<string, string> = {
  RUNNING: 'EN MARCHE', IDLE: 'À L’ARRÊT', ERROR: 'ERREUR', OFF: 'ÉTEINTE',
  MAINTENANCE: 'MAINTENANCE', PLANNED_STOP: 'ARRÊT PLANIFIÉ',
  TELEMETRY_LOSS: 'BOÎTIER MUET', SLEEP: 'EN SOMMEIL',
}

export const priorityColor: Record<string, string> = {
  LOW: C.td, MEDIUM: C.am, HIGH: '#f97316', CRITICAL: C.rd
}

export const ticketStatusColor: Record<string, string> = {
  OPEN: C.am, ASSIGNED: '#3b82f6', IN_PROGRESS: C.pu,
  RESOLVED: '#06b6d4', VERIFIED: C.gn, CLOSED: C.td, REOPENED: C.rd
}

export const sensorIcon: Record<string, string> = {
  CURRENT: '⚡', VIBRATION: '📳', TOWER: '🚦', VISION: '📷',
  TEMPERATURE: '🌡️', FORCE: '💪', THERMAL_CAM: '🔥', SOUND: '🔊', CUSTOM: '📡'
}
