import React, { useState } from 'react'
import { View, Text, TouchableOpacity, Alert } from 'react-native'
import { C } from '../constants/colors'

export function VoiceRecorder({ onRecorded }: { onRecorded: (uri: string) => void }) {
  const [isRecording, setIsRecording] = useState(false)
  const [recordingUri, setRecordingUri] = useState<string | null>(null)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const mediaRecorderRef = React.useRef<any>(null)
  const chunksRef = React.useRef<Blob[]>([])
  const timerRef = React.useRef<any>(null)
  const audioRef = React.useRef<HTMLAudioElement | null>(null)

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder
      chunksRef.current = []

      mediaRecorder.ondataavailable = (e: any) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const url = URL.createObjectURL(blob)
        setRecordingUri(url)
        onRecorded(url)
        stream.getTracks().forEach(track => track.stop())
      }

      mediaRecorder.start()
      setIsRecording(true)
      setDuration(0)
      timerRef.current = setInterval(() => setDuration(d => d + 1), 1000)
    } catch (e) {
      Alert.alert('Erreur', 'Impossible d\'accéder au microphone. Vérifiez les permissions.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    clearInterval(timerRef.current)
    setIsRecording(false)
  }

  const playRecording = () => {
    if (!recordingUri) return
    if (playing && audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      setPlaying(false)
      return
    }
    const audio = new Audio(recordingUri)
    audioRef.current = audio
    setPlaying(true)
    audio.onended = () => setPlaying(false)
    audio.play()
  }

  const deleteRecording = () => {
    setRecordingUri(null)
    setDuration(0)
    onRecorded('')
  }

  const formatTime = (sec: number) => `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}`

  return (
    <View style={{ backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 16, marginBottom: 14 }}>
      {!recordingUri ? (
        <View style={{ alignItems: 'center' }}>
          {isRecording ? (
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.rd + '30', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                <View style={{ width: 24, height: 24, borderRadius: 4, backgroundColor: C.rd }} />
              </View>
              <Text style={{ color: C.rd, fontSize: 20, fontWeight: '700', marginBottom: 4 }}>{formatTime(duration)}</Text>
              <Text style={{ color: C.td, fontSize: 11, marginBottom: 12 }}>Enregistrement en cours...</Text>
              <TouchableOpacity onPress={stopRecording} style={{ backgroundColor: C.rd, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 8 }}>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>⏹️ Arrêter</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ alignItems: 'center' }}>
              <TouchableOpacity onPress={startRecording} style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.cy + '20', alignItems: 'center', justifyContent: 'center', marginBottom: 8, borderWidth: 2, borderColor: C.cy }}>
                <Text style={{ fontSize: 24 }}>🎙️</Text>
              </TouchableOpacity>
              <Text style={{ color: C.td, fontSize: 11 }}>Appuyer pour enregistrer</Text>
            </View>
          )}
        </View>
      ) : (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TouchableOpacity onPress={playRecording} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: playing ? C.am + '20' : C.gn + '20', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 20 }}>{playing ? '⏸️' : '▶️'}</Text>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.wh, fontSize: 13, fontWeight: '600' }}>Message vocal enregistré</Text>
              <Text style={{ color: C.td, fontSize: 11 }}>Durée : {formatTime(duration)}</Text>
            </View>
            <TouchableOpacity onPress={deleteRecording} style={{ padding: 8 }}>
              <Text style={{ color: C.rd, fontSize: 18 }}>🗑️</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  )
}
// ============================================
// AUDIO PLAYER COMPONENT
