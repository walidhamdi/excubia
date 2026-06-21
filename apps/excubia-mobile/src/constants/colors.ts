export const C = {
  bg: '#050a12', s1: '#0c1322', s2: '#131d33', b: '#1c2e50',
  cy: '#00e5ff', gn: '#10b981', rd: '#ef4444', am: '#f59e0b',
  pu: '#8b5cf6', wh: '#f1f5f9', t: '#cbd5e1', td: '#4a5e80'
}

export const priorityColor: Record<string, string> = { LOW: C.td, MEDIUM: C.am, HIGH: '#f97316', CRITICAL: C.rd }

export const statusColor: Record<string, string> = { OPEN: C.am, ASSIGNED: '#3b82f6', IN_PROGRESS: C.pu, RESOLVED: '#06b6d4', VERIFIED: C.gn, CLOSED: C.td, REOPENED: C.rd }
