import React from 'react'
import { C } from '../../constants/colors'

export const Btn = ({ children, onClick, color = C.cy, variant = 'filled', size = 'md', disabled }: {
  children: React.ReactNode; onClick: () => void; color?: string; variant?: 'filled' | 'outline' | 'ghost'; size?: 'sm' | 'md'; disabled?: boolean
}) => (
  <button onClick={onClick} disabled={disabled} style={{
    padding: size === 'sm' ? '4px 10px' : '8px 16px', fontSize: size === 'sm' ? 11 : 13,
    fontWeight: 600, borderRadius: 6, cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
    border: variant === 'outline' ? `1px solid ${color}` : 'none',
    background: variant === 'filled' ? color : 'transparent', color: variant === 'filled' ? '#fff' : color,
    opacity: disabled ? 0.5 : 1, transition: 'all 0.2s',
  }}>{children}</button>
)
