import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const id = randomBytes(8).toString('hex')
const project = 'mail-qa-' + id
const scratch = '.tmp/' + project
const file = scratch + '/base.yaml'
const extra = scratch + '/mail.yaml'
const image = 'mail-qa:' + id
const env = {
  ...process.env,
  JOURNAL_FIXTURE_DIR: scratch,
  JOURNAL_SENDER: 'test@example.invalid',
  JOURNAL_MAIL_IMAGE: image,
  JOURNAL_MAIL_RUN: 'delivery',
  JOURNAL_UID: '1000',
  JOURNAL_GID: '1000',
}
const compose = readFileSync('compose.yaml', 'utf8')
  .replaceAll('./data/', './' + scratch + '/')
  .replace('medication-tracker-journal:latest', image)
  .replace('127.0.0.1:4318:4318', '127.0.0.1:45494:45494')
  .replace('      BRIDGE_DIR: /bridge', '      PORT: 45494\n      BRIDGE_DIR: /bridge')
const overlay = readFileSync('compose.mail.yaml', 'utf8')
  .replace('build/server/mailer.js', 'mock-mailer.mjs')
  .replace('    networks: [outbound]', '    network_mode: none\n    tmpfs: ["/tmp:size=4m"]')
  .replace('      JOURNAL_SENDER:', '      ISOLATION_FIXTURE: "yes"\n      JOURNAL_SENDER:')
  .replace(/- "[^\n]*:\/run\/provider:ro"/, '- "./scripts/mock-mailer.mjs:/app/mock-mailer.mjs:ro"')
assert(!existsSync(scratch))
assert(
  !compose.includes('./data/') &&
    compose.includes('image: ' + image) &&
    compose.includes('127.0.0.1:45494:45494'),
)
assert(
  !overlay.includes('/run/provider') &&
    overlay.includes('network_mode: none') &&
    overlay.includes('/app/mock-mailer.mjs:ro'),
)
mkdirSync(scratch, { recursive: true, mode: 0o700 })
for (const path of ['store', 'access', 'bridge']) mkdirSync(scratch + '/' + path)
// The Linux runner may not share the container UID. Bind only the child directory,
// keeping its parent private and the disposable setup code readable by both UIDs.
if (process.platform === 'linux' && process.getuid() !== 1000) {
  writeFileSync(scratch + '/access/owner-code.txt', randomBytes(24).toString('base64url'), {
    flag: 'wx',
    mode: 0o644,
  })
}
writeFileSync(file, compose, { flag: 'wx' })
writeFileSync(extra, overlay, { flag: 'wx' })
function run(cmd, args, input) {
  const result = spawnSync(cmd, args, {
    input,
    env,
    stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
    windowsHide: true,
  })
  if (result.error || result.status !== 0) throw Error('Failed to run ' + cmd + ' ' + args[0])
}
const docker = (args, mail = true, input) =>
  run(
    'docker',
    [
      'compose',
      '--project-directory',
      '.',
      '-p',
      project,
      '-f',
      file,
      ...(mail ? ['-f', extra] : []),
      ...args,
    ],
    input,
  )
try {
  docker(['build', 'journal'], false)
  docker(['up', '-d', '--no-build', '--wait', 'db'], false)
  docker(['run', '--rm', '--no-deps', 'migrate'], false)
  docker(['up', '-d', '--no-build', '--wait', '--wait-timeout', '90'])
  docker(['run', '--rm', '--no-deps', 'migrate', 'node', 'build/server/migrate.js', '--verify'])
  run(process.execPath, ['scripts/check-mail.mjs'])
  docker(
    ['exec', '-T', '-e', 'ISOLATION_FIXTURE=yes', 'journal', 'node', '--input-type=module'],
    true,
    readFileSync('scripts/check-mail-db.mjs'),
  )
  docker(['run', '--rm', '--no-deps', 'migrate'])
  docker(['exec', '-T', 'db', 'sh', '-s'], true, readFileSync('deploy/verify-backup.sh'))
} finally {
  docker(['down', '--volumes'])
  spawnSync('docker', ['image', 'rm', image], { windowsHide: true })
}
