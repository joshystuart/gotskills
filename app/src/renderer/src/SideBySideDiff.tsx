import { useMemo, useState, type JSX } from 'react'
import { diffRows, type DiffCell, type DiffRow } from './diff'

const CONTEXT_ROWS = 3

interface RowGroup {
  start: number
  folded: boolean
  rows: DiffRow[]
}

function groupRows(rows: DiffRow[]): RowGroup[] {
  const shown = new Set<number>()
  rows.forEach((row, index) => {
    if (!row.changed) return
    for (let near = index - CONTEXT_ROWS; near <= index + CONTEXT_ROWS; near++) shown.add(near)
  })
  const groups: RowGroup[] = []
  rows.forEach((row, index) => {
    const folded = !shown.has(index)
    if (groups.at(-1)?.folded !== folded) groups.push({ start: index, folded, rows: [] })
    groups[groups.length - 1].rows.push(row)
  })
  return groups
}

function Line({
  cell,
  changed,
  side,
}: {
  cell: DiffCell | null
  changed: boolean
  side: 'removed' | 'added'
}): JSX.Element {
  if (cell === null) return <div className="diff-line diff-line-none" />
  return (
    <div className={`diff-line${changed ? ` diff-line-${side}` : ''}`}>
      <span className="diff-line-number">{cell.number}</span>
      <span className="diff-line-text">
        {cell.spans.map((span, index) =>
          span.kind === 'same' ? span.text : <mark key={index}>{span.text}</mark>
        )}
      </span>
    </div>
  )
}

/** Two versions of a text file next to each other, with long unchanged stretches folded. */
export function SideBySideDiff({ before, after }: { before: string; after: string }): JSX.Element {
  const groups = useMemo(() => groupRows(diffRows(before, after)), [before, after])
  const [unfolded, setUnfolded] = useState<ReadonlySet<number>>(new Set())
  return (
    <div className="diff">
      <div className="diff-row diff-head">
        <span>Installed</span>
        <span>Latest</span>
      </div>
      {groups.map(({ start, folded, rows }) =>
        folded && !unfolded.has(start) ? (
          <button
            key={start}
            type="button"
            className="diff-fold"
            onClick={() => setUnfolded(new Set([...unfolded, start]))}
          >
            Show {rows.length} unchanged {rows.length === 1 ? 'line' : 'lines'}
          </button>
        ) : (
          rows.map((row, index) => (
            <div className="diff-row" key={start + index}>
              <Line cell={row.left} changed={row.changed} side="removed" />
              <Line cell={row.right} changed={row.changed} side="added" />
            </div>
          ))
        )
      )}
    </div>
  )
}
