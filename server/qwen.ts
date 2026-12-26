import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { factLabels, type QualityFact } from '../shared/quality.js'
import { atomic } from './bridge.js'

const timeout = 75_000
const limit = 16_384
const messages = {
  busy: 'Qwen уже обрабатывает запрос. Дождитесь завершения.',
  helper: 'Нет связи с помощником Qwen. Запустите start.bat и повторите попытку.',
  input: 'Не удалось проверить сводные показатели качества.',
  output: 'Qwen не вернул допустимый список показателей. Попробуйте ещё раз.',
  local: 'Не удалось запустить локальный Qwen. Проверьте Docker Desktop, контейнер Ollama и имя модели.',
  timeout: 'Qwen не ответил за 75 секунд. Попробуйте ещё раз.',
  bridge: 'Не удалось обменяться данными с локальным помощником Qwen.',
}

type Code = keyof typeof messages
class QwenError extends Error {
  readonly status: number
  constructor(readonly reason: Code) {
    super(messages[reason])
    this.status = { input: 400, busy: 409, helper: 503, local: 503, bridge: 503, output: 502, timeout: 504 }[
      reason
    ]
  }
}
const fail = (code: Code): never => {
  throw new QwenError(code)
}

const metric = z
  .string()
  .min(1)
  .max(64)
  .refine((id) => Object.hasOwn(factLabels, id))
const count = z.number().int().min(0).max(1_000_000_000)
const unique = (ids: string[]) => new Set(ids).size === ids.length
const factsSchema = z
  .array(z.strictObject({ id: metric, count, total: count }).refine((f) => f.count <= f.total))
  .max(Object.keys(factLabels).length)
  .refine((list) => unique(list.map((f) => f.id)))
const envelope = z.strictObject({ created: z.number().int().positive(), facts: factsSchema })
const failure = z.strictObject({ error: z.enum(Object.keys(messages) as Code[]) })
const focus = z.strictObject({ focus: z.array(metric).min(1).max(3).refine(unique) })

function readFocus(value: unknown, facts: QualityFact[]): string[] {
  const validated = focus.safeParse(value)
  if (!validated.success) return fail('output')
  const ids = new Set(facts.map((f) => f.id))
  if (!validated.data.focus.every((id) => ids.has(id))) return fail('output')
  return validated.data.focus
}

function json(raw: string): unknown {
  if (Buffer.byteLength(raw) > limit) return fail('output')
  try {
    return JSON.parse(raw)
  } catch {
    return fail('output')
  }
}
function readFile(file: string): unknown {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > limit) return fail('bridge')
  return json(fs.readFileSync(file, 'utf8'))
}

type Run = (input: string, signal: AbortSignal) => Promise<string>
// Схема статична. В аргументах процесса нет ни выборки, ни сведений о журнале.
const format = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  required: ['focus'],
  properties: {
    focus: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      items: { type: 'string', enum: Object.keys(factLabels) },
    },
  },
})
const runLocal: Run = (input, signal) =>
  new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new QwenError('local'))
    const child = spawn(
      'docker',
      [
        'exec',
        '-i',
        process.env.MEDLOG_OLLAMA_CONTAINER || 'ollama',
        'ollama',
        'run',
        process.env.MEDLOG_OLLAMA_MODEL || 'qwen3:4b',
        '--format',
        format,
        '--think=false',
        '--nowordwrap',
        '--keepalive',
        '2m',
      ],
      { windowsHide: true, shell: false, signal, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    let output = ''
    const failed = () => reject(new QwenError(signal.aborted ? 'timeout' : 'local'))
    child.once('error', failed)
    child.once('close', (code) => (code === 0 ? resolve(output) : failed()))
    child.stdout.setEncoding('utf8')
    child.stdout.once('error', failed)
    child.stdout.on('data', (text: string) => {
      if (child.killed) return
      if (Buffer.byteLength(output) + Buffer.byteLength(text) > limit) {
        reject(new QwenError('output'))
        child.kill()
        return
      }
      output += text
    })
    child.stdin.once('error', failed)
    child.stdin.end(input, 'utf8')
  })

async function rank(facts: QualityFact[], signal: AbortSignal, run: Run): Promise<string[]> {
  // Текст метрики определяется только локальным словарём, из очереди поступают числа и известные коды.
  const input = [
    'Оцени качество данных журнала. Выбери от одной до трёх проблем, которые больше всего ограничивают сравнение записей и точность расчётов. Учитывай масштаб и долю проблем.',
    'Верни только JSON с единственным полем "focus" — массивом уникальных строк id из переданного списка в порядке убывания важности. Не давай пояснений.',
    JSON.stringify(facts.map((f) => ({ ...f, metric: factLabels[f.id] }))),
  ].join('\n')
  try {
    const raw = await run(input, signal)
    if (signal.aborted) return fail('timeout')
    return readFocus(json(raw), facts)
  } catch (error) {
    if (error instanceof QwenError) throw error
    return fail(signal.aborted ? 'timeout' : 'local')
  }
}

