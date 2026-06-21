/**
 * Read a local URI as a base-64 string (without the `data:...;base64,` prefix).
 *
 * Preserves the exact FileReader / Blob pattern used inline in App.tsx before
 * Phase 5b-extended. Works in react-native-web today via Expo SDK 54's polyfill
 * chain; on native iOS/Android via the same chain. Migrating to
 * `expo-file-system.readAsStringAsync({ encoding: Base64 })` is canonical
 * Phase 5 work and is intentionally NOT done here (would be a behavior change).
 */
export async function base64FromUri(uri: string): Promise<string> {
  const response = await fetch(uri)
  const blob = await response.blob()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = reader.result as string
      const b64 = result.includes(',') ? result.split(',')[1] : result
      resolve(b64)
    }
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}
