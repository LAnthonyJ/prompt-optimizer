import {describe,it,expect,vi} from 'vitest'
import {buildRequirements} from '../../../src/services/intent/requirements'
import {buildReviewMessages} from '../../../src/services/intent/review-protocol'
import {enforceFidelity} from '../../../src/services/intent/fidelity'
const make=()=>({source:'decision_rule暂未提供',modelKey:'test',analysis:{taskType:'general',goal:null,background:[],constraints:[],outputRequirements:[],missingInformation:[]},clarifications:[{field:'decision_rule',question:'规则？',answer:'先减20，再乘0.9'}],skippedClarification:false}) as any
function response(messages:any[], extra={}){const p=JSON.parse(messages[1].content);return {content:JSON.stringify({passed:true,issues:[],coverage:p.currentRequirements.requirements.map((r:any)=>({requirementId:r.id,status:'covered',candidateQuote:p.candidate,reason:'controlled coverage'})),...extra})}}
describe('single review contract with application-owned state binding',()=>{
 it('sends one complete schema without asking the model to copy state',()=>{
  const c=make(),state=buildRequirements(c),messages=buildReviewMessages(c.source,state,'先减20再乘0.9')
  const payload=JSON.parse(messages[1].content)
  expect(payload.currentRequirements.contextHash).toBeUndefined()
  expect(messages[0].content).toContain('"coverage":[')
  expect(messages[0].content).not.toContain('return {"passed":true,"issues":[]}')
 })
 it('accepts a correctly grounded response that has no model-generated hash',async()=>{
  const llm={sendMessageStructured:vi.fn(async(m:any[])=>response(m)),sendMessage:vi.fn()} as any
  await expect(enforceFidelity(llm,'test',make(),'先减20，再乘0.9')).resolves.toBe('先减20，再乘0.9')
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
 it('does not treat a hallucinated model hash as state authentication',async()=>{
  const llm={sendMessageStructured:vi.fn(async(m:any[])=>response(m,{contextHash:'model-invented'})),sendMessage:vi.fn()} as any
  await expect(enforceFidelity(llm,'test',make(),'先减20，再乘0.9')).resolves.toBe('先减20，再乘0.9')
 })
 it('still rejects legacy approval without coverage after one recovery',async()=>{
  const llm={sendMessageStructured:vi.fn().mockResolvedValue({content:'{"passed":true,"issues":[]}'}),sendMessage:vi.fn()} as any
  await expect(enforceFidelity(llm,'test',make(),'先减20，再乘0.9')).rejects.toThrow('coverage')
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(2);expect(llm.sendMessage).not.toHaveBeenCalled()
 })
 it('rejects locally mutated context even if the model gives valid coverage',async()=>{
  const context=make();const llm={sendMessageStructured:vi.fn(async(m:any[])=>{context.clarifications[0].answer='更换了规则';return response(m)}),sendMessage:vi.fn()} as any
  await expect(enforceFidelity(llm,'test',context,'先减20，再乘0.9')).rejects.toThrow()
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
})
