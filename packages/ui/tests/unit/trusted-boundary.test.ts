import {mount,flushPromises} from '@vue/test-utils'
import {effectScope} from 'vue'
import {describe,it,expect,vi} from 'vitest'
import IntentRecognitionPanel from '../../src/components/intent/IntentRecognitionPanel.vue'
import {useIntentOptimization} from '../../src/composables/prompt/useIntentOptimization'
const empty={taskType:'general',goal:null,background:[],constraints:[],outputRequirements:[],missingInformation:[]}
describe('V3 user confirmation controls',()=>{
 it('binds ordinary information to its own generated missing field, without selecting an old requirement',async()=>{
  const scope=effectScope(),first={...empty,missingInformation:[{field:'期限',question:'期限？',importance:'critical'}]}
  const sendMessageStructured=vi.fn().mockResolvedValueOnce({content:JSON.stringify(first)}).mockResolvedValueOnce({content:JSON.stringify(empty)})
  const state=scope.run(()=>useIntentOptimization({source:()=> '制定学习计划',modelKey:()=> 'test',language:()=> 'zh-CN',llm:()=>({sendMessageStructured} as any),inputs:()=>({confirmed:true,slots:[],renderMode:'text'})}))!
  await state.prepare();state.drafts.value[0]='四周';state.provided.value[0]=true
  const context=await state.submitAnswers()
  expect(context?.boundary?.authorizations[0].targetRequirementIds).toEqual([`pending:${context?.clarifications[0].fieldId}`])
  expect(context?.analysis?.missingInformation).toEqual([])
  scope.stop()
 })
 it('does not call the model until suggested input ranges are confirmed',async()=>{
  const sendMessageStructured=vi.fn().mockResolvedValue({content:JSON.stringify(empty)})
  const wrapper=mount(IntentRecognitionPanel,{props:{source:'读取城市。\nCONTENT: 松城\nOUTPUT: JSON',modelKey:'test',llm:{sendMessageStructured} as any}})
  expect(await (wrapper.vm as any).prepareOptimization()).toBeNull();expect(sendMessageStructured).not.toHaveBeenCalled()
  await wrapper.get('[data-testid="confirm-input-boundaries"]').trigger('click');await flushPromises()
  const c=await (wrapper.vm as any).prepareOptimization()
  expect(c.boundary.version).toBe(3);expect(c.boundary.inputSlots[0].text).toBe('松城');expect(c.boundary.inputSlots[0].role).toBe('active')
  wrapper.unmount()
 })
 it('keeps separate raw input byte-for-byte on request failure',async()=>{
  const sendMessageStructured=vi.fn().mockRejectedValue(Error('network failure'))
  const wrapper=mount(IntentRecognitionPanel,{props:{source:'取第二列',modelKey:'test',llm:{sendMessageStructured} as any}})
  const text='M\t001\nN\t\n';await wrapper.get('[data-testid="raw-input"] textarea').setValue(text)
  await (wrapper.vm as any).prepareOptimization();await flushPromises()
  expect((wrapper.get('[data-testid="raw-input"] textarea').element as HTMLTextAreaElement).value).toBe(text)
  wrapper.unmount()
 })
 it('creates authorization only from explicit target selection and information confirmation',async()=>{
  const scope=effectScope(),source='decision_rule尚未提供'
  const first={...empty,constraints:[{value:source,evidence:source}],missingInformation:[{field:'规则',question:'提供规则？',importance:'critical'}]}
  const sendMessageStructured=vi.fn().mockResolvedValueOnce({content:JSON.stringify(first)}).mockResolvedValueOnce({content:JSON.stringify(empty)})
  const state=scope.run(()=>useIntentOptimization({source:()=>source,modelKey:()=> 'test',language:()=> 'zh-CN',llm:()=>({sendMessageStructured} as any),inputs:()=>({confirmed:true,slots:[],renderMode:'text'})}))!
  await state.prepare();state.drafts.value[0]='7';state.provided.value[0]=true;state.operations.value[0]='correct'
  expect(state.canSubmit.value).toBe(false)
  state.selectedTargets.value[0]=[state.targetOptions.value[0].value]
  const context=await state.submitAnswers()
  expect(context?.boundary?.authorizations[0].operation).toBe('correct')
  expect(context?.boundary?.authorizations[0].targetRequirementIds).toEqual(state.selectedTargets.value[0])
  expect(context?.clarifications[0].fieldId).not.toBe('规则');scope.stop()
 })
})
