import { API } from '../config'

export const api = {
  get: async (path: string) => {
    const r = await fetch(`${API}${path}`);
    const data = await r.json();
    // Patcher les URLs localhost vers l'IP du serveur pour accessibilité
    const serverHost = API.replace('http://', '').replace(':3001', '')
    const patchUrls = (obj: any) => {
      if (Array.isArray(obj)) {
        obj.forEach(patchUrls)
      } else if (obj && typeof obj === 'object') {
        if (Array.isArray(obj.reportImages)) {
          obj.reportImages = obj.reportImages.map((p: string) => typeof p === 'string' ? p.replace('localhost:9000', `${serverHost}:9000`) : p)
        }
        if (typeof obj.reportAudio === 'string') {
          obj.reportAudio = obj.reportAudio.replace('localhost:9000', `${serverHost}:9000`)
        }
        Object.values(obj).forEach(patchUrls)
      }
    }
    patchUrls(data)
    return data
  },
  post: async (path: string, data: any) => { const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); return r.json() },
  put: async (path: string, data: any) => { const r = await fetch(`${API}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); return r.json() },
  del: async (path: string) => { const r = await fetch(`${API}${path}`, { method: 'DELETE' }); return r.json() },
}
