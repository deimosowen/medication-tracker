type Window = { until: number; remaining: number; imports: number; pending: number }
const busy = () => Object.assign(Error('Слишком много запросов. Повторите через минуту.'), { status: 429 })
export function requestLimits() {
  const windows = new Map<string, Window>()
  let sweep = 0
  let big = 0
  return function reserve(id: string, path: string, post: boolean) {
    const now = Date.now()
    if (now >= sweep) {
      sweep = now + 60000
      for (const [key, value] of windows) if (value.until <= now && !value.pending) windows.delete(key)
    }
    let bucket = windows.get(id)
    if (!bucket) {
      if (windows.size >= 12000) throw busy()
      bucket = { until: now + 60000, remaining: 300, imports: 8, pending: 0 }
      windows.set(id, bucket)
    } else if (bucket.until <= now) {
      Object.assign(bucket, { until: now + 60000, remaining: 300, imports: 8 })
    }
    const large = post && (path === '/api/sheet' || path === '/api/restore')
    const cost = post ? 3 : path === '/api/data' ? 2 : 1
    if (bucket.remaining < cost || bucket.pending >= 6 || (large && (!bucket.imports || big >= 2)))
      throw busy()
    bucket.remaining -= cost
    bucket.pending++
    if (large) {
      bucket.imports--
      big++
    }
    return () => {
      bucket.pending--
      if (large) big--
    }
  }
}
