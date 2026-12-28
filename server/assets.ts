import { clientSettings, instance } from './instance.js'
import fs from 'node:fs'
import path from 'node:path'
import type { ServerResponse } from 'node:http'
import type { Principal } from './database.js'
import { digest } from './credentials.js'
import { fail, type Send } from './http.js'

export function createAssets(send: Send, remote: boolean) {
  const root = path.resolve('dist')
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
  }
  // Only these exact icon paths are public. Fonts, scripts and account data still need a session.
  const icons = new Map([
    ['/icon.svg', 'image/svg+xml'],
    ['/favicon.ico', 'image/x-icon'],
    ['/apple-touch-icon.png', 'image/png'],
  ])
  function serveIcon(pathname: string, res: ServerResponse) {
    const mime = icons.get(pathname)
    if (!mime) return false
    send(res, 200, fs.readFileSync(path.join(root, pathname)), mime)
    return true
  }
  function serveFile(p: string, res: ServerResponse, user?: Principal) {
    const f = path.resolve(root, p === '/' ? 'index.html' : '.' + p)
    const mime = types[path.extname(f)]
    if (!f.startsWith(root + path.sep) || !mime || !fs.existsSync(f) || !fs.statSync(f).isFile())
      throw fail('Файл не найден', 404)
    if (user && f === path.join(root, 'index.html')) {
      const meta =
        clientSettings() +
        (remote ? '<meta name="medlog-remote" content="1">' : '') +
        '<meta name="journal-context" content="' +
        user.context +
        '">' +
        '<meta name="journal-role" content="' +
        (user.owner ? 'owner' : 'member') +
        '">' +
        '<meta name="journal-scope" content="' +
        digest(user.id).slice(0, 20) +
        '">'
      const html = fs
        .readFileSync(f, 'utf8')
        .replace('<head>', '<head>' + meta)
        .replace('<title>MedLog</title>', '<title>' + instance.name + '</title>')
        .replace('content="no-referrer"', 'content="same-origin"')
      return send(res, 200, Buffer.from(html), mime)
    }
    send(res, 200, fs.readFileSync(f), mime)
  }
  return { serveIcon, serveFile }
}
