export type DiffKind = 'same' | 'removed' | 'added'

export interface DiffItem<T> {
  kind: DiffKind
  value: T
}

export interface DiffSpan {
  kind: DiffKind
  text: string
}

export interface DiffCell {
  number: number
  spans: DiffSpan[]
}

/** One row of a side-by-side diff; a side is null when the line only exists on the other. */
export interface DiffRow {
  changed: boolean
  left: DiffCell | null
  right: DiffCell | null
}

/** Beyond this many comparisons, the differing middle is reported as fully replaced. */
const MAX_COMPARISONS = 4_000_000
const MAX_PAIRINGS = 10_000
const SIMILAR_ENOUGH = 0.4

function diffMiddle<T>(before: T[], after: T[], key: (item: T) => string): DiffItem<T>[] {
  const removed = before.map((value): DiffItem<T> => ({ kind: 'removed', value }))
  const added = after.map((value): DiffItem<T> => ({ kind: 'added', value }))
  if (before.length * after.length > MAX_COMPARISONS) return [...removed, ...added]

  const a = before.map(key)
  const b = after.map(key)
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] =
        a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const items: DiffItem<T>[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      items.push({ kind: 'same', value: after[j] })
      i++
      j++
    } else if (common[i + 1][j] >= common[i][j + 1]) items.push(removed[i++])
    else items.push(added[j++])
  }
  return [...items, ...removed.slice(i), ...added.slice(j)]
}

/** The shortest edit turning `before` into `after`; items are equal when their keys are. */
export function diffLists<T>(
  before: T[],
  after: T[],
  key: (item: T) => string = String
): DiffItem<T>[] {
  const shortest = Math.min(before.length, after.length)
  let start = 0
  while (start < shortest && key(before[start]) === key(after[start])) start++
  let end = 0
  while (end < shortest - start && key(before.at(-1 - end)!) === key(after.at(-1 - end)!)) end++
  const same = (value: T): DiffItem<T> => ({ kind: 'same', value })
  return [
    ...after.slice(0, start).map(same),
    ...diffMiddle(
      before.slice(start, before.length - end),
      after.slice(start, after.length - end),
      key
    ),
    ...after.slice(after.length - end).map(same),
  ]
}

interface WordRun {
  same: boolean
  removed: string
  added: string
}

function isShortBridge(run: WordRun): boolean {
  return run.same && !run.added.includes('\n') && run.added.trim().split(/\s+/).length <= 2
}

/** Words, with a code span, link or HTML tag kept whole so marking an edit can't split it. */
function wordsOf(text: string): string[] {
  return (
    text.match(
      /`[^`\n]*`|!?\[[^\]\n]*\]\([^)\n]*\)|<[^<>\n]+>|\s+|[\p{L}\p{N}_'’-]+|\*+|[^\p{L}\p{N}_\s]/gu
    ) ?? []
  )
}

/** Word-level diff, joining edits separated by only a word or two so prose stays readable. */
export function diffWords(before: string, after: string): DiffSpan[] {
  const runs: WordRun[] = []
  for (const { kind, value } of diffLists(wordsOf(before), wordsOf(after))) {
    const same = kind === 'same'
    if (runs.at(-1)?.same !== same) runs.push({ same, removed: '', added: '' })
    const run = runs[runs.length - 1]
    if (kind !== 'added') run.removed += value
    if (kind !== 'removed') run.added += value
  }
  const joined: WordRun[] = []
  for (const run of runs) {
    const bridge = joined.at(-1)
    const previous = joined.at(-2)
    if (
      bridge &&
      previous &&
      !run.same &&
      isShortBridge(bridge) &&
      (previous.removed + run.removed).trim() !== '' &&
      (previous.added + run.added).trim() !== ''
    ) {
      previous.removed += bridge.removed + run.removed
      previous.added += bridge.added + run.added
      joined.pop()
    } else {
      joined.push({ ...run })
    }
  }
  return joined.flatMap(({ same, removed, added }): DiffSpan[] => {
    if (same) return [{ kind: 'same', text: added }]
    const spans: DiffSpan[] = [
      { kind: 'removed', text: removed },
      { kind: 'added', text: added },
    ]
    return spans.filter((span) => span.text !== '')
  })
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu))
}

function areSimilar(a: Set<string>, b: Set<string>): boolean {
  if (a.size + b.size === 0) return false
  return (2 * [...a].filter((word) => b.has(word)).length) / (a.size + b.size) > SIMILAR_ENOUGH
}

/** Lines up removed and added items that are edits of each other, keeping both orders. */
export function pairEdits<T>(
  removed: T[],
  added: T[],
  text: (item: T) => string
): [T | null, T | null][] {
  const pairs: [T | null, T | null][] = []
  const pairable = removed.length * added.length <= MAX_PAIRINGS
  const candidates = pairable ? added.map((item) => wordSet(text(item))) : []
  let next = 0
  for (const item of removed) {
    const words = wordSet(text(item))
    const match = candidates.findIndex((other, index) => index >= next && areSimilar(words, other))
    if (match === -1) {
      pairs.push([item, null])
      continue
    }
    while (next < match) pairs.push([null, added[next++]])
    pairs.push([item, added[next++]])
  }
  while (next < added.length) pairs.push([null, added[next++]])
  return pairs
}

/** Groups a diff into runs of unchanged items and paired-up edits, in order. */
export function pairDiff<T>(
  items: DiffItem<T>[],
  text: (item: T) => string
): { changed: boolean; before: T | null; after: T | null }[] {
  const pairs: { changed: boolean; before: T | null; after: T | null }[] = []
  let removed: T[] = []
  let added: T[] = []
  const flush = (): void => {
    for (const [before, after] of pairEdits(removed, added, text)) {
      pairs.push({ changed: true, before, after })
    }
    removed = []
    added = []
  }
  for (const { kind, value } of items) {
    if (kind === 'removed') removed.push(value)
    else if (kind === 'added') added.push(value)
    else {
      flush()
      pairs.push({ changed: false, before: value, after: value })
    }
  }
  flush()
  return pairs
}

function linesOf(text: string): string[] {
  return text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/)
}

/** The rows of a side-by-side view of two versions of a text file. */
export function diffRows(before: string, after: string): DiffRow[] {
  let left = 0
  let right = 0
  return pairDiff(diffLists(linesOf(before), linesOf(after)), String).map((pair) => {
    const spans =
      pair.changed && pair.before !== null && pair.after !== null
        ? diffWords(pair.before, pair.after)
        : null
    const cell = (text: string | null, number: number, hidden: DiffKind): DiffCell | null =>
      text === null
        ? null
        : {
            number,
            spans: spans?.filter((span) => span.kind !== hidden) ?? [{ kind: 'same', text }],
          }
    if (pair.before !== null) left++
    if (pair.after !== null) right++
    return {
      changed: pair.changed,
      left: cell(pair.before, left, 'added'),
      right: cell(pair.after, right, 'removed'),
    }
  })
}
