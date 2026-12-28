import { Fragment, useMemo, useRef, useState, type JSX } from 'react'
import { changedFields, trackMarkdown } from './trackedMarkdown'

/** Two versions of a markdown file as one document, with an outline of where it changed. */
export function TrackedDocument({ before, after }: { before: string; after: string }): JSX.Element {
  const sections = useMemo(() => trackMarkdown(before, after), [before, after])
  const fields = useMemo(() => changedFields(before, after), [before, after])
  const [onlyChanged, setOnlyChanged] = useState(false)
  const sectionElements = useRef<(HTMLElement | null)[]>([])
  return (
    <div className="tracked">
      <nav className="tracked-outline" aria-label="Sections">
        <label className="tracked-only-changed">
          <input
            type="checkbox"
            checked={onlyChanged}
            onChange={(event) => setOnlyChanged(event.target.checked)}
          />
          Changed sections only
        </label>
        {sections.map((section, index) =>
          onlyChanged && section.changes === 0 ? null : (
            <button
              key={index}
              type="button"
              className={`tracked-link${section.changes > 0 ? ' changed' : ''}`}
              style={{ paddingLeft: `${8 + (section.depth - 1) * 10}px` }}
              onClick={() => sectionElements.current[index]?.scrollIntoView({ block: 'start' })}
            >
              <span>{section.title}</span>
              {section.changes > 0 ? (
                <span
                  className="tracked-count"
                  aria-label={`${section.changes} ${section.changes === 1 ? 'change' : 'changes'}`}
                >
                  {section.changes}
                </span>
              ) : null}
            </button>
          )
        )}
      </nav>
      <article className="tracked-document" aria-label="Tracked changes">
        {fields.length > 0 ? (
          <dl className="tracked-fields">
            {fields.map((field) => (
              <Fragment key={field.name}>
                <dt className="mono">{field.name}</dt>
                <dd>
                  {field.spans.map((span, index) =>
                    span.kind === 'same' ? (
                      span.text
                    ) : span.kind === 'removed' ? (
                      <del key={index} data-edit>
                        {span.text}
                      </del>
                    ) : (
                      <ins key={index} data-edit>
                        {span.text}
                      </ins>
                    )
                  )}
                </dd>
              </Fragment>
            ))}
          </dl>
        ) : null}
        {sections.map((section, index) =>
          onlyChanged && section.changes === 0 ? null : (
            <section
              key={index}
              ref={(element) => {
                sectionElements.current[index] = element
              }}
            >
              {section.blocks.map((block, position) => (
                <div
                  key={position}
                  className={`tracked-block tracked-block-${block.state}`}
                  dangerouslySetInnerHTML={{ __html: block.html }}
                />
              ))}
            </section>
          )
        )}
      </article>
    </div>
  )
}
