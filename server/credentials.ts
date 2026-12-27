import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export const verifierPattern = /^scrypt-v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/
function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}
export function suitable(password: string) {
  const n = Array.from(password).length
  return n >= 15 && n <= 128 && !!password.trim()
}
export async function createVerifier(password: string) {
  if (!suitable(password)) throw Error('Пароль должен содержать от 15 до 128 символов.')
  const salt = randomBytes(16)
  const key = await derive(password, salt)
  return ['scrypt-v1', salt.toString('base64url'), key.toString('base64url')].join('$')
}
export async function match(password: string, stored: string) {
  const m = verifierPattern.exec(stored)
  if (!m || Array.from(password).length > 128) return false
  return timingSafeEqual(
    await derive(password, Buffer.from(m[1], 'base64url')),
    Buffer.from(m[2], 'base64url'),
  )
}

export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const recoveryCode = () => randomBytes(24).toString('base64url')
export const recoveryDigest = (s: string) => digest('recover/' + s.trim())
export function loginName(input: string) {
  const name = input.trim().normalize('NFC').toLowerCase()
  if (name.length > 254) return ''
  if (/^[a-zа-яё0-9][a-zа-яё0-9_.-]{2,47}$/u.test(name)) return name
  if (/^[^\s@<>\x00-\x1f\x7f]+@[^\s@<>.\x00-\x1f\x7f]+(?:\.[^\s@<>.\x00-\x1f\x7f]+)+$/u.test(name))
    return name
  return ''
}
