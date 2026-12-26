import { readdirSync } from 'node:fs'
for (const file of readdirSync(new URL('./', import.meta.url))
  .filter((s) => s.endsWith('.test.ts'))
  .sort()) {
  await import(new URL(file, import.meta.url).href)
}
