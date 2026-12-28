import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const id = randomBytes(8).toString('hex')
const project = 'journal-qa-' + id
const scratch = '.tmp/' + project
const file = scratch + '/compose.yaml'
const image = 'journal-test:' + id
const env = { ...process.env, JOURNAL_FIXTURE_DIR: scratch }
const compose = readFileSync('compose.yaml', 'utf8')
  .replaceAll('./data/', './' + scratch + '/')
  .replace('medication-tracker-journal:latest', image)
  .replace('127.0.0.1:4318:4318', '127.0.0.1:45493:45493')
  .replace('      BRIDGE_DIR: /bridge', '      PORT: 45493\n      BRIDGE_DIR: /bridge')
assert(!existsSync(scratch))
assert(
  !compose.includes('./data/') &&
    compose.includes('image: ' + image) &&
    compose.includes('127.0.0.1:45493:45493'),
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
function run(cmd, args, input) {
  const result = spawnSync(cmd, args, {
    input,
    env,
    stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
    windowsHide: true,
  })
  if (result.error || result.status !== 0) throw Error('Failed to run ' + cmd + ' ' + args[0])
}
const docker = (args, input) =>
  run('docker', ['compose', '--project-directory', '.', '-p', project, '-f', file, ...args], input)
try {
  docker(['build', 'journal'])
  docker(['up', '-d', '--wait', '--wait-timeout', '150', 'db'])
  // Run on a new, empty fixture before bootstrapping its actual accounts.
  docker(
    [
      'run',
      '--rm',
      '--no-deps',
      '-T',
      '-e',
      'ISOLATION_FIXTURE=yes',
      'migrate',
      'node',
      '--input-type=module',
    ],
    readFileSync('test/migrations.pg.mjs'),
  )
  docker(['up', '--no-build', '-d', '--wait', '--wait-timeout', '150'])
  docker(['run', '--rm', '--no-deps', 'migrate', 'node', 'build/server/migrate.js', '--verify'])
  docker(
    ['exec', '-T', '-e', 'ISOLATION_FIXTURE=yes', 'journal', 'node', '--input-type=module'],
    readFileSync('scripts/check-isolation.mjs'),
  )
  run(process.execPath, ['scripts/check-accounts.mjs', '--fixture', '--activate'])
  docker(['run', '--rm', '--no-deps', 'migrate'])
  docker(['exec', '-T', 'db', 'sh', '-s'], readFileSync('deploy/verify-backup.sh'))
} finally {
  // The project and all its volumes were created under the random fixture name above.
  docker(['down', '--volumes'])
  spawnSync('docker', ['image', 'rm', image], { windowsHide: true })
}
