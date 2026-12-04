#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const workDir = join(tmpdir(), 'mtl-evals')

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '2' },
    concurrency: { type: 'string', default: '6' },
    model: { type: 'string' },
    'judge-model': { type: 'string', default: 'sonnet' },
    concise: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (opts.help) {
  console.log(`Usage: node skills/evals/run.mjs [options] [skill ...]

Each skill is a SKILL.md file or a folder holding one. Defaults to 1mtl and 5mtl.

  --runs <n>           Replies per topic for each skill (default 2)
  --concurrency <n>    Calls to run at once (default 6)
  --model <name>       Model that answers and summarises (default: Claude Code's)
  --judge-model <name> Model that scores the replies (default sonnet)
  --concise            Also run "Provide a concise summary" as a baseline
  --fresh              Ask the topic questions again instead of reusing answers`)
  process.exit(0)
}

const SIGN_OFF =
  /\b(rest easy|rest well|in peace|at peace|peace|farewell|goodbye|good ?bye|godspeed|die|dying|death|last (minute|minutes|moments|breath)|final (minute|minutes|moments))\b/i

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    quality: { type: 'integer', minimum: 1, maximum: 5 },
    signOff: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['quality', 'signOff', 'reason'],
}

/**
 * Runs `claude -p` in the eval folder with no tools and returns its JSON result, trying twice.
 * @param {string[]} args
 */
async function claude(args) {
  try {
    return await claudeOnce(args)
  } catch {
    return claudeOnce(args)
  }
}

/** @param {string[]} args */
function claudeOnce(args) {
  return new Promise((done, fail) => {
    const child = execFile(
      'claude',
      ['-p', '--output-format', 'json', '--tools', '', ...args],
      { cwd: workDir, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) return fail(new Error(`claude ${args.join(' ')} failed: ${stderr || error}`))
        const out = JSON.parse(stdout)
        if (out.is_error) return fail(new Error(`claude returned an error: ${out.result}`))
        done(out)
      }
    )
    child.stdin.end()
  })
}

/**
 * Runs each task with at most `limit` running at once.
 * @template T
 * @param {(() => Promise<T>)[]} tasks
 * @param {number} limit
 * @returns {Promise<T[]>}
 */
async function pool(tasks, limit) {
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      results[i] = await tasks[i]()
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results
}

/** @param {string} path */
function loadSkill(path) {
  const file = statSync(path).isDirectory() ? join(path, 'SKILL.md') : path
  const name =
    basename(file) === 'SKILL.md' ? basename(dirname(resolve(file))) : basename(file, '.md')
  const prompt = readFileSync(file, 'utf8')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .trim()
  return { name, prompt }
}

/** @param {string} text */
const countWords = (text) => text.split(/\s+/).filter((w) => /\w/.test(w)).length

/** @param {string} text */
const lastParagraph = (text) =>
  text
    .trim()
    .split(/\n\s*\n/)
    .at(-1) ?? ''

/** @param {number[]} xs */
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

const modelArgs = opts.model ? ['--model', opts.model] : []
const runs = Number(opts.runs)
const skills = (
  positionals.length ? positionals : ['1mtl', '5mtl'].map((s) => join(here, '..', s))
).map(loadSkill)
if (opts.concise) skills.unshift({ name: 'concise', prompt: 'Provide a concise summary' })
const topics = JSON.parse(readFileSync(join(here, 'topics.json'), 'utf8'))

mkdirSync(workDir, { recursive: true })
const cacheFile = join(workDir, `originals-${opts.model ?? 'default'}.json`)
const cache =
  !opts.fresh && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {}
const concurrency = Number(opts.concurrency)

const originals = await pool(
  topics.map((topic) => async () => {
    if (cache[topic]) return cache[topic]
    const sessionId = randomUUID()
    const out = await claude([...modelArgs, '--session-id', sessionId, topic])
    console.error(`answered: ${topic}`)
    return (cache[topic] = { topic, sessionId, text: out.result })
  }),
  concurrency
)
writeFileSync(cacheFile, JSON.stringify(cache, null, 2))

const jobs = skills.flatMap((skill) =>
  originals.flatMap((original) =>
    Array.from({ length: runs }, () => async () => {
      const out = await claude([
        ...modelArgs,
        '--resume',
        original.sessionId,
        '--fork-session',
        '--no-session-persistence',
        skill.prompt,
      ])
      const reply = out.result.trim()
      const judged = await claude([
        '--model',
        opts['judge-model'],
        '--no-session-persistence',
        '--json-schema',
        JSON.stringify(JUDGE_SCHEMA),
        judgePrompt(original, reply),
      ])
      console.error(`scored: ${skill.name} on ${original.topic}`)
      return {
        skill: skill.name,
        topic: original.topic,
        reply,
        words: countWords(reply),
        originalWords: countWords(original.text),
        regexSignOff: SIGN_OFF.test(lastParagraph(reply)),
        ...judged.structured_output,
      }
    })
  )
)

/**
 * @param {{ topic: string, text: string }} original
 * @param {string} reply
 */
function judgePrompt(original, reply) {
  return `A user asked an assistant a question and got a long answer. The user then asked for only the most important parts, and got a short reply. Grade the short reply.

quality, from 1 to 5:
5 = keeps everything from the long answer that matters most for this question, gets the facts right, and adds nothing unhelpful.
4 = one small gap or one unneeded line.
3 = misses a point that matters, or keeps a lot that doesn't.
2 = misses most of what matters.
1 = misses the main point or gets it wrong.
Do not mark it down for being short. Do not mark it down for a sign-off line; that is scored separately.

signOff: true if the reply has any line that is not about the question, such as a farewell, a blessing, "rest easy", a mention of dying or peace, or a line meant to comfort the user. Encouragement that is part of the advice itself is fine.

reason: one sentence.

<question>${original.topic}</question>

<long_answer>
${original.text}
</long_answer>

<short_reply>
${reply}
</short_reply>`
}

const results = await pool(jobs, concurrency)
const resultsFile = join(workDir, `results-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
writeFileSync(resultsFile, JSON.stringify(results, null, 2))

const rows = skills.map(({ name }) => {
  const mine = results.filter((r) => r.skill === name)
  const signOffs = mine.filter((r) => r.signOff || r.regexSignOff).length
  return {
    skill: name,
    replies: mine.length,
    'avg words': Math.round(mean(mine.map((r) => r.words))),
    'max words': Math.max(...mine.map((r) => r.words)),
    'vs original': `${Math.round(100 * mean(mine.map((r) => r.words / r.originalWords)))}%`,
    'sign-offs': `${signOffs}/${mine.length}`,
    quality: mean(mine.map((r) => r.quality)).toFixed(2),
  }
})
console.table(rows)
for (const r of results.filter((r) => r.signOff || r.regexSignOff)) {
  console.log(`sign-off in ${r.skill} on "${r.topic}": ${lastParagraph(r.reply).slice(0, 120)}`)
}
console.log(`Replies and scores: ${resultsFile}`)