export function qwenReady(dir: string) {
  try {
    const stat = fs.lstatSync(path.join(dir, 'qwen-ready'))
    return stat.isFile() && Math.abs(Date.now() - stat.mtimeMs) < 16_000
  } catch {
    return false
  }
}

function remove(file: string) {
  try {
    fs.rmSync(file, { force: true })
  } catch {
    /* Помощник повторит уборку устаревших файлов. */
  }
}

async function throughBridge(dir: string, facts: QualityFact[]): Promise<string[]> {
  if (!qwenReady(dir)) return fail('helper')
  const base = path.join(dir, randomUUID())
  const req = base + '.qrequest',
    result = base + '.qresult'
  const created = Date.now()
  try {
    atomic(req, { created, facts })
    while (Date.now() - created < timeout) {
      if (fs.existsSync(result)) {
        const answer = readFile(result)
        const problem = failure.safeParse(answer)
        if (problem.success) return fail(problem.data.error)
        return readFocus(answer, facts)
      }
      if (!qwenReady(dir)) return fail('helper')
      await delay(200)
    }
    return fail('timeout')
  } finally {
    remove(req)
    remove(result)
  }
}

let pending = false
export async function requestQwen(dir: string | undefined, facts: QualityFact[]): Promise<string[]> {
  const parsed = factsSchema.safeParse(facts)
  if (!parsed.success) return fail('input')
  const active = parsed.data.filter((f) => f.count > 0)
  if (!active.length) return []
  if (pending) return fail('busy')
  pending = true
  try {
    return dir === undefined
      ? await rank(active, AbortSignal.timeout(timeout), runLocal)
      : await throughBridge(dir, active)
  } catch (error) {
    if (error instanceof QwenError) throw error
    return fail(dir === undefined ? 'local' : 'bridge')
  } finally {
    pending = false
  }
}

const filename = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(qrequest|qresult)$/

// Независимый обработчик отвечает только на запросы с фиксированной схемой.
// Файлы не могут задавать команду, её аргументы, имя модели или текст запроса.
export function startQwenWorker(dir: string, run: Run = runLocal) {
  const ready = path.join(dir, 'qwen-ready')
  let active: { req: string; controller: AbortController } | undefined
  let stopped = false

  function send(req: string, result: string, value: { focus: string[] } | { error: Code }) {
    if (stopped || !fs.existsSync(req)) return
    try {
      atomic(result, value)
      if (!fs.existsSync(req)) remove(result)
    } catch {
      /* При потере связи клиент завершит ожидание по таймауту. */
    }
  }
  async function handle(req: string, result: string) {
    if (active) {
      send(req, result, { error: 'busy' })
      return
    }
    const controller = new AbortController()
    active = { req, controller }
    try {
      const data = envelope.safeParse(readFile(req))
      if (!data.success || !data.data.facts.length || data.data.facts.some((f) => !f.count))
        return fail('input')
      const age = Date.now() - data.data.created
      if (age >= timeout || age < -5000) return fail('timeout')
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout - Math.max(age, 0))])
      const ids = await rank(data.data.facts, signal, run)
      send(req, result, { focus: ids })
    } catch (error) {
      send(req, result, { error: error instanceof QwenError ? error.reason : 'bridge' })
    } finally {
      active = undefined
    }
  }
  function tick() {
    if (active && !fs.existsSync(active.req)) active.controller.abort()
    try {
      for (const name of fs.readdirSync(dir)) {
        const match = filename.exec(name)
        if (!match) continue
        const file = path.join(dir, name)
        if (file === active?.req) continue
        if (Date.now() - fs.lstatSync(file).mtimeMs > timeout + 5_000) {
          remove(file)
          continue
        }
        if (match[2] !== 'qrequest') continue
        const result = path.join(dir, match[1] + '.qresult')
        if (!fs.existsSync(result)) void handle(file, result)
      }
    } catch {
      /* Запрос мог исчезнуть во время обхода. */
    }
  }
  function heartbeat() {
    try {
      atomic(ready, 1)
    } catch {
      /* Клиент обнаружит потерю связи. */
    }
  }
  heartbeat()
  const pulse = setInterval(heartbeat, 4000)
  const poll = setInterval(tick, 350)
  return () => {
    stopped = true
    clearInterval(pulse)
    clearInterval(poll)
    active?.controller.abort()
    remove(ready)
  }
}
