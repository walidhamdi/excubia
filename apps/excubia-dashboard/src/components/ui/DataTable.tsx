import { useMemo, useState, type ReactNode } from 'react'
import { C } from '../../constants/colors'
import { Btn } from './Btn'
import { EmptyState } from './EmptyState'

export type Column<T> = {
  /** Clé technique — sert au tri et à l'identification de la colonne. */
  key: string
  label: string
  /** Rendu de la cellule. Sans lui, la valeur brute de `sortValue` est affichée. */
  render?: (row: T) => ReactNode
  /**
   * Valeur utilisée pour trier. Absente = colonne non triable : une colonne
   * d'icônes ou de badges composites n'a pas d'ordre naturel, et proposer un
   * tri qui ne trie rien est pire que ne rien proposer.
   */
  sortValue?: (row: T) => string | number
  width?: string
}

type Props<T> = {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  /** Ouvre le panneau de configuration de la ligne. */
  onConfig: (row: T) => void
  configLabel?: string
  /**
   * Actions supplémentaires à droite de « Config ».
   *
   * Optionnel : les quatre tables gardent l'action unique qui fait leur
   * cohérence, et seule celle qui a besoin d'un geste de plus (supprimer un
   * boîtier) en ajoute un — sans imposer une colonne d'icônes à tout le monde.
   */
  rowActions?: (row: T) => ReactNode
  /** Champs balayés par la recherche libre. */
  searchValues?: (row: T) => string[]
  pageSize?: number
  emptyIcon?: string
  emptyText?: string
  loading?: boolean
}

const PAGE_SIZES = [10, 25, 50]

/**
 * Table paginée, réutilisée par les quatre entités (machines, tickets,
 * personnel, boîtiers).
 *
 * Pagination et tri sont **côté client** : aucun endpoint n'expose de
 * pagination serveur aujourd'hui, et en simuler une reviendrait à charger
 * quand même tout le jeu de données. Le jour où le backend paginera, seul ce
 * composant changera — les pages qui l'utilisent ne connaissent que `rows`.
 *
 * Chaque ligne porte une action « Config » : c'est le point d'entrée unique
 * vers le détail, plutôt qu'une colonne d'icônes différente par entité.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onConfig,
  configLabel = '⚙️ Config',
  rowActions,
  searchValues,
  pageSize: initialPageSize = 25,
  emptyIcon = '📋',
  emptyText = 'Aucun élément.',
  loading = false,
}: Props<T>) {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(initialPageSize)
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortAsc, setSortAsc] = useState(true)
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    if (!query.trim() || !searchValues) return rows
    const needle = query.trim().toLowerCase()
    return rows.filter(r =>
      searchValues(r).some(v => (v ?? '').toLowerCase().includes(needle)),
    )
  }, [rows, query, searchValues])

  const sorted = useMemo(() => {
    const col = columns.find(c => c.key === sortKey)
    if (!col?.sortValue) return filtered
    // Copie avant tri : muter le tableau de props ferait diverger l'ordre
    // affiché de celui détenu par la page parente.
    return [...filtered].sort((a, b) => {
      const av = col.sortValue!(a)
      const bv = col.sortValue!(b)
      if (av === bv) return 0
      return (av < bv ? -1 : 1) * (sortAsc ? 1 : -1)
    })
  }, [filtered, columns, sortKey, sortAsc])

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize))
  // La page courante peut dépasser après un filtrage : on la borne au lieu
  // d'afficher une page vide.
  const safePage = Math.min(page, pageCount - 1)
  const visible = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize)

  const toggleSort = (col: Column<T>) => {
    if (!col.sortValue) return
    if (sortKey === col.key) setSortAsc(a => !a)
    else { setSortKey(col.key); setSortAsc(true) }
  }

  const th: React.CSSProperties = {
    textAlign: 'left', padding: '10px 12px', fontSize: 11, letterSpacing: 0.6,
    color: C.td, fontWeight: 700, borderBottom: `1px solid ${C.b}`, whiteSpace: 'nowrap',
  }
  const td: React.CSSProperties = {
    padding: '10px 12px', fontSize: 13, color: C.t, borderBottom: `1px solid ${C.b}33`,
    verticalAlign: 'middle',
  }

  return (
    <div>
      {searchValues && (
        <div style={{ marginBottom: 12 }}>
          <input
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(0) }}
            placeholder="🔍 Rechercher…"
            style={{
              width: '100%', maxWidth: 340, background: C.s2, border: `1px solid ${C.b}`,
              borderRadius: 8, padding: '8px 12px', color: C.wh, fontSize: 13, outline: 'none',
            }}
          />
        </div>
      )}

      {loading && <div style={{ color: C.td, fontSize: 13, padding: 12 }}>Chargement…</div>}

      {!loading && sorted.length === 0 && <EmptyState icon={emptyIcon} text={emptyText} />}

      {!loading && sorted.length > 0 && (
        <div style={{ overflowX: 'auto', border: `1px solid ${C.b}`, borderRadius: 12, background: 'rgba(12,19,34,0.6)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {columns.map(col => (
                  <th
                    key={col.key}
                    style={{ ...th, width: col.width, cursor: col.sortValue ? 'pointer' : 'default' }}
                    onClick={() => toggleSort(col)}
                  >
                    {col.label}
                    {col.sortValue && sortKey === col.key && (
                      <span style={{ color: C.cy, marginLeft: 4 }}>{sortAsc ? '▲' : '▼'}</span>
                    )}
                  </th>
                ))}
                <th style={{ ...th, width: rowActions ? 170 : 120, textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(row => (
                <tr key={rowKey(row)}>
                  {columns.map(col => (
                    <td key={col.key} style={td}>
                      {col.render ? col.render(row) : String(col.sortValue?.(row) ?? '')}
                    </td>
                  ))}
                  <td style={{ ...td, textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                      <Btn onClick={() => onConfig(row)} color={C.cy} variant="outline" size="sm">
                        {configLabel}
                      </Btn>
                      {rowActions?.(row)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && sorted.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ color: C.td, fontSize: 12 }}>
            {sorted.length} élément(s) — page {safePage + 1} / {pageCount}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select
              value={pageSize}
              onChange={e => { setPageSize(Number(e.target.value)); setPage(0) }}
              style={{ background: C.s2, border: `1px solid ${C.b}`, color: C.t, borderRadius: 6, padding: '5px 8px', fontSize: 12 }}
            >
              {PAGE_SIZES.map(s => <option key={s} value={s}>{s} / page</option>)}
            </select>
            <Btn onClick={() => setPage(p => Math.max(0, p - 1))} color={C.td} variant="outline" size="sm" disabled={safePage === 0}>‹</Btn>
            <Btn onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))} color={C.td} variant="outline" size="sm" disabled={safePage >= pageCount - 1}>›</Btn>
          </div>
        </div>
      )}
    </div>
  )
}
