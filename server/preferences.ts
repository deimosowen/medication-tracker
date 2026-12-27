import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Versioned } from '../shared/preferences.js'

// The journal's export, imports and restore process never touch these documents.
export class PreferenceFile<T> {
  private readonly file: string
  constructor(
    dir: string,
    name: 'profile' | 'overview',
    private schema: z.ZodType<T>,
    private initial: T,
  ) {
    this.file = path.join(dir, name + '.json')
  }
  read(): Versioned<T> {
    try {
      const file = fs.readFileSync(this.file, 'utf8')
      const data = z
        .strictObject({ rev: z.number().int().positive(), value: this.schema })
        .safeParse(JSON.parse(file))
      if (data.success) return { rev: data.data.rev, value: data.data.value }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT')
        return { rev: 0, value: structuredClone(this.initial) }
    }
    throw Object.assign(Error('Не удалось прочитать настройки. Сохранённый файл не изменён.'), {
      status: 500,
    })
  }
  write(revision: number, input: unknown): Versioned<T> {
    const parsed = this.schema.safeParse(input)
    if (!parsed.success) throw Error('Проверьте значения полей и формат настроек.')
    // Read after the request body arrives and write synchronously in this single process.
    const current = this.read()
    if (!Number.isSafeInteger(revision) || revision !== current.rev) {
      throw Object.assign(
        Error('Настройки изменились в другом окне. Обновите страницу и повторите изменение.'),
        { status: 409 },
      )
    }
    const next = { rev: current.rev + 1, value: parsed.data }
    const temp = this.file + '.' + randomUUID() + '.tmp'
    try {
      fs.writeFileSync(temp, JSON.stringify(next), { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true })
      fs.renameSync(temp, this.file)
    } finally {
      fs.rmSync(temp, { force: true })
    }
    return next
  }
}
