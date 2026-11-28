import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { assembleWorkdir, createStory } from '../../.agents/skills/launch-video/scripts/workdir.mjs'

const skill = path.resolve(import.meta.dirname, '../../.agents/skills/launch-video')

function fakeRepo(): string {
  const repo = mkdtempSync(path.join(tmpdir(), 'launch-video-'))
  mkdirSync(path.join(repo, 'app/src/renderer/src/assets'), { recursive: true })
  writeFileSync(path.join(repo, 'app/src/renderer/src/assets/logo.svg'), '<svg/>')
  writeFileSync(path.join(repo, 'app/package.json'), JSON.stringify({ version: '1.2.3' }))
  return repo
}

function addBeats(repo: string, scenario: string): void {
  const beats = path.join(repo, 'app/.demo-output', scenario, 'beats')
  mkdirSync(path.join(beats, 'assets'), { recursive: true })
  writeFileSync(path.join(beats, 'added.html'), '<p>added</p>')
}

describe('launch-video stories', () => {
  it('creates a story for a scenario from the template, with the app version filled in', () => {
    const repo = fakeRepo()

    const story = createStory({ repoRoot: repo, slug: 'registries', scenario: 'add-registry' })

    expect(story).toBe(path.join(repo, 'app/demos/stories/registries/story.html'))
    const html = readFileSync(story, 'utf8')
    expect(html).toContain('<meta name="kit-scenario" content="add-registry" />')
    expect(html).toContain('<span class="ver">1.2.3</span>')
    expect(html).toBe(
      readFileSync(path.join(skill, 'template/story.html'), 'utf8')
        .replace('SCENARIO_NAME', 'add-registry')
        .replace('0.0.0', '1.2.3')
    )
  })

  it('refuses to overwrite a story that exists', () => {
    const repo = fakeRepo()
    createStory({ repoRoot: repo, slug: 'registries', scenario: 'add-registry' })

    expect(() =>
      createStory({ repoRoot: repo, slug: 'registries', scenario: 'add-registry' })
    ).toThrow('app/demos/stories/registries/story.html already exists')
  })

  it('assembles a render folder from the story, the kit, the fonts, the logo and the scenario’s beats', () => {
    const repo = fakeRepo()
    createStory({ repoRoot: repo, slug: 'registries', scenario: 'add-registry' })
    addBeats(repo, 'add-registry')

    const dir = assembleWorkdir({ repoRoot: repo, slug: 'registries' })

    expect(dir).toBe(path.join(repo, 'app/.demo-output/launch/registries'))
    for (const file of ['story.html', 'kit.js', 'inter.woff2', 'jbmono.woff2', 'logo.svg']) {
      expect(existsSync(path.join(dir, file))).toBe(true)
    }
    expect(readFileSync(path.join(dir, 'beats/added.html'), 'utf8')).toBe('<p>added</p>')
  })

  it('says how to freeze the beats when the scenario has none', () => {
    const repo = fakeRepo()
    createStory({ repoRoot: repo, slug: 'registries', scenario: 'add-registry' })

    expect(() => assembleWorkdir({ repoRoot: repo, slug: 'registries' })).toThrow(
      'No beats for add-registry. Run `npm run demo:record add-registry --beats` in app/ first.'
    )
  })
})
