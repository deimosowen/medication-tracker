import http from 'node:http'
import { Database } from './database.js'
const socketPath = process.env.MEDLOG_SOCKET
const origin = process.env.MEDLOG_ORIGIN
if (socketPath && origin) {
  const database = new Database()
  try {
    await database.ready()
  } finally {
    await database.close()
  }
}
const request = http.get(
  socketPath && origin
    ? { socketPath, path: '/', headers: { Host: new URL(origin).host } }
    : { hostname: '127.0.0.1', port: Number(process.env.PORT ?? 4318), path: '/health' },
  (res) => {
    res.resume()
    process.exitCode = res.statusCode === 200 ? 0 : 1
  },
)
request.on('error', () => {
  process.exitCode = 1
})
request.setTimeout(3000, () => request.destroy())
