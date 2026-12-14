export const requestContexts = new WeakMap<object, {signal?: AbortSignal; onStatus?: (status: string) => void}>()
// Shared across SDK instances in this page, never across accounts/tabs/processes.
const queues = new Map<string, { tail: Promise<void>; next: number }>()
export function retryDelay(headers: Headers, now = Date.now()): number {
  const ms = headers.get('retry-after-ms')
  if (ms !== null && ms.trim() && Number.isFinite(Number(ms)) && Number(ms) >= 0) return Number(ms)
  const value = headers.get('retry-after')
  if (value?.trim()) {
    const seconds = Number(value)
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
    const date = Number.isFinite(seconds) ? NaN : Date.parse(value)
    if (Number.isFinite(date)) return Math.max(0, date - now)
  }
  return 30000 + Math.random() * 1000
}
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** Retry only confirmed 429 responses, never uncertain timeouts/network failures. */
export function recoveryFetch(native: typeof fetch, key: string, interval = 21000, budget = 120000, status?: (text: string) => void): typeof fetch {
  return async (input, init) => {
    const state = (interval > 0 ? queues.get(key) : undefined) ?? { tail: Promise.resolve(), next: 0 }
    if (interval > 0) queues.set(key, state)
    status?.('排队等待模型调用')
    const previous = state.tail
    let release!: () => void
    state.tail = new Promise<void>(resolve => { release = resolve })
    const controller = new AbortController()
    const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const abort = () => controller.abort(caller?.reason)
    caller?.addEventListener('abort', abort, { once: true })
    if (caller?.aborted) abort()
    const timer = setTimeout(() => controller.abort(new Error('请求等待预算已耗尽；结果未确认，可能产生费用，请手动重试。')), budget)
    let handedOff = false
    const cleanup = () => { clearTimeout(timer); caller?.removeEventListener('abort', abort); void previous.then(release) }
    try {
      // Aborted queued entries retain their queue position until their predecessor ends.
      await new Promise<void>((resolve, reject) => {
        const stop = () => reject(controller.signal.reason)
        controller.signal.addEventListener('abort', stop, { once: true })
        if (controller.signal.aborted) { controller.signal.removeEventListener('abort', stop); reject(controller.signal.reason); return }
        void previous.then(() => { controller.signal.removeEventListener('abort', stop); resolve() })
      })
      await sleep(Math.max(0, state.next - Date.now()), controller.signal)
      for (let attempt = 0; ; attempt++) {
        status?.('正在请求模型')
        state.next = Date.now() + interval
        let response: Response
        try { response = await native(input, { ...init, signal: controller.signal }) }
        catch { throw new Error('请求中断或超时，结果未确认，可能产生费用；请手动重试。') }
        if (response.status !== 429 || attempt === 1) {
          if (!response.body) return response
          const reader = response.body.getReader()
          const body = new ReadableStream<Uint8Array>({
            async pull(stream) {
              try {
                const chunk = await reader.read()
                if (chunk.done) { stream.close(); cleanup() } else stream.enqueue(chunk.value)
              } catch { stream.error(new Error('响应读取中断，结果未确认，可能产生费用；请手动重试。')); cleanup() }
            },
            async cancel(reason) { try { await reader.cancel(reason) } finally { cleanup() } },
          })
          handedOff = true
          return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
        }
        const delay = Math.max(retryDelay(response.headers), state.next - Date.now())
        await response.body?.cancel()
        status?.('触发限流，正在等待恢复（最多一次重试）')
        await sleep(delay, controller.signal)
      }
    } finally {
      if (!handedOff) cleanup()
    }
  }
}
