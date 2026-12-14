import {describe,it,expect} from 'vitest'
import {buildRequirements} from '../../../src/services/intent/requirements'
import {validateCoverage} from '../../../src/services/intent/coverage'
import {classifyAnswer} from '../../../src/services/intent/input-boundaries'
const analysis={taskType:'general',goal:null,background:[],constraints:[{value:'甲未知',evidence:'参数甲尚未提供'},{value:'乙未知',evidence:'参数乙尚未提供'}],outputRequirements:[],missingInformation:[]}
const context=()=>({source:'参数甲尚未提供。参数乙尚未提供。',analysis,modelKey:'test',skippedClarification:true,clarifications:[{field:'乙',fieldId:'field-b',questionId:'q-b',question:'乙？',answer:'7',confirmedProvided:true}],boundary:{version:3,sourceRevision:'参数甲尚未提供。参数乙尚未提供。',inputsConfirmed:true,inputSlots:[],questionBindings:[],authorizations:[],renderMode:'text'}}) as any
describe('program-owned supersession authorization',()=>{
 it.each(['I do not know',"I don't know","I'm not sure",'skip for now','I do not know, skip for now','不知道，暂不补充。','不確定，先跳過。'])('keeps unknown: %s',text=>expect(classifyAnswer(text,true)).toBe('unknown'))
 it('does not equate nonempty to provided',()=>expect(classifyAnswer('7')).toBe('ambiguous'))
 it('resolves a program-owned missing field without superseding any source fact',()=>{
  const c=context()
  c.boundary.questionBindings=[{questionId:'q-b',fieldId:'field-b',fieldLabel:'乙',question:'乙？',targetRequirementIds:['pending:field-b'],confirmedBy:'user'}]
  c.boundary.authorizations=[{questionId:'q-b',answerId:'answer-0',targetRequirementIds:['pending:field-b'],operation:'resolve_unknown',confirmedBy:'user'}]
  const state=buildRequirements(c)
  expect(state.bindings[0].status).toBe('resolved')
  expect(state.resolvedPendingFields).toEqual([{fieldId:'field-b',questionId:'q-b',answerId:'answer-0'}])
  expect(state.eligibleSupersessions).toEqual([])
  c.boundary.authorizations[0].targetRequirementIds=['pending:field-a']
  expect(buildRequirements(c).bindings[0].status).toBe('requires_review')
  c.clarifications[0].answer='I do not know'
  expect(buildRequirements(c).bindings[0].status).toBe('unknown')
 })
 it('keeps mixed text ambiguous even if provided was selected',()=>expect(classifyAnswer('I do not know, use 7',true)).toBe('ambiguous'))
 it('requires exact target authorization, not a correction keyword',()=>{
  const c=context(),state=buildRequirements(c),a=state.requirements[0].id,b=state.requirements[1].id
  c.boundary.questionBindings=[{questionId:'q-b',fieldId:'field-b',fieldLabel:'乙',question:'乙？',targetRequirementIds:[b],confirmedBy:'user'}]
  c.boundary.authorizations=[{questionId:'q-b',answerId:'answer-0',targetRequirementIds:[b],operation:'resolve_unknown',confirmedBy:'user'}]
  const authorized=buildRequirements(c)
  expect(authorized.bindings[0].status).toBe('resolved')
  const coverage=authorized.requirements.map(r=>({requirementId:r.id,status:r.id===b?'superseded':'covered',candidateQuote:r.id===b?'':'候选',reason:'test',answerIds:r.id===b?['answer-0']:[]}))
  expect(()=>validateCoverage(coverage,authorized.contextHash,authorized,'候选')).not.toThrow()
  coverage[0]={...coverage[0],status:'superseded',answerIds:['answer-0']}
  expect(()=>validateCoverage(coverage,authorized.contextHash,authorized,'候选')).toThrow('授权')
  c.boundary.authorizations[0].targetRequirementIds=[a]
  expect(buildRequirements(c).eligibleSupersessions).toEqual([])
 })
 it('does not grant legacy field names authorization',()=>{
  const c=context();delete c.boundary;c.clarifications[0].answer='更正标题为摘要'
  expect(buildRequirements(c).eligibleSupersessions).toEqual([])
 })
 it('title correction cannot revoke an output prohibition outside its source range',()=>{
  const c=context();c.source='标题为报告。不得输出标记CANARY-LOCAL。';c.analysis={...analysis,constraints:[{value:'标题',evidence:'标题为报告'},{value:'禁止输出',evidence:'不得输出标记CANARY-LOCAL'}]}
  c.boundary.sourceRevision=c.source;c.clarifications[0].answer='更正标题为摘要'
  const initial=buildRequirements(c),title=initial.requirements[0].id,prohibition=initial.requirements[1].id
  c.boundary.questionBindings=[{questionId:'q-b',fieldId:'field-b',fieldLabel:'标题',question:'标题？',targetRequirementIds:[title],confirmedBy:'user'}]
  c.boundary.authorizations=[{answerId:'answer-0',questionId:'q-b',targetRequirementIds:[title],operation:'correct',confirmedBy:'user'}]
  const state=buildRequirements(c)
  expect(state.eligibleSupersessions.some(a=>a.requirementId===title)).toBe(true)
  expect(state.eligibleSupersessions.some(a=>a.requirementId===prohibition)).toBe(false)
  const coverage=state.requirements.map(r=>({requirementId:r.id,status:r.id===prohibition?'superseded':'covered',candidateQuote:r.id===prohibition?'':'标题摘要',reason:'controlled wrong review',answerIds:r.id===prohibition?['answer-0']:[]}))
  expect(()=>validateCoverage(coverage,state.contextHash,state,'标题摘要')).toThrow('授权')
 })
})
