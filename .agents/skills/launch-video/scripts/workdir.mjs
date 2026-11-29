import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The repository this skill lives in. */
export const REPO_ROOT = path.resolve(skillRoot, '../../..')

const KIT_FILES = ['kit.js', 'inter.woff2', 'jbmono.woff2']

/**
 * @param {string} repoRoot
 * @param {string} slug
 */
function storyPath(repoRoot, slug) {
  return path.join(repoRoot, 'app/demos/stories', slug, 'story.html')
}

/**
 * Create `app/demos/stories/<slug>/story.html` from the template, for the beats of `scenario`,
 * with the app's version on the outro. Refuses to overwrite a story.
 * @param {{ repoRoot?: string, slug: string, scenario: string }} options
 * @returns {string} the story's path
 */
export function createStory({ repoRoot = REPO_ROOT, slug, scenario }) {
  const story = storyPath(repoRoot, slug)
  if (existsSync(story)) throw new Error(`${path.relative(repoRoot, story)} already exists`)
  const { version } = JSON.parse(readFileSync(path.join(repoRoot, 'app/package.json'), 'utf8'))
  const html = readFileSync(path.join(skillRoot, 'template/story.html'), 'utf8')
    .replace('SCENARIO_NAME', scenario)
    .replace('0.0.0', version)
  mkdirSync(path.dirname(story), { recursive: true })
  writeFileSync(story, html)
  return story
}

/**
 * Build `app/.demo-output/launch/<slug>/` to render a story in: the story, the kit, the fonts,
 * the app logo and the frozen beats of the scenario the story names in its `kit-scenario` meta.
 * Renders stay there, so nothing generated lands in `app/demos/`.
 * @param {{ repoRoot?: string, slug: string }} options
 * @returns {string} the folder
 */
export function assembleWorkdir({ repoRoot = REPO_ROOT, slug }) {
  const story = storyPath(repoRoot, slug)
  if (!existsSync(story)) {
    throw new Error(
      `No story at ${path.relative(repoRoot, story)}. Make one with scripts/new.sh ${slug} <scenario>.`
    )
  }
  const html = readFileSync(story, 'utf8')
  const scenario = /<meta name="kit-scenario" content="([^"]+)"/.exec(html)?.[1]
  if (!scenario) throw new Error(`${path.relative(repoRoot, story)} has no kit-scenario meta`)
  const beats = path.join(repoRoot, 'app/.demo-output', scenario, 'beats')
  if (!existsSync(beats)) {
    throw new Error(
      `No beats for ${scenario}. Run \`npm run demo:record ${scenario} --beats\` in app/ first.`
    )
  }
  const dir = path.join(repoRoot, 'app/.demo-output/launch', slug)
  rmSync(path.join(dir, 'beats'), { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'story.html'), html)
  for (const file of KIT_FILES) cpSync(path.join(skillRoot, 'assets', file), path.join(dir, file))
  cpSync(path.join(repoRoot, 'app/src/renderer/src/assets/logo.svg'), path.join(dir, 'logo.svg'))
  cpSync(beats, path.join(dir, 'beats'), { recursive: true })
  return dir
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, slug, scenario] = process.argv.slice(2)
  try {
    if (command === 'new' && slug && scenario) {
      console.log(createStory({ slug, scenario }))
    } else if (command === 'assemble' && slug) {
      console.log(assembleWorkdir({ slug }))
    } else {
      console.error('usage: workdir.mjs new <slug> <scenario> | workdir.mjs assemble <slug>')
      process.exitCode = 2
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
