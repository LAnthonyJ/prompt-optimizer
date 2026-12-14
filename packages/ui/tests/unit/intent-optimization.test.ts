import { flushPromises } from '@vue/test-utils'
import { effectScope, ref } from 'vue'
import { describe, it, expect, vi } from 'vitest'
import type { ILLMService, IntentAnalysis } from '@prompt-optimizer/core'
import { useIntentOptimization } from '../../src/composables/prompt/useIntentOptimization'

const complete = (): IntentAnalysis => ({ taskType: 'learning', goal: { value: 'Make a plan', evidence: 'plan' },
  background: [], constraints: [], outputRequirements: [], missingInformation: [] })
const incomplete = (): IntentAnalysis => ({ ...complete(), missingInformation: [{ field: 'Subject', question: 'Which subject?', importance: 'critical' }] })
const response = (analysis: IntentAnalysis) => ({ content: JSON.stringify(analysis) })
function setup(send = vi.fn().mockResolvedValue(response(complete()))) {
  const source = ref('Make a plan'); const model = ref('kimi'); const scope = effectScope()
  const state = scope.run(() => useIntentOptimization({ source: () => source.value, modelKey: () => model.value,
    language: () => 'en-US', llm: () => ({ sendMessageStructured: send }) as unknown as ILLMService }))!
  return { ...state, source, model, scope, send }
}

describe('intent-to-optimization workflow', () => {
  it('analyzes automatically and reuses the analysis for unchanged input', async () => {
    const state = setup()
    expect((await state.prepare())?.analysis.taskType).toBe('learning')
    await state.prepare()
    expect(state.send).toHaveBeenCalledTimes(1)
    state.scope.stop()
  })
  it('pauses on critical gaps, merges user answers and reclassifies before continuing', async () => {
    const after = { ...complete(), taskType: 'coding' as const, constraints: [{ value: 'Python', evidence: 'Python' }] }
    const state = setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockResolvedValueOnce(response(after)))
    expect(await state.prepare()).toBeNull()
    expect(state.awaitingClarification.value).toBe(true)
    expect(await state.submitAnswers()).toBeNull()
    state.drafts.value[0] = 'Python'
    const context = await state.submitAnswers()
    expect(context?.analysis.taskType).toBe('coding')
    expect(context?.clarifications[0].answer).toBe('Python')
    expect(state.source.value).toBe('Make a plan')
    expect(state.send).toHaveBeenCalledTimes(2)
    state.scope.stop()
  })
  it('skips without inventing an answer or adding another analysis request', async () => {
    const state = setup(vi.fn().mockResolvedValue(response(incomplete())))
    await state.prepare()
    state.drafts.value[0] = 'Unsubmitted draft'
    const context = await state.prepare(true)
    expect(context?.skippedClarification).toBe(true)
    expect(context?.clarifications).toEqual([])
    expect(state.send).toHaveBeenCalledTimes(1)
    state.scope.stop()
  })
  it('accumulates three rounds and automatically continues with remaining critical gaps', async () => {
    const state = setup(vi.fn().mockResolvedValue(response(incomplete())))
    await state.prepare()
    for (let round = 1; round <= 3; round++) {
      state.drafts.value[0] = `Answer ${round}`
      const context = await state.submitAnswers()
      expect(state.completedRounds.value).toBe(round)
      expect(state.clarifications.value.map(a => a.answer)).toEqual(Array.from({length:round},(_,i)=>`Answer ${i+1}`))
      expect(JSON.parse(state.send.mock.calls[round][0][1].content).clarifications).toHaveLength(round)
      if(round < 3) {
        expect(context).toBeNull()
        expect(state.awaitingClarification.value).toBe(true)
        expect(state.drafts.value).toEqual([''])
      } else {
        expect(context?.skippedClarification).toBe(true)
        expect(context?.clarifications).toHaveLength(3)
        expect(state.awaitingClarification.value).toBe(false)
      }
    }
    expect(state.limitReached.value).toBe(true)
    expect(await state.submitAnswers()).toBeNull()
    expect(await state.prepare()).not.toBeNull()
    expect(state.send).toHaveBeenCalledTimes(4)
    state.scope.stop()
  })
  it('shows newly identified critical questions and skips with all prior answers', async () => {
    const next={...incomplete(),missingInformation:[{field:'Time',question:'How long?',importance:'critical' as const}]}
    const state=setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockResolvedValueOnce(response(next)))
    await state.prepare();state.drafts.value[0]='Python';await state.submitAnswers()
    expect(state.questions.value[0].question).toBe('How long?')
    state.drafts.value[0]='Unsubmitted'
    expect((await state.prepare(true))?.clarifications.map(a=>a.answer)).toEqual(['Python'])
    expect(state.send).toHaveBeenCalledTimes(2)
    state.scope.stop()
  })
  it('does not count or duplicate failed submissions when retried through optimize',async()=>{
    const state=setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response(incomplete())))
    await state.prepare();state.drafts.value[0]='Python';await state.submitAnswers()
    expect(state.completedRounds.value).toBe(0)
    state.drafts.value[0]='GRE'
    expect(await state.prepare()).toBeNull()
    expect(state.completedRounds.value).toBe(1)
    expect(state.clarifications.value.map(a=>a.answer)).toEqual(['GRE'])
    state.scope.stop()
  })
  it('does not block for optional preferences', async () => {
    const state = setup(vi.fn().mockResolvedValue(response({ ...complete(), missingInformation: [{ field: 'Tone', question: 'Which tone?', importance: 'optional' }] })))
    expect(await state.prepare()).not.toBeNull()
    expect(state.awaitingClarification.value).toBe(false)
    state.scope.stop()
  })
  it('retains prior rounds while replacing a failed later answer without duplication',async()=>{
    const state=setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockResolvedValueOnce(response(incomplete())).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(response(complete())))
    await state.prepare();state.drafts.value[0]='First';await state.submitAnswers()
    state.drafts.value[0]='Second';await state.submitAnswers()
    expect(state.completedRounds.value).toBe(1)
    expect(state.drafts.value[0]).toBe('Second')
    state.drafts.value[0]='Second revised'
    const context=await state.submitAnswers()
    expect(context?.clarifications.map(a=>a.answer)).toEqual(['First','Second revised'])
    expect(state.completedRounds.value).toBe(2)
    state.source.value='New request'
    expect(state.completedRounds.value).toBe(0)
    expect(state.clarifications.value).toEqual([])
    state.scope.stop()
  })
  it('resets answers on edits and rejects delayed results without starting optimization', async () => {
    let resolve!: (value: { content: string }) => void
    const state = setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockImplementationOnce(() => new Promise(done => { resolve = done })))
    await state.prepare()
    state.drafts.value[0] = 'Python'
    const pending = state.submitAnswers()
    await flushPromises()
    state.source.value = 'New request'
    resolve(response(complete()))
    expect(await pending).toBeNull()
    expect(state.clarifications.value).toEqual([])
    expect(state.awaitingClarification.value).toBe(false)
    state.scope.stop()
  })
  it('keeps answer drafts after failed reanalysis so the user can retry', async () => {
    const state = setup(vi.fn().mockResolvedValueOnce(response(incomplete())).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(response(complete())))
    await state.prepare()
    state.drafts.value[0] = 'Python'
    expect(await state.submitAnswers()).toBeNull()
    expect(state.error.value).toBe('requestFailed')
    expect(state.drafts.value[0]).toBe('Python')
    expect(await state.submitAnswers()).not.toBeNull()
    state.scope.stop()
  })
})
