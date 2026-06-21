import React from 'react'
import { C } from '../../constants/colors'

export const SectionHeader = ({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, minHeight: 20 }}>
    <div>
      <h2 style={{ color: C.wh, fontSize: 20, fontWeight: 700 }}>{title}</h2>
      {subtitle && <p style={{ color: C.td, fontSize: 13, marginTop: 2 }}>{subtitle}</p>}
    </div>
    {action}
  </div>
)
