import { describe,it,expect,vi,afterEach } from 'vitest'
import { recoveryFetch,retryDelay } from '../../../src/services/llm/adapters/recovery-fetch'
afterEach(()=>vi.useRealTimers())
describe('bounded request recovery',()=>{
  it('parses delay formats without retrying early',()=>{
    expect(retryDelay(new Headers({'retry-after':'2'}))).toBe(2000)
    expect(retryDelay(new Headers({'retry-after-ms':'1500'}))).toBe(1500)
    expect(retryDelay(new Headers({'retry-after':new Date(10000).toUTCString()}),5000)).toBe(5000)
  })
  it('retries a confirmed 429 only once',async()=>{
    vi.useFakeTimers()
    const native=vi.fn().mockResolvedValueOnce(new Response('{}',{status:429,headers:{'retry-after':'2'}})).mockResolvedValue(new Response('ok'))
    const result=recoveryFetch(native,'retry-test',0)('https://example.test')
    await vi.advanceTimersByTimeAsync(1999)
    expect(native).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await (await result).text()).toBe('ok')
    expect(native).toHaveBeenCalledTimes(2)
  })
  it('never replays an uncertain network failure',async()=>{
    const native=vi.fn().mockRejectedValue(new Error('network'))
    await expect(recoveryFetch(native,'network-test',0)('https://example.test')).rejects.toThrow('可能产生费用')
    expect(native).toHaveBeenCalledTimes(1)
  })
  it('does not retry authentication errors',async()=>{
    const native=vi.fn().mockResolvedValue(new Response('{}',{status:401}))
    const r=await recoveryFetch(native,'auth-test',0)('https://example.test');await r.text()
    expect(r.status).toBe(401);expect(native).toHaveBeenCalledTimes(1)
  })
  it('cancels before transmission without sending a request',async()=>{
    const controller=new AbortController();controller.abort(new Error('cancel'))
    const native=vi.fn()
    await expect(recoveryFetch(native,'cancel-test',0)('https://example.test',{signal:controller.signal})).rejects.toThrow('cancel')
    expect(native).not.toHaveBeenCalled()
  })
  it('respects a long Retry-After by ending at the budget instead of retrying early',async()=>{
    vi.useFakeTimers()
    const native=vi.fn().mockResolvedValue(new Response('{}',{status:429,headers:{'retry-after':'60'}}))
    const result=recoveryFetch(native,'budget-test',0,1000)('https://example.test')
    const assertion=expect(result).rejects.toThrow('预算')
    await vi.advanceTimersByTimeAsync(1000);await assertion
    expect(native).toHaveBeenCalledTimes(1)
  })
  it('shares a queue across client instances for one configuration',async()=>{
    vi.useFakeTimers()
    const native=vi.fn(async()=>new Response('ok'))
    const first=recoveryFetch(native,'queue-test',1000)('https://example.test');await vi.advanceTimersByTimeAsync(0)
    await (await first).text()
    const second=recoveryFetch(native,'queue-test',1000)('https://example.test')
    await vi.advanceTimersByTimeAsync(999);expect(native).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1);await (await second).text();expect(native).toHaveBeenCalledTimes(2)
  })
})
