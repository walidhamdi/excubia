import { API } from '../../config'

/**
 * Wake a machine that is in sleep mode. Mirrors the original inline fetch
 * from App.tsx exactly: method `POST`, JSON body `{ method: 'TECH_MOBILE', userId }`.
 */
export async function wakeMachine(machineId: string, token: string, userId: string | undefined): Promise<void> {
  await fetch(`${API}/machines/${machineId}/wake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ method: 'TECH_MOBILE', userId }),
  })
}

/**
 * Extend the current sleep window by `additionalMinutes`. Mirrors the original
 * inline fetch exactly.
 */
export async function extendMachineSleep(
  machineId: string,
  additionalMinutes: number,
  token: string,
  userId: string | undefined,
): Promise<void> {
  await fetch(`${API}/machines/${machineId}/wake-extend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ additionalMinutes, userId }),
  })
}
