import { C } from '../../constants/colors'
import { Card } from './Card'

export const StatCard = ({ label, value, color, icon, trend, max }: { label: string; value: number | string; color: string; icon?: string; trend?: string; max?: number }) => {
  const numValue = typeof value === 'number' ? value : parseInt(String(value)) || 0
  const percentage = max ? Math.min((numValue / max) * 100, 100) : null

  return (
    <Card style={{ position: 'relative', overflow: 'hidden', borderTop: `2px solid ${color}` }}>
      <div style={{ position: 'absolute', top: -15, right: -15, fontSize: 60, opacity: 0.04 }}>{icon}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <div style={{ color: C.td, fontSize: 10, marginBottom: 8, textTransform: 'uppercase' as const, letterSpacing: 1.5, fontWeight: 600 }}>{label}</div>
          <div style={{ color, fontSize: 32, fontWeight: 800, lineHeight: 1, animation: 'countUp 0.6s ease-out' }}>{value}</div>
          {trend && <div style={{ color: trend.startsWith('+') || trend.startsWith('↑') ? C.gn : trend.startsWith('-') || trend.startsWith('↓') ? C.rd : C.td, fontSize: 11, marginTop: 8, fontWeight: 600 }}>{trend}</div>}
        </div>
        {percentage !== null ? (
          <svg width="48" height="48" viewBox="0 0 48 48" style={{ marginTop: -4 }}>
            <circle cx="24" cy="24" r="20" fill="none" stroke={C.s2} strokeWidth="4" />
            <circle cx="24" cy="24" r="20" fill="none" stroke={color} strokeWidth="4"
              strokeDasharray={`${percentage * 1.256} 999`} strokeLinecap="round"
              transform="rotate(-90 24 24)" style={{ transition: 'stroke-dasharray 1s ease-out' }} />
            <text x="24" y="24" textAnchor="middle" dominantBaseline="middle" fill={color} fontSize="10" fontWeight="700">
              {Math.round(percentage)}%
            </text>
          </svg>
        ) : (
          <div style={{ fontSize: 28, opacity: 0.4 }}>{icon}</div>
        )}
      </div>
    </Card>
  )
}
