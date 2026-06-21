import { API } from '../../config'

export const api = {
  post: async (path: string, data: any, token?: string) => {
    const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) })
    return r.json()
  },
  get: async (path: string, token?: string) => {
    const r = await fetch(`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    return r.json()
  },
  put: async (path: string, data: any, token?: string) => {
    const r = await fetch(`${API}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) })
    return r.json()
  },
}
