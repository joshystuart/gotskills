import { useEffect, useState, type JSX } from 'react'
import { FileSource } from './FileSource'
import { MarkdownFileView } from './MarkdownFileView'
import type { RendererApi, SkillFileContent, SkillFileEntry, SkillSummary } from '../../shared/ipc'
import { skillFilesSectionTestIds as testIds } from './SkillFilesSection.testIds'

/** The file shown in place of the list, with a line to mark when a finding opened it. */
export interface OpenFile {
  path: string
  line?: number
}

interface SkillFilesSectionProps {
  api: RendererApi
  skill: SkillSummary
  installedOnly: boolean
  openFile: OpenFile | null
  onOpenFile: (file: OpenFile | null) => void
}

export function formatFileSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
}

function depthOf(path: string): number {
  return path.split('/').length - 1
}

/** Whether a file is shown as rendered markdown. */
export function isMarkdownPath(path: string): boolean {
  const lower = path.toLowerCase()
  return lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdx')
}

export function SkillFilesSection({
  api,
  skill,
  installedOnly,
  openFile,
  onOpenFile,
}: SkillFilesSectionProps): JSX.Element {
  const [files, setFiles] = useState<SkillFileEntry[] | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [content, setContent] = useState<SkillFileContent | null>(null)
  const openPath = openFile?.path

  useEffect(() => {
    let live = true
    setFiles(null)
    setUnavailable(false)
    api
      .listSkillFiles({ registryId: skill.registryId, folderName: skill.folderName })
      .then((list) => {
        if (!live) return
        if (list.unavailable === 'missing') {
          setUnavailable(true)
        } else {
          setFiles(list.files)
        }
      })
      .catch(() => {
        if (live) setUnavailable(true)
      })
    return () => {
      live = false
    }
  }, [api, skill.registryId, skill.folderName])

  useEffect(() => {
    if (openPath === undefined) return
    let live = true
    api
      .readSkillFile({
        registryId: skill.registryId,
        folderName: skill.folderName,
        path: openPath,
      })
      .then((result) => {
        if (live) setContent(result)
      })
      .catch(() => {
        if (live) setContent({ path: openPath, sizeBytes: 0, kind: 'missing' })
      })
    return () => {
      live = false
      setContent(null)
    }
  }, [api, skill.registryId, skill.folderName, openPath])

  if (openFile !== null) {
    const listed = files?.find((file) => file.path === openFile.path)
    const sizeBytes = listed?.sizeBytes ?? content?.sizeBytes
    return (
      <section className="skill-files" aria-label="Files">
        <div className="skill-file-viewer-header">
          <button
            type="button"
            className="skill-file-back"
            data-testid={testIds.backButton}
            onClick={() => onOpenFile(null)}
          >
            Back to files
          </button>
          <span className="skill-file-path mono">{openFile.path}</span>
          {sizeBytes === undefined ? null : (
            <span className="skill-file-size">{formatFileSize(sizeBytes)}</span>
          )}
        </div>
        {content === null ? (
          <p className="skill-files-loading">Loading file…</p>
        ) : content.kind === 'missing' ? (
          <p className="skill-files-unavailable">Files unavailable</p>
        ) : content.kind === 'binary' ? (
          <p className="skill-file-not-viewable">This file is not viewable.</p>
        ) : (
          <>
            {content.truncated ? (
              <p className="skill-file-truncated" role="note">
                File truncated — this preview shows only the beginning of the file.
              </p>
            ) : null}
            {isMarkdownPath(openFile.path) ? (
              <MarkdownFileView source={content.content ?? ''} line={openFile.line} />
            ) : (
              <FileSource source={content.content ?? ''} line={openFile.line} />
            )}
          </>
        )}
      </section>
    )
  }

  return (
    <section className="skill-files" aria-label="Files">
      <h2 className="skill-files-title">Files</h2>
      {skill.stale || installedOnly ? (
        <p className="skill-files-notice" role="note">
          Files reflect the current mirror and may be newer than the catalogue entry.
        </p>
      ) : null}
      {unavailable ? (
        <p className="skill-files-unavailable">Files unavailable</p>
      ) : files === null ? (
        <p className="skill-files-loading">Loading files…</p>
      ) : files.length === 0 ? (
        <p className="skill-files-empty">No files found.</p>
      ) : (
        <ul className="skill-files-list" role="list">
          {files.map((file) => (
            <li
              key={file.path}
              className="skill-file-row"
              style={{ paddingLeft: `${depthOf(file.path) * 1.25}rem` }}
            >
              <button
                type="button"
                className="skill-file-open"
                data-testid={testIds.fileRow(file.path)}
                onClick={() => onOpenFile({ path: file.path })}
              >
                <span className="skill-file-path mono">{file.path}</span>
                <span className="skill-file-meta">
                  {!file.viewable ? <span className="skill-file-binary">not viewable</span> : null}
                  <span className="skill-file-size">{formatFileSize(file.sizeBytes)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
