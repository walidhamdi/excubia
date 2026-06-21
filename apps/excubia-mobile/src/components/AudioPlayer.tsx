import { useState } from 'react'
import { View, Text, TouchableOpacity, Alert } from 'react-native'
import { Audio } from 'expo-av'
import { C } from '../constants/colors'

export function AudioPlayer({ uri, label }: { uri: string; label: string }) {
  const [playing, setPlaying] = useState(false)
  const [sound, setSound] = useState<Audio.Sound | null>(null)

  const togglePlay = async () => {
    if (playing && sound) {
      await sound.stopAsync()
      setPlaying(false)
      return
    }
    try {
      const { sound: s } = await Audio.Sound.createAsync({ uri })
      setSound(s)
      setPlaying(true)
      s.setOnPlaybackStatusUpdate((status: any) => {
        if (status.didJustFinish) setPlaying(false)
      })
      await s.playAsync()
    } catch (e) {
      console.log('Audio play error:', e)
      Alert.alert('Erreur', 'Impossible de lire l\'audio')
    }
  }

  return (
    <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.s2, padding: 10, borderRadius: 8 }}>
      <TouchableOpacity onPress={togglePlay} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: playing ? C.am + '20' : C.gn + '20', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 16 }}>{playing ? '⏸️' : '▶️'}</Text>
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.wh, fontSize: 12, fontWeight: '600' }}>🎙️ {label}</Text>
        <Text style={{ color: C.td, fontSize: 10 }}>Appuyer pour {playing ? 'arrêter' : 'écouter'}</Text>
      </View>
    </View>
  )
}
