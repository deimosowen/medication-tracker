import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { PreferenceFile } from '../server/preferences.js'
import { Store } from '../server/store.js'
import { plusDays, today } from '../shared/dates.js'
import { blankProfile, defaultDashboard, profileSchema, dashboardSchema } from '../shared/preferences.js'

function files(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prefs-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const profile = () => new PreferenceFile(dir, 'profile', profileSchema, blankProfile)
  const dashboard = () => new PreferenceFile(dir, 'overview', dashboardSchema, defaultDashboard)
  return { dir, profile, dashboard }
}

test('Профиль и настройки не создают файлов при чтении, сохраняют разные версии и не меняют журнал', (t) => {
  const { dir, profile, dashboard } = files(t)
  assert.deepEqual(profile().read(), { rev: 0, value: blankProfile })
  assert.deepEqual(dashboard().read(), { rev: 0, value: defaultDashboard })
  assert.deepEqual(fs.readdirSync(dir), [])
  const journal = new Store(dir)
  const old = structuredClone(journal.db)
  const saved = profile().write(0, {
    ...blankProfile,
    firstName: '  Макет  ',
    email: ['demo', 'example.org'].join('@'),
  })
  assert.equal(saved.value.firstName, 'Макет')
  assert.deepEqual(profile().read(), saved)
  const cards = { indicators: ['text:показатель', 'CODE1'], showLevel: false }
  assert.deepEqual(dashboard().write(0, cards), { value: cards, rev: 1 })
  assert.deepEqual(dashboard().read().value, cards)
  assert.deepEqual(journal.db, old)
  journal.commit(0, () => {})
  journal.commit(1, () => {}, 'restore')
  assert.equal(fs.readFileSync(journal.file, 'utf8').includes('Макет'), false)
  for (const name of fs.readdirSync(path.join(dir, 'backups'))) {
    const data = fs.readFileSync(path.join(dir, 'backups', name), 'utf8')
    assert.doesNotMatch(data, /Макет|CODE1|example\.org/)
  }
  assert.deepEqual(profile().read(), saved)
  const cleared = profile().write(1, blankProfile)
  assert.deepEqual(cleared, { value: blankProfile, rev: 2 })
  assert.deepEqual(dashboard().read(), { value: cards, rev: 1 })
  assert.deepEqual(
    fs.readdirSync(dir).filter((p) => p.endsWith('.tmp')),
    [],
  )
  if (process.platform !== 'win32')
    assert.equal(fs.statSync(path.join(dir, 'profile.json')).mode & 0o777, 0o600)
})
test('Устаревшая вкладка не может заменить обновлённый профиль или выбор показателей', (t) => {
  const { profile, dashboard } = files(t)
  const old = profile().read()
  const next = profile().write(0, { ...blankProfile, firstName: 'Пример' })
  assert.throws(() => profile().write(old.rev, old.value), { status: 409 })
  assert.deepEqual(profile().read(), next)
  const visible = dashboard().write(0, { showLevel: true, indicators: [] })
  assert.throws(() => dashboard().write(0, defaultDashboard), { status: 409 })
  assert.deepEqual(dashboard().read(), visible)
})
test('Настройки принимают только ожидаемые поля, уникальные коды и корректные необязательные контакты', (t) => {
  const { profile, dashboard } = files(t)
  for (const bad of [
    { email: 'invalid' },
    { phone: '++123' },
    { birthDate: '2001-02-29' },
    { birthDate: plusDays(today(), 1) },
    { lastName: 'а'.repeat(101) },
    { firstName: 'a\nb' },
    { token: 'ignored' },
  ]) {
    assert.throws(() => profile().write(0, { ...blankProfile, ...bad }), /Проверьте/)
  }
  for (const bad of [
    { indicators: ['a', 'a'] },
    { indicators: [''] },
    { indicators: 42 },
    { showLevel: 'yes' },
    { name: 'other' },
  ]) {
    assert.throws(() => dashboard().write(0, { ...defaultDashboard, ...bad }), /Проверьте/)
  }
  assert.equal(profile().read().rev, 0)
  assert.equal(dashboard().read().rev, 0)
  const next = { ...blankProfile, birthDate: '2000-02-29', phone: '+1 (555) 010-0101' }
  assert.deepEqual(profile().write(0, next).value, next)
})
test('Повреждённые настройки не заменяются пустым профилем при чтении или сохранении', (t) => {
  const { dir, profile } = files(t)
  const pathToFile = path.join(dir, 'profile.json')
  for (const bad of ['{', '{"rev":1,"value":{"unknown":"example"}}']) {
    fs.writeFileSync(pathToFile, bad)
    assert.throws(() => profile().read(), { status: 500 })
    assert.throws(() => profile().write(0, blankProfile), { status: 500 })
    assert.equal(fs.readFileSync(pathToFile, 'utf8'), bad)
  }
})
