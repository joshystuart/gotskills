import { describe, expect, it } from 'vitest'
import { diffLists, diffRows, diffWords, pairEdits, type DiffRow } from './diff'

function rowText(row: DiffRow): (string | null)[] {
  return [row.left, row.right].map((cell) =>
    cell === null ? null : `${cell.number} ${cell.spans.map((span) => span.text).join('')}`
  )
}

describe('diffLists', () => {
  it('keeps shared items and reports the rest in order', () => {
    expect(diffLists(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'y', 'd'])).toEqual([
      { kind: 'same', value: 'a' },
      { kind: 'removed', value: 'b' },
      { kind: 'added', value: 'x' },
      { kind: 'same', value: 'c' },
      { kind: 'added', value: 'y' },
      { kind: 'same', value: 'd' },
    ])
  })

  it('does not count a repeated item twice when one side is shorter', () => {
    expect(diffLists(['a', 'a'], ['a'])).toEqual([
      { kind: 'same', value: 'a' },
      { kind: 'removed', value: 'a' },
    ])
  })

  it('reports a very large rewrite as fully replaced instead of comparing every pair', () => {
    const lines = (prefix: string): string[] =>
      Array.from({ length: 20_000 }, (_, index) => `${prefix}${index}`)
    const items = diffLists(['top', ...lines('a')], ['top', ...lines('b')])
    expect(items).toHaveLength(40_001)
    expect(items[0]).toEqual({ kind: 'same', value: 'top' })
  })
})

describe('diffWords', () => {
  it('marks only the words that change', () => {
    expect(diffWords('Read the diff before you comment', 'Read the diff before you reply')).toEqual(
      [
        { kind: 'same', text: 'Read the diff before you ' },
        { kind: 'removed', text: 'comment' },
        { kind: 'added', text: 'reply' },
      ]
    )
  })

  it('joins edits that are only a word apart', () => {
    expect(diffWords('one two three', 'uno two tres')).toEqual([
      { kind: 'removed', text: 'one two three' },
      { kind: 'added', text: 'uno two tres' },
    ])
  })

  it('treats a code span as one word', () => {
    expect(diffWords('Run `git log a` now please', 'Run `git log b` now please')).toEqual([
      { kind: 'same', text: 'Run ' },
      { kind: 'removed', text: '`git log a`' },
      { kind: 'added', text: '`git log b`' },
      { kind: 'same', text: ' now please' },
    ])
  })
})

describe('pairEdits', () => {
  it('pairs similar items and leaves unrelated ones alone', () => {
    const removed = ['drop this line entirely', 'read the whole diff first']
    const added = ['read the whole change first', 'something new']
    expect(pairEdits(removed, added, String)).toEqual([
      ['drop this line entirely', null],
      ['read the whole diff first', 'read the whole change first'],
      [null, 'something new'],
    ])
  })
})

describe('diffRows', () => {
  it('numbers each side separately and lines up edited lines', () => {
    const rows = diffRows('keep\ngone\nread the diff\n', 'keep\nread the change\nnew\n')
    expect(rows.map((row) => row.changed)).toEqual([false, true, true, true])
    expect(rows.map(rowText)).toEqual([
      ['1 keep', '1 keep'],
      ['2 gone', null],
      ['3 read the diff', '2 read the change'],
      [null, '3 new'],
    ])
  })

  it('shows a new file entirely on the right', () => {
    expect(diffRows('', 'a\nb\n').map(rowText)).toEqual([
      [null, '1 a'],
      [null, '2 b'],
    ])
  })
})
