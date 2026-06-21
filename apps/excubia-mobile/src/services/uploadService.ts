import { API } from '../../config'
import { base64FromUri } from '../utils/base64FromUri'

/**
 * Upload a local photo (file URI) to MinIO via the backend's `/upload/photo`
 * endpoint. Returns the URL or an empty string on failure (preserving the
 * original silent-fallback behavior from App.tsx).
 */
export async function uploadPhoto(uri: string, filename: string, token: string): Promise<string> {
  try {
    const base64 = await base64FromUri(uri)
    const result = await fetch(`${API}/upload/photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ base64, filename }),
    }).then(r => r.json())
    const url = result.url || ''
    console.log('Photo uploaded:', url)
    return url
  } catch (e) {
    console.log('Photo upload error:', e)
    return ''
  }
}

/**
 * Upload a local audio (file URI) to MinIO via the backend's `/upload/audio`
 * endpoint. Same fallback semantics as uploadPhoto.
 */
export async function uploadAudio(uri: string, filename: string, token: string): Promise<string> {
  try {
    const base64 = await base64FromUri(uri)
    const result = await fetch(`${API}/upload/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ base64, filename }),
    }).then(r => r.json())
    const url = result.url || ''
    console.log('Audio uploaded:', url)
    return url
  } catch (e) {
    console.log('Audio upload error:', e)
    return ''
  }
}
