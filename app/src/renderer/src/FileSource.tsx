import { useEffect, useRef, type JSX } from 'react'

interface FileSourceProps {
  source: string
  /** A line to mark and scroll to, from 1. */
  line?: number
}

/** A file's text as it is written. */
export function FileSource({ source, line }: FileSourceProps): JSX.Element {
  const marked = useRef<HTMLElement>(null)
  useEffect(() => {
    marked.current?.scrollIntoView?.({ block: 'center' })
  }, [source, line])

  const lines = source.split('\n')
  if (line === undefined || line > lines.length) {
    return <pre className="skill-file-source">{source}</pre>
  }
  const before = lines.slice(0, line - 1).map((text) => `${text}\n`)
  const after = lines.slice(line).map((text) => `\n${text}`)
  return (
    <pre className="skill-file-source">
      {before.join('')}
      <mark ref={marked} className="skill-file-marked-line">
        {lines[line - 1]}
      </mark>
      {after.join('')}
    </pre>
  )
}
