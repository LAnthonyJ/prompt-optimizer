import { flushPromises } from '@vue/test-utils'
import { effectScope, ref, nextTick } from 'vue'
import { describe, it, expect, vi } from 'vitest'
import type { ILLMService } from '@prompt-optimizer/core'
import { useIntentRecognition } from '../../src/composables/prompt/useIntentRecognition'

const content = JSON.stringify({ taskType: 'learning', goal: { value: 'Learn Python', evidence: 'Python' },
  background: [], constraints: [], outputRequirements: [], missingInformation: [] })

function setup(send = vi.fn().mockResolvedValue({ content })) {
  const source = ref('Learn Python')
  const model = ref('kimi')
  const scope = effectScope()
  const recognition = scope.run(() => useIntentRecognition({
    source: () => source.value, modelKey: () => model.value, language: () => 'en-US',
    llm: () => ({ sendMessageStructured: send }) as unknown as ILLMService,
  }))!
  return { source, model, scope, send, ...recognition }
}

describe('intent recognition request lifecycle', () => {
  it('clears completed analysis immediately when input or model changes', async () => {
    const state = setup()
    await state.analyze()
    expect(state.result.value?.taskType).toBe('learning')
    state.source.value = 'Learn Python in four weeks'
    expect(state.result.value).toBeNull()
    await state.analyze()
    state.model.value = 'different-model'
    expect(state.result.value).toBeNull()
    state.scope.stop()
  })
  it('discards in-flight results after editing and prevents duplicate calls', async () => {
    let resolve!: (value: { content: string }) => void
    const send = vi.fn(() => new Promise<{ content: string }>(done => { resolve = done }))
    const state = setup(send)
    const pending = state.analyze()
    await state.analyze()
    expect(send).toHaveBeenCalledTimes(1)
    state.source.value = 'Write an email'
    resolve({ content })
    await pending
    expect(state.result.value).toBeNull()
    expect(state.loading.value).toBe(false)
    state.scope.stop()
  })
  it('does not publish a result after the component scope is disposed', async () => {
    let resolve!: (value: { content: string }) => void
    const state = setup(vi.fn(() => new Promise<{ content: string }>(done => { resolve = done })))
    const pending = state.analyze()
    await flushPromises()
    state.scope.stop()
    resolve({ content })
    await pending
    expect(state.result.value).toBeNull()
  })
  it('shows invalid-response errors and permits retry', async () => {
    const state = setup(vi.fn().mockResolvedValueOnce({ content: '{}' }).mockResolvedValueOnce({ content: '{}' }).mockResolvedValueOnce({ content }))
    await state.analyze()
    expect(state.error.value).toBe('invalidResponse')
    await state.analyze()
    expect(state.error.value).toBeNull()
    expect(state.result.value?.taskType).toBe('learning')
    state.scope.stop()
  })
  it('handles connection failures without overwriting the input', async () => {
    const state = setup(vi.fn().mockRejectedValue(new Error('Unauthorized')))
    await state.analyze()
    await nextTick()
    expect(state.error.value).toBe('requestFailed')
    expect(state.source.value).toBe('Learn Python')
    state.scope.stop()
  })
})
