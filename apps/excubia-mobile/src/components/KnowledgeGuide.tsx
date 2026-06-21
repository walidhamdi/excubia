import { useState, useEffect } from 'react'
import { View, Text, ScrollView, TouchableOpacity } from 'react-native'
import { API } from '../../config'
import { C } from '../constants/colors'

export function KnowledgeGuide({ errorCode, token }: { errorCode: string; token: string }) {
  const [knowledge, setKnowledge] = useState<any>(null)
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const data = await fetch(`${API}/knowledge`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json())
        const match = data.find((k: any) => k.errorCode === errorCode)
        setKnowledge(match)
      } catch {}
      setLoading(false)
    }
    load()
  }, [errorCode])

  if (loading) return null
  if (!knowledge) return null

  return (
    <TouchableOpacity onPress={() => setExpanded(!expanded)}
      style={{ backgroundColor: '#10b98115', borderWidth: 1, borderColor: '#10b98130', borderRadius: 10, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 18 }}>📚</Text>
          <View>
            <Text style={{ color: C.gn, fontSize: 13, fontWeight: '700' }}>Guide disponible — #{errorCode}</Text>
            <Text style={{ color: C.td, fontSize: 11 }}>{knowledge.occurrences || 0} occurrence{knowledge.occurrences > 1 ? 's' : ''} précédente{knowledge.occurrences > 1 ? 's' : ''}</Text>
          </View>
        </View>
        <Text style={{ color: C.td, fontSize: 14 }}>{expanded ? '▲' : '▼'}</Text>
      </View>

      {expanded && (
        <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#10b98120' }}>
          {/* Titre */}
          <Text style={{ color: C.wh, fontSize: 14, fontWeight: '700', marginBottom: 8 }}>{knowledge.title}</Text>

          {/* Symptômes */}
          {knowledge.symptoms && knowledge.symptoms.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.am, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>🔍 SYMPTÔMES</Text>
              {knowledge.symptoms.map((s: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {s}</Text>
              ))}
            </View>
          )}

          {/* Causes */}
          {knowledge.causes && knowledge.causes.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: '#f97316', fontSize: 11, fontWeight: '600', marginBottom: 4 }}>⚠️ CAUSES PROBABLES</Text>
              {knowledge.causes.map((c: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {c}</Text>
              ))}
            </View>
          )}

          {/* Solutions */}
          {knowledge.solutions && knowledge.solutions.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.gn, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>✅ SOLUTIONS</Text>
              {knowledge.solutions.map((s: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>{i + 1}. {s}</Text>
              ))}
            </View>
          )}

          {/* Pièces nécessaires */}
          {knowledge.partsNeeded && knowledge.partsNeeded.length > 0 && (
            <View style={{ marginBottom: 10 }}>
              <Text style={{ color: C.cy, fontSize: 11, fontWeight: '600', marginBottom: 4 }}>🔧 PIÈCES NÉCESSAIRES</Text>
              {knowledge.partsNeeded.map((p: string, i: number) => (
                <Text key={i} style={{ color: C.t, fontSize: 12, marginLeft: 8 }}>• {p}</Text>
              ))}
            </View>
          )}

          {/* Temps moyen */}
          {knowledge.avgRepairTime && (
            <View style={{ backgroundColor: C.s2, borderRadius: 8, padding: 10, marginTop: 4 }}>
              <Text style={{ color: C.cy, fontSize: 12, fontWeight: '600' }}>⏱️ Temps moyen de réparation : {knowledge.avgRepairTime}</Text>
            </View>
          )}

          </View>
      )}
    </TouchableOpacity>
  )
}

// Wrapper qui affiche toujours l'historique, même sans knowledge
// ============================================
// PREVIOUS INTERVENTIONS
