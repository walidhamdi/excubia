import React from 'react'

export const Card = ({ children, style, onClick, glow, className }: { children: React.ReactNode; style?: React.CSSProperties; onClick?: () => void; glow?: string; className?: string }) => (
  <div onClick={onClick} className={`glass ${glow ? `glow-${glow}` : ''} ${className || ''}`}
    style={{ background: 'rgba(12,19,34,0.6)', backdropFilter: 'blur(12px)', border: `1px solid rgba(0,229,255,0.08)`, borderRadius: 14, padding: 20, transition: 'all 0.3s', cursor: onClick ? 'pointer' : 'default', animation: 'slideIn 0.4s ease-out', ...style }}
    onMouseEnter={onClick ? (e) => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(0,229,255,0.25)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(-3px)'; (e.currentTarget as HTMLElement).style.boxShadow = '0 8px 25px rgba(0,0,0,0.3)' } : undefined}
    onMouseLeave={onClick ? (e) => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(0,229,255,0.08)'; (e.currentTarget as HTMLElement).style.transform = 'translateY(0)'; (e.currentTarget as HTMLElement).style.boxShadow = 'none' } : undefined}>
    {children}
  </div>
)
