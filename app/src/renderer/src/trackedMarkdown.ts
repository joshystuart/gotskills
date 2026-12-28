import DOMPurify from 'dompurify'
import { marked, type Token, type Tokens } from 'marked'
import { diffLists, diffWords, pairDiff, type DiffSpan } from './diff'
import { frontmatterFields, splitFrontmatter } from './MarkdownFileView'

export interface TrackedBlock {
  state: 'same' | 'added' | 'removed' | 'edited'
  html: string
}

/** A heading and what follows it, up to the next heading. */
export interface TrackedSection {
  title: string
  depth: number
  blocks: TrackedBlock[]
  changes: number
}

export interface FieldChange {
  name: string
  spans: DiffSpan[]
}

interface Block {
  /** What the text is rendered as, such as `heading 2` or `numbered item`. */
  kind: string
  text: string
  heading: { depth: number; title: string } | null
  toMarkdown: (text: string) => string
}

function blocksOf(source: string): Block[] {
  return marked.lexer(splitFrontmatter(source).body).flatMap((token: Token): Block[] => {
    if (token.type === 'space') return []
    if (token.type === 'heading') {
      const { depth, text } = token as Tokens.Heading
      const heading = { depth, title: plainText(render(text)) }
      const toMarkdown = (inner: string): string => `${'#'.repeat(depth)} ${inner}`
      return [{ kind: `heading ${depth}`, text, heading, toMarkdown }]
    }
    if (token.type === 'list') {
      const list = token as Tokens.List
      return list.items.map((item, index) => {
        const marker = list.ordered ? `${Number(list.start || 1) + index}. ` : '- '
        const indent = ' '.repeat(marker.length)
        return {
          kind: list.ordered ? 'numbered item' : 'bullet',
          text: item.text,
          heading: null,
          toMarkdown: (inner) => marker + inner.replace(/\n/g, `\n${indent}`),
        }
      })
    }
    const text = token.raw.trim()
    return [{ kind: token.type, text, heading: null, toMarkdown: (inner) => inner }]
  })
}

function render(markdown: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = DOMPurify.sanitize(marked.parse(markdown, { async: false }))
  return template.content
}

function plainText(fragment: DocumentFragment): string {
  return (fragment.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function toHtml(fragment: DocumentFragment): string {
  const container = document.createElement('div')
  container.append(fragment)
  return container.innerHTML
}

function without(fragment: DocumentFragment, selector: string): string {
  const copy = fragment.cloneNode(true) as DocumentFragment
  for (const element of copy.querySelectorAll(selector)) element.remove()
  return plainText(copy)
}

function markEdit({ kind, text }: DiffSpan): string {
  if (kind === 'same') return text
  const tag = kind === 'removed' ? 'del' : 'ins'
  return `<${tag} data-edit>${text}</${tag}>`
}

/**
 * The block with its edits marked inline, or null when marking them would break the formatting,
 * so that hiding either side's edits no longer reads as the other version.
 */
function editedHtml(before: Block, after: Block): string | null {
  if (before.kind !== after.kind) return null
  const edited = diffWords(before.text, after.text).map(markEdit).join('')
  const fragment = render(after.toMarkdown(edited))
  const readsAsBoth =
    without(fragment, 'ins[data-edit]') === plainText(render(before.toMarkdown(before.text))) &&
    without(fragment, 'del[data-edit]') === plainText(render(after.toMarkdown(after.text)))
  return readsAsBoth ? toHtml(fragment) : null
}

/** Two versions of a markdown file as one rendered document, with the edits marked in it. */
export function trackMarkdown(before: string, after: string): TrackedSection[] {
  const sections: TrackedSection[] = []
  function push(state: TrackedBlock['state'], block: Block, html?: string): void {
    if (sections.length === 0 || (block.heading && state !== 'removed')) {
      sections.push({
        title: block.heading?.title ?? 'Introduction',
        depth: block.heading?.depth ?? 1,
        blocks: [],
        changes: 0,
      })
    }
    const section = sections[sections.length - 1]
    section.blocks.push({ state, html: html ?? toHtml(render(block.toMarkdown(block.text))) })
    if (state !== 'same') section.changes++
  }

  const key = (block: Block): string => `${block.kind} ${block.text}`
  const items = diffLists(blocksOf(before), blocksOf(after), key)
  for (const pair of pairDiff(items, (block) => block.text)) {
    if (!pair.changed && pair.after) {
      push('same', pair.after)
      continue
    }
    const html = pair.before && pair.after ? editedHtml(pair.before, pair.after) : null
    if (pair.after && html !== null) push('edited', pair.after, html)
    else {
      if (pair.before) push('removed', pair.before)
      if (pair.after) push('added', pair.after)
    }
  }
  return sections
}

/**
 * The frontmatter fields that differ between two versions of a markdown file. Frontmatter that
 * isn't valid YAML is compared as one field.
 */
export function changedFields(before: string, after: string): FieldChange[] {
  const [old, latest] = [before, after].map((source) => splitFrontmatter(source).frontmatter ?? '')
  const [oldFields, latestFields] = [old, latest].map((text) =>
    text === '' ? [] : frontmatterFields(text)
  )
  if (oldFields === null || latestFields === null) {
    return old === latest ? [] : [{ name: 'frontmatter', spans: diffWords(old, latest) }]
  }
  const [oldValues, latestValues] = [new Map(oldFields), new Map(latestFields)]
  return [...new Set([...oldValues.keys(), ...latestValues.keys()])]
    .filter((name) => oldValues.get(name) !== latestValues.get(name))
    .map((name) => ({
      name,
      spans: diffWords(oldValues.get(name) ?? '', latestValues.get(name) ?? ''),
    }))
}
