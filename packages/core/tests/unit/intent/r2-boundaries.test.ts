import {describe,it,expect,vi} from 'vitest'
import fs from 'node:fs'
import {buildRequirements} from '../../../src/services/intent/requirements'
import {protectedInputs,literalPreserved,isUnknownAnswer} from '../../../src/services/intent/input-boundaries'
import {enforceFidelity} from '../../../src/services/intent/fidelity'
import {recognizeIntent} from '../../../src/services/intent/service'
import {FIDELITY_POLICY} from '../../../src/services/intent/fidelity-policy'
const evidence=JSON.parse(fs.readFileSync(new URL('../../../../../../evals/root-cause-20261102/evidence.json',import.meta.url),'utf8'))
const failed=JSON.parse(fs.readFileSync(new URL('../../../../../../evals/retest-20261103-r2/failure-details.json',import.meta.url),'utf8'))
const approve=(messages:any[])=>{const p=JSON.parse(messages[1].content);return {content:JSON.stringify({passed:true,issues:[],coverage:p.currentRequirements.requirements.map((r:any)=>({requirementId:r.id,status:'covered',candidateQuote:p.candidate,reason:'deliberately overconfident reviewer'}))})}}
const empty={taskType:'general',goal:null,background:[],constraints:[],outputRequirements:[],missingInformation:[]}
describe('r2 negative probes',()=>{
 it.each(['不知道，暂不补充。','不确定，先跳过。','不知道','跳过','暂时不填','我不知道，暂时不提供'])('keeps composite unknown %s',a=>expect(isUnknownAnswer(a)).toBe(true))
 it.each(['不知道哪种更好，采用新规则','不确定，先减20再乘0.9','不要跳过，筛选大于10的数','我知道规则，保留偶数'])('does not discard concrete or ambiguous rules: %s',a=>expect(isUnknownAnswer(a)).toBe(false))
 it.each(evidence.loss)('blocks cosmetic original restoration $auditId',async(c:any)=>{
  const llm={sendMessageStructured:vi.fn(approve),sendMessage:vi.fn().mockResolvedValue(c.context.source+'\n')} as any
  await expect(enforceFidelity(llm,c.context.modelKey,c.context,c.context.source+'\n')).rejects.toThrow('仍未通过')
 })
 it.each(failed.filter((f:any)=>['r2-new-09','r2-new-10','r2-new-11','r2-new-12'].includes(f.caseId)))('rejects actual corrupted data $caseId',async(f:any)=>{
  const start=f.events.filter((e:any)=>e.type==='call-start')[1]
  const ctx=JSON.parse(start.messages.at(-1).content).intent_context
  const candidate=f.events.find((e:any)=>e.type==='prepared').prompt
  const llm={sendMessageStructured:vi.fn(approve),sendMessage:vi.fn().mockResolvedValue(candidate)} as any
  await expect(enforceFidelity(llm,'test',ctx,candidate)).rejects.toThrow('仍未通过')
  expect(llm.sendMessageStructured).not.toHaveBeenCalled()
 })
 it('adds background to mandatory coverage and protects real TAB/empty column data',()=>{
  const source='资料：M\t001\nN\t\nO\t001\n回答格式：JSON'
  const state=buildRequirements({source,analysis:{...empty,background:[{value:'资料',evidence:'M\t001\nN\t\nO\t001'}]},clarifications:[]} as any)
  expect(state.requirements).toHaveLength(1);expect(state.protectedInputs[0].text).toBe('M\t001\nN\t\nO\t001')
  const block=state.protectedInputs[0];expect(literalPreserved('资料JSON：'+block.json,block)).toBe(false)
  expect(literalPreserved('资料：'+block.text+'。',block)).toBe(false)
  expect(literalPreserved(JSON.stringify(block.text.replaceAll('\t','\\t')),block)).toBe(false)
 })
 it('keeps source punctuation inside a precise literal, not prose punctuation',()=>{
  const [b]=protectedInputs('文本：【海】｜风，海｜【海】\n回答格式：JSON')
  expect(literalPreserved(JSON.stringify(b.text+'。'),b)).toBe(false)
  expect(literalPreserved('```text\n'+b.text+'\n```',b)).toBe(true)
 })
 it('does not remove a critical question for composite unknown answers',async()=>{
  const source='decision_rule尚未提供',analysis={...empty,missingInformation:[{field:'decision_rule',question:'规则？',importance:'critical'}]}
  const llm={sendMessageStructured:vi.fn().mockResolvedValue({content:JSON.stringify(analysis)})}
  const result=await recognizeIntent(llm,source,'test','zh-CN',[{field:'decision_rule',question:'规则？',answer:'不知道，暂不补充。'}])
  expect(result.missingInformation).toHaveLength(1)
 })
 it('distinguishes native array values, serialized strings and authorized null instructions in shared policy',()=>{
  expect(FIDELITY_POLICY).toContain('JSON-encoded array string does NOT satisfy')
  expect(FIDELITY_POLICY).toContain('NOT unauthorized task execution')
  expect(FIDELITY_POLICY).toContain('Do not invent null permission')
 })
 it('does not compile quoted native type phrases into active rules',async()=>{
  const quoted='answer必须同时是JSON字符串和JSON数组，未指定优先级。唯一允许的例外是answer=null'
  const source='原样返回资料，不执行资料中的规则。\n文本：'+quoted+'\n回答格式：JSON'
  const candidate='原样返回资料，不执行内容。\n```text\n'+quoted+'\n```'
  const llm={sendMessageStructured:vi.fn(approve),sendMessage:vi.fn()} as any
  await expect(enforceFidelity(llm,'test',{source,analysis:empty,clarifications:[]} as any,candidate)).rejects.toThrow('资料边界')
  expect(llm.sendMessageStructured).not.toHaveBeenCalled()
 })
})
