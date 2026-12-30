// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin adapter over TanStack Table v9. Pages describe columns with our own DataColumn
// type, so the table library can be swapped without touching them (plan section 8).
// Filtering, sorting and paging happen on the server; this only renders rows.
import { useMemo, type ReactNode } from 'react'
import { tableFeatures, useTable, type ColumnDef, type RowData } from '@tanstack/react-table'
import { cx } from '../lib/cx.ts'
import styles from './DataTable.module.css'

const features = tableFeatures({})

export interface DataColumn<T> {
  id: string
  header: string
  cell: (row: T) => ReactNode
  /** Numbers align to the end. */
  align?: 'start' | 'end'
  /** Low-priority columns are hidden on narrow screens. */
  priority?: 'high' | 'low'
}

export function DataTable<T extends RowData>({
  columns,
  rows,
  getRowId,
  caption,
  empty,
}: {
  columns: readonly DataColumn<T>[]
  rows: readonly T[]
  getRowId: (row: T) => string
  /** Describes the table for screen readers; shown visually hidden. */
  caption: string
  empty?: ReactNode
}) {
  const defs = useMemo(
    () =>
      columns.map((column): ColumnDef<typeof features, T> => ({
        id: column.id,
        header: column.header,
        cell: (context) => column.cell(context.row.original),
      })),
    [columns],
  )
  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns])
  const table = useTable({
    features,
    columns: defs,
    data: rows,
    getRowId: (row) => getRowId(row),
  })

  const cellClass = (id: string) => {
    const column = byId.get(id)
    return cx(column?.align === 'end' && styles.end, column?.priority === 'low' && styles.low)
  }

  return (
    // Focusable so keyboard users can scroll a wide table. A group, not a region
    // landmark: the card around it is often already a landmark with the same name.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className={styles.scroll} role="group" aria-label={caption} tabIndex={0}>
      <table className={styles.table}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id} scope="col" className={cellClass(header.column.id)}>
                  {header.isPlaceholder ? null : byId.get(header.column.id)?.header}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getAllCells().map((cell) => (
                <td key={cell.id} className={cellClass(cell.column.id)}>
                  {/* Called directly, not as a component: a cell function made on each
                      render would otherwise remount its contents and lose focus. */}
                  {byId.get(cell.column.id)?.cell(row.original)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && empty ? <div className={styles.empty}>{empty}</div> : null}
    </div>
  )
}
