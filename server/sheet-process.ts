import { instance } from './instance.js'
import { fork } from 'node:child_process'
import { resolve } from 'node:path'
import type { Db } from '../shared/model.js'
import type { Preview } from './sheet.js'

type Result = { data: Preview } | { error: string }
let working = false
export async function previewSheet(input: Buffer, db: Db): Promise<Preview> {
  if (working)
    throw Object.assign(Error('Идёт обработка другой таблицы. Повторите через несколько секунд.'), {
      status: 429,
    })
  working = true
  try {
    return await new Promise<Preview>((resolvePreview, reject) => {
      const task = fork(new URL('./sheet-task.js', import.meta.url), [], {
        execArgv: [
          '--max-old-space-size=160',
          '--permission',
          '--allow-fs-read=' + resolve('build'),
          '--allow-fs-read=' + resolve('node_modules'),
          '--allow-fs-read=' + resolve('package.json'),
        ],
        env: { TZ: process.env.TZ ?? 'UTC', NODE_ENV: 'production' },
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      })
      let done = false
      const finish = (result?: Result) => {
        if (done) return
        done = true
        clearTimeout(timer)
        if (task.exitCode === null && !task.killed) task.kill('SIGKILL')
        if (result && 'data' in result) resolvePreview(result.data)
        else
          reject(
            Error(
              result?.error || 'Не удалось обработать таблицу. Проверьте файл или разделите его на части.',
            ),
          )
      }
      const timer = setTimeout(() => finish(), 15000)
      task.once('error', () => finish())
      task.once('exit', () => finish())
      task.once('message', finish)
      task.send({ input, db, options: instance.imports }, (error) => {
        if (error) finish()
      })
    })
  } finally {
    working = false
  }
}
