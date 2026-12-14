import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'
import IntentRecognitionPanel from '../../src/components/intent/IntentRecognitionPanel.vue'
import type { ILLMService } from '@prompt-optimizer/core'

describe('intent panel integration', () => {
  it('keeps answer fields visible for later rounds and emits ready automatically after the third',async()=>{
    const analysis=(round:number)=>({taskType:'learning',goal:null,background:[],constraints:[],outputRequirements:[],missingInformation:[{field:`Field ${round}`,question:`Question ${round}?`,importance:'critical'}]})
    const sendMessageStructured=vi.fn()
    for(let i=1;i<=4;i++)sendMessageStructured.mockResolvedValueOnce({content:JSON.stringify(analysis(i))})
    const wrapper=mount(IntentRecognitionPanel,{props:{source:'Learn English',modelKey:'deepseek',llm:{sendMessageStructured} as unknown as ILLMService}})
    await (wrapper.vm as any).prepareOptimization();await flushPromises()
    for(let round=1;round<=3;round++){
      expect(wrapper.get('[data-testid="intent-clarification"]').text()).toContain(`Question ${round}?`)
      await wrapper.get('[data-testid="intent-answer-0"] textarea').setValue(`Answer ${round}`)
      await wrapper.get('[data-testid="provided-0"]').trigger('click')
      await wrapper.get('[data-testid="intent-continue"]').trigger('click');await flushPromises()
      if(round<3){
        expect(wrapper.find('textarea').exists()).toBe(true)
        expect(wrapper.emitted('ready')).toBeUndefined()
      }
    }
    expect(wrapper.find('[data-testid="intent-clarification"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="intent-round-limit"]').text()).toContain('three-round limit')
    expect(wrapper.emitted('ready')).toHaveLength(1)
    const context:any=wrapper.emitted('ready')![0][0]
    expect(context.clarifications.map((a:any)=>a.answer)).toEqual(['Answer 1','Answer 2','Answer 3'])
    expect(context.skippedClarification).toBe(true)
    wrapper.unmount()
  })
  it('renders extracted facts and missing information, without changing user input', async () => {
    const source = 'Learn Python'
    const sendMessageStructured = vi.fn().mockResolvedValue({ content: JSON.stringify({
      taskType: 'learning', goal: { value: 'Learn Python', evidence: 'Python' },
      background: [], constraints: [], outputRequirements: [],
      missingInformation: [{ field: 'Experience', question: 'Have you programmed before?', importance: 'optional' }],
    }) })
    const wrapper = mount(IntentRecognitionPanel, { props: {
      source, modelKey: 'kimi', llm: { sendMessageStructured } as unknown as ILLMService,
    } })
    await wrapper.get('[data-testid="intent-analyze"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="intent-result"]').text()).toContain('Learn Python')
    expect(wrapper.text()).toContain('Have you programmed before?')
    expect(wrapper.props('source')).toBe(source)
    expect(wrapper.emitted()).not.toHaveProperty('update:source')
    await wrapper.setProps({ source: 'Write an email' })
    expect(wrapper.find('[data-testid="intent-result"]').exists()).toBe(false)
    wrapper.unmount()
  })
  it('does not issue a request when no model is selected', async () => {
    const sendMessageStructured = vi.fn()
    const wrapper = mount(IntentRecognitionPanel, { props: {
      source: 'Learn Python', modelKey: '', llm: { sendMessageStructured } as unknown as ILLMService,
    } })
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(sendMessageStructured).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
