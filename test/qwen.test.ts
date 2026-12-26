import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { type QualityFact, factLabels } from '../shared/quality.js'
import { qwenReady, requestQwen, startQwenWorker } from '../server/qwen.js'
import { atomic } from '../server/bridge.js'

const facts: QualityFact[] = [
  { id: 'sparse', count: 6, total: 9 },
  { id: 'gap', count: 1, total: 7 },
  { id: 'limits', count: 0, total: 3 },
]
function queue(t: TestContext) {
  const dir = fs.mkdtempSync(path.resolve('.test-qwen-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
async function waitForFile(file: string) {
  const until = Date.now() + 4000
  while (!fs.existsSync(file) && Date.now() < until) await delay(30)
  assert.ok(fs.existsSync(file), 'Ожидался файл ответа')
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

test('Qwen принимает только проверенные суммарные числа и известные уникальные коды', async (t) => {
  const dir = queue(t)
  assert.deepEqual(await requestQwen(dir, [facts[2]]), [])
  assert.deepEqual(await requestQwen(undefined, []), [])
  for (const rows of [
    [{ ...facts[0], note: 'тест' }],
    [...facts, facts[1]],
    [{ ...facts[0], id: 'constructor' }],
    [{ ...facts[0], id: 'x' }],
    [{ ...facts[0], count: -1 }],
    [{ ...facts[0], total: 2 }],
    [{ ...facts[0], count: 1.5 }],
    [{ ...facts[0], total: Infinity }],
  ])
    await assert.rejects(requestQwen(dir, rows), /проверить сводные показатели/)
  await assert.rejects(requestQwen(dir, facts), /start.bat/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('Через очередь уходят только агрегаты, обратно приходят ранжированные коды. Параллельный запрос отклоняется', async (t) => {
  const dir = queue(t)
  let input = ''
  const stop = startQwenWorker(dir, async (prompt) => {
    input = prompt
    return JSON.stringify({ focus: ['gap', 'sparse'] })
  })
  try {
    assert.ok(qwenReady(dir))
    const result = requestQwen(dir, facts)
    const name = fs.readdirSync(dir).find((n) => n.endsWith('.qrequest'))!
    const packet = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
    assert.deepEqual(Object.keys(packet).sort(), ['created', 'facts'])
    assert.deepEqual(packet.facts, facts.slice(0, 2))
    await assert.rejects(requestQwen(dir, facts), /уже обрабатывает/)
    assert.deepEqual(await result, ['gap', 'sparse'])
    assert.deepEqual(
      JSON.parse(input.split('\n').at(-1)!),
      facts.slice(0, 2).map((f) => ({ ...f, metric: factLabels[f.id] })),
    )
    assert.deepEqual(fs.readdirSync(dir), ['qwen-ready'])
  } finally {
    stop()
  }
  assert.equal(qwenReady(dir), false)
})

test('Произвольный текст, поля и посторонние коды модели не доходят до клиента', async (t) => {
  const dir = queue(t)
  let output = ''
  const stop = startQwenWorker(dir, async () => output)
  try {
    for (output of [
      'секретная строка',
      JSON.stringify({ focus: ['gap'], comment: 'секретная строка' }),
      JSON.stringify({ focus: ['limits'] }),
      JSON.stringify({ focus: ['gap', 'gap'] }),
      JSON.stringify({ focus: [] }),
      JSON.stringify({ focus: ['gap', 'sparse', 'before', 'timing'] }),
      JSON.stringify({ focus: ['нет такого идентификатора'] }),
    ]) {
      await assert.rejects(requestQwen(dir, facts), /не вернул допустимый список/)
      assert.deepEqual(fs.readdirSync(dir), ['qwen-ready'])
    }
  } finally {
    stop()
  }
})

test('Клиент повторно проверяет ответы из очереди, даже если их создал сторонний процесс', async (t) => {
  const dir = queue(t)
  fs.writeFileSync(path.join(dir, 'qwen-ready'), '1')
  for (const value of [{ error: 'сырой текст' }, { focus: ['limits'] }, { focus: ['gap'], extra: 1 }]) {
    const pending = requestQwen(dir, facts)
    const name = fs.readdirSync(dir).find((n) => n.endsWith('.qrequest'))!
    atomic(path.join(dir, name.replace(/\.qrequest$/, '.qresult')), value)
    await assert.rejects(pending, /не вернул допустимый список/)
  }
  assert.deepEqual(fs.readdirSync(dir), ['qwen-ready'])
})

test('Помощник отбрасывает просроченные и неподходящие команды, не запускает модель и не касается ИНВИТРО', async (t) => {
  const dir = queue(t)
  let calls = 0
  const stop = startQwenWorker(dir, async () => {
    calls++
    return ''
  })
  const base = (suffix: string) => path.join(dir, randomUUID() + suffix)
  try {
    const bad = base(''),
      expired = base(''),
      other = base('.request'),
      stale = base('.qresult')
    const packet = { created: Date.now(), facts: facts.slice(0, 2) }
    atomic(bad + '.qrequest', { ...packet, command: 'test' })
    atomic(expired + '.qrequest', { ...packet, created: Date.now() - 80_000 })
    atomic(other, { created: Date.now() })
    atomic(stale, { focus: ['gap'] })
    fs.utimesSync(stale, new Date(0), new Date(0))
    assert.deepEqual(await waitForFile(bad + '.qresult'), { error: 'input' })
    assert.deepEqual(await waitForFile(expired + '.qresult'), { error: 'timeout' })
    assert.ok(fs.existsSync(other))
    assert.equal(fs.existsSync(stale), false)
    assert.equal(calls, 0)
  } finally {
    stop()
  }
})

test('Ошибки запуска дают безопасное сообщение для HTTP без вывода процесса', async (t) => {
  const dir = queue(t)
  const stop = startQwenWorker(dir, async () => {
    throw Error('секретная строка')
  })
  try {
    await assert.rejects(requestQwen(dir, facts), (error) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, /Docker Desktop/)
      assert.doesNotMatch(error.message, /секретная строка/)
      assert.equal('code' in error, false)
      assert.equal('status' in error && error.status, 503)
      return true
    })
  } finally {
    stop()
  }
})

test('Помощник сообщает о занятости и отменяет запрос при отключении клиента', async (t) => {
  const dir = queue(t)
  let started = false
  let cancelled = false
  const stop = startQwenWorker(dir, async (_prompt, signal) => {
    started = true
    return new Promise((_, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true
          reject(Error('секретная строка'))
        },
        { once: true },
      ),
    )
  })
  try {
    const req = path.join(dir, randomUUID()),
      other = path.join(dir, randomUUID())
    const packet = { created: Date.now(), facts: facts.slice(0, 2) }
    atomic(req + '.qrequest', packet)
    const deadline = Date.now() + 3000
    while (!started && Date.now() < deadline) await delay(30)
    assert.equal(started, true)
    atomic(other + '.qrequest', packet)
    assert.deepEqual(await waitForFile(other + '.qresult'), { error: 'busy' })
    fs.unlinkSync(req + '.qrequest')
    const until = Date.now() + 3000
    while (!cancelled && Date.now() < until) await delay(30)
    assert.equal(cancelled, true)
    assert.equal(fs.existsSync(req + '.qresult'), false)
  } finally {
    stop()
  }
})
