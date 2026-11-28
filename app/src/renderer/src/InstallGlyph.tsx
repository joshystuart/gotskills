import type { JSX } from 'react'
import type { InstallLevel } from './cataloguePresentation'

/** Filled tick when installed everywhere, half ring when partly, dashed ring when not installed. */
export function InstallGlyph({ level }: { level: InstallLevel }): JSX.Element {
  return (
    <svg
      className={`install-glyph install-glyph-${level}`}
      data-install-level={level}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
    >
      {level === 'full' ? (
        <>
          <circle cx="8" cy="8" r="7" className="fill" />
          <path d="M4.6 8.2l2.4 2.4 4.4-4.8" className="tick" />
        </>
      ) : null}
      {level === 'partial' ? (
        <>
          <circle cx="8" cy="8" r="6.5" className="ring" />
          <path d="M8 1.5a6.5 6.5 0 0 1 0 13z" className="half" />
        </>
      ) : null}
      {level === 'none' ? <circle cx="8" cy="8" r="6.5" className="ring dashed" /> : null}
    </svg>
  )
}

/** An up arrow in a ring: a newer revision is ready to install. */
export function UpdateIcon(): JSX.Element {
  return (
    <svg
      className="update-icon"
      data-update-ready="true"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6.5" className="ring" />
      <path d="M8 11.2V5M5.4 7.6L8 5l2.6 2.6" className="arrow" />
    </svg>
  )
}
