import { StyleSheet } from 'react-native'
import { C } from './constants/colors'

export const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  loginBox: { flex: 1, justifyContent: 'center', padding: 32 },
  logoText: { color: C.cy, fontSize: 32, fontWeight: '800', letterSpacing: 4, textAlign: 'center' },
  logoSub: { color: C.td, fontSize: 10, letterSpacing: 3, textAlign: 'center', marginTop: 4 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: C.b, paddingTop: 50 },
  headerTitle: { color: C.cy, fontSize: 18, fontWeight: '800', letterSpacing: 2 },
  label: { color: C.td, fontSize: 12, fontWeight: '500', marginBottom: 4 },
  input: { backgroundColor: C.s2, borderWidth: 1, borderColor: C.b, borderRadius: 8, padding: 12, color: C.wh, fontSize: 14, marginBottom: 14 },
  error: { color: C.rd, fontSize: 12, textAlign: 'center', marginBottom: 10 },
  btnPrimary: { backgroundColor: C.cy, borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 10 },
  btnPrimaryText: { color: '#000', fontSize: 16, fontWeight: '700' },
  statCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 14, alignItems: 'center' },
  ticketCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 14, marginBottom: 10, borderLeftWidth: 3 },
  ticketMachine: { color: C.wh, fontSize: 15, fontWeight: '700' },
  ticketDesc: { color: C.td, fontSize: 12, marginTop: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  detailCard: { backgroundColor: C.s1, borderWidth: 1, borderColor: C.b, borderRadius: 10, padding: 16, marginBottom: 12 },
  detailTitle: { color: C.wh, fontSize: 20, fontWeight: '700' },
  btnAction: { borderRadius: 10, padding: 16, alignItems: 'center' },
  btnActionText: { color: '#fff', fontSize: 16, fontWeight: '700' },
})
