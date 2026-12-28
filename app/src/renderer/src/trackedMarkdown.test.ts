/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { changedFields, trackMarkdown } from './trackedMarkdown'

function blocks(before: string, after: string): [string, string][] {
  return trackMarkdown(before, after).flatMap((section) =>
    section.blocks.map((block): [string, string] => [block.state, block.html.trim()])
  )
}

describe('trackMarkdown', () => {
  it('marks an edit inside the rendered text', () => {
    expect(blocks('Read **the whole** diff first.', 'Read **the whole** change first.')).toEqual([
      [
        'edited',
        '<p>Read <strong>the whole</strong> <del data-edit="">diff</del><ins data-edit="">change</ins> first.</p>',
      ],
    ])
  })

  it('shows both versions when marking the edit would break its formatting', () => {
    expect(
      blocks(
        '**Run one command.** Start it from the project root folder.',
        '**Run** the script. Start it from the project root folder.'
      ).map(([state]) => state)
    ).toEqual(['removed', 'added'])
  })

  it('counts changes per section and keeps unchanged sections', () => {
    const before = '# Skill\n\nIntro.\n\n## Steps\n\n1. Read it all.\n2. Reply to the author.\n'
    const after =
      '# Skill\n\nIntro.\n\n## Steps\n\n1. Read it all.\n2. Reply to the team.\n3. Stop.\n'
    expect(
      trackMarkdown(before, after).map(({ title, depth, changes }) => ({ title, depth, changes }))
    ).toEqual([
      { title: 'Skill', depth: 1, changes: 0 },
      { title: 'Steps', depth: 2, changes: 2 },
    ])
  })

  it('does not treat a heading that becomes a paragraph as unchanged', () => {
    expect(blocks('## Steps', 'Steps').map(([state]) => state)).toEqual(['removed', 'added'])
  })

  it('removes scripts from the rendered skill', () => {
    const html = blocks('Hello', 'Hello <img src="x" onerror="alert(1)"> there')
      .map(([, block]) => block)
      .join('')
    expect(html).toContain('<img src="x">')
    expect(html).not.toContain('onerror')
  })
})

describe('changedFields', () => {
  const withDescription = (value: string): string =>
    `---\nname: alpha\ndescription: ${value}\n---\nBody`

  it('reports only fields whose value changes', () => {
    expect(changedFields(withDescription('Use daily'), withDescription('Use weekly'))).toEqual([
      {
        name: 'description',
        spans: [
          { kind: 'same', text: 'Use ' },
          { kind: 'removed', text: 'daily' },
          { kind: 'added', text: 'weekly' },
        ],
      },
    ])
    expect(changedFields(withDescription('Same'), withDescription('"Same"'))).toEqual([])
  })

  it('compares frontmatter that is not valid YAML as text', () => {
    const [change] = changedFields(withDescription('Two axes: a'), withDescription('"Two axes: a"'))
    expect(change.name).toBe('frontmatter')
    expect(change.spans.map((span) => span.text).join('')).toContain('Two axes: a')
  })
})
