import {describe,it,expect,vi,afterEach} from 'vitest'
import fs from 'node:fs'
import {buildRequirements} from '../../../src/services/intent/requirements'
import {validateCoverage} from '../../../src/services/intent/coverage'
import {recognizeIntent,IntentResponseError} from '../../../src/services/intent/service'
import {enforceFidelity} from '../../../src/services/intent/fidelity'
const evidence=JSON.parse(fs.readFileSync(new URL('../../../../../../evals/root-cause-20261102/evidence.json',import.meta.url),'utf8'))
const analysis={taskType:'general',goal:null,background:[],constraints:[],outputRequirements:[],missingInformation:[]}
const context=(source='decision_rule暂未提供',answer='先减20，再乘0.9')=>({source,modelKey:'test',analysis,skippedClarification:false,clarifications:[{field:'decision_rule',question:'如何计算？',answer,questionId:'q1',fieldId:'decision_rule'}]}) as any
const approve=(messages:any[])=>{const p=JSON.parse(messages[1].content);return {content:JSON.stringify({passed:true,issues:[],contextHash:p.currentRequirements.contextHash,coverage:p.currentRequirements.requirements.map((r:any)=>({requirementId:r.id,status:'covered',candidateQuote:p.candidate,reason:'controlled reviewer response'}))})}}
afterEach(()=>vi.useRealTimers())
describe('requirement state and publication v2',()=>{
 it('resolves only an anchored unknown and retains the historical source',()=>{
  const state=buildRequirements(context());expect(state.bindings[0].status).toBe('requires_review');expect(state.sources[0].text).toContain('暂未提供');expect(state.answers[0].questionId).toBe('q1')
  expect(buildRequirements(context('明确先乘0.9')).bindings[0].status).toBe('requires_review')
  expect(buildRequirements(context(undefined,'不知道')).bindings[0].status).toBe('unknown')
 })
 it('binds a different answer to a different state token',()=>expect(buildRequirements(context()).contextHash).not.toBe(buildRequirements(context(undefined,'先乘0.9')).contextHash))
 it('permits an equivalent instruction without requiring the answer verbatim',async()=>{
  const llm={sendMessageStructured:vi.fn(approve),sendMessage:vi.fn()} as any
  expect(await enforceFidelity(llm,'test',context(),'计算时先扣除20，所得结果乘以0.9')).toContain('扣除20')
  expect(llm.sendMessage).not.toHaveBeenCalled()
 })
 it.each(evidence.loss)('blocks archived loss $auditId even when the model approves',async(c:any)=>{
  const llm={sendMessageStructured:vi.fn(approve),sendMessage:vi.fn().mockResolvedValue(c.context.source)} as any
  await expect(enforceFidelity(llm,c.context.modelKey,c.context,c.context.source)).rejects.toThrow('仍未通过')
  expect(llm.sendMessage.mock.calls.length).toBeLessThanOrEqual(1);expect(llm.sendMessageStructured.mock.calls.length).toBeLessThanOrEqual(2)
 })
 it('repairs a missing answer then checks the complete new candidate',async()=>{
  let n=0
  const llm={sendMessageStructured:vi.fn(async(m:any[])=>{const a=approve(m);if(!n++){const v=JSON.parse(a.content);v.coverage[0].status='missing';a.content=JSON.stringify(v)}return a}),sendMessage:vi.fn().mockResolvedValue('计算时先减20，再乘0.9')} as any
  expect(await enforceFidelity(llm,'test',context(),'请计算')).toContain('先减20')
 })
 it.each(['unknown','superseded','uncertain','missing'])('does not accept an unproven answer as %s',status=>{
  const state=buildRequirements(context());const c=[{requirementId:'answer-0',status,candidateQuote:'候选',reason:'test',answerIds:['answer-0']}]
  if(['unknown','superseded'].includes(status))expect(()=>validateCoverage(c,state.contextHash,state,'候选')).toThrow()
  else expect(validateCoverage(c,state.contextHash,state,'候选')[0].status).toBe(status)
 })
 it.each(['forged-quote','stale-state','missing-id','duplicate-id'])('rejects malformed coverage: %s',mode=>{
  const state=buildRequirements(context());let c:any[]=[{requirementId:'answer-0',status:'covered',candidateQuote:'候选',reason:'test'}]
  if(mode==='forged-quote')c[0].candidateQuote='不存在'
  if(mode==='missing-id')c=[]
  if(mode==='duplicate-id')c.push(c[0])
  expect(()=>validateCoverage(c,mode==='stale-state'?'old':state.contextHash,state,'候选')).toThrow()
 })
})
describe('intent bounded content recovery',()=>{
 it.each(evidence.intent)('diagnoses archived invalid response $auditId and stops at two',async(c:any)=>{
  const llm={sendMessageStructured:vi.fn().mockResolvedValue({content:c.calls[0].response})}
  try{await recognizeIntent(llm,c.payload.source,'test','zh-CN',c.payload.clarifications??[]);throw Error('unexpected success')}catch(e){expect(e).toBeInstanceOf(IntentResponseError);expect((e as IntentResponseError).attempts).toBe(2)}
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(2)
 })
 it.each(['not-json',JSON.stringify({...analysis,extra:'forbidden'}),JSON.stringify({...analysis,goal:{value:'x',evidence:'伪造'}})])('recovers once and revalidates the whole object',async bad=>{
  const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce({content:bad}).mockResolvedValueOnce({content:JSON.stringify(analysis)})}
  expect(await recognizeIntent(llm,'原文','test')).toEqual(analysis);expect(llm.sendMessageStructured).toHaveBeenCalledTimes(2)
 })
 it('does not retry ambiguous transport failures',async()=>{
  const llm={sendMessageStructured:vi.fn().mockRejectedValue(Error('network timeout'))};await expect(recognizeIntent(llm,'原文','test')).rejects.toThrow('network');expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
 it('enforces the 60 second budget even if the transport ignores abort',async()=>{
  vi.useFakeTimers();const llm={sendMessageStructured:vi.fn(()=>new Promise<any>(()=>{}))}
  const p=expect(recognizeIntent(llm,'原文','test')).rejects.toThrow('budget');await vi.advanceTimersByTimeAsync(60000);await p;expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
 it('does not call a model for pre-cancelled work',async()=>{
  const c=new AbortController();c.abort();const llm={sendMessageStructured:vi.fn()};await expect(recognizeIntent(llm,'原文','test','zh-CN',[],c.signal)).rejects.toThrow();expect(llm.sendMessageStructured).not.toHaveBeenCalled()
 })
})
