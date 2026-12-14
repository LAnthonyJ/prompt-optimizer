import {afterEach,describe,expect,it,vi} from 'vitest'
import {runCandidateSelection,validateComparison} from '../../../src/services/intent/candidate-selection'
import {candidateSelectionReportSchema,type CandidateSelectionReport} from '../../../src/services/intent/selection-report'
import {enforceFidelity} from '../../../src/services/intent/fidelity'
const source='写一句提醒，保留{{name}}'
const context=()=>({source,modelKey:'test',analysis:{taskType:'general',goal:{value:source,evidence:source,sourceId:'source'},background:[],constraints:[],outputRequirements:[],missingInformation:[]},clarifications:[],skippedClarification:true,boundary:{version:3,sourceRevision:source,inputsConfirmed:true,inputSlots:[{id:'data',role:'active',text:'SECRET-SLOT-BODY-DO-NOT-SEND'}],questionBindings:[],authorizations:[],renderMode:'text'}}) as any
const candidate=(instructions:string)=>JSON.stringify({instructions,inputRefs:['data']})
function mock(opts:{winner?:string;generation?:string;invalidReviews?:number;badComparison?:boolean;onCall?:(messages:any[])=>void}={}){
 let invalid=opts.invalidReviews??0
 const sendMessageStructured=vi.fn(async(messages:any[])=>{
  opts.onCall?.(messages)
  const p=JSON.parse(messages.at(-1).content||'{}');let content:string
  if(p.currentRequirements&&p.candidate!==undefined){
   if(messages[0].content.startsWith('Repair'))content=candidate(opts.generation??'坏修订')
   else if(invalid-->0)content='bad-review'
   else content=JSON.stringify({passed:true,issues:[],coverage:p.currentRequirements.requirements.map((r:any)=>({requirementId:r.id,status:'covered',candidateQuote:p.candidate,reason:'Controlled valid approval'}))})
  }else if(p.candidates){
   if(opts.badComparison)content='invalid-comparison'
   else {const pairs=[];for(let i=0;i<p.candidates.length;i++)for(let j=i+1;j<p.candidates.length;j++){
    const a=p.candidates[i],b=p.candidates[j];pairs.push({leftId:a.id,rightId:b.id,winner:opts.winner&&[a.id,b.id].includes(opts.winner)?opts.winner:'tie',leftQuote:a.instructions,rightQuote:b.instructions,requirementIds:[p.requirements.requirements[0].id],reason:'Controlled comparison evidence'})
   }content=JSON.stringify({pairs})}
  }else content=candidate(opts.generation??(messages[0].content.includes('minimal clarity')?'清楚提醒{{name}}':'明确提醒{{name}}'))
  return {content,metadata:{usage:{inputTokens:10,outputTokens:10,cachedInputTokens:0,totalTokens:20}}}
 })
 return {sendMessageStructured} as any
}
afterEach(()=>vi.useRealTimers())
describe('shared candidate selection',()=>{
 it('does not claim that repair was consumed when this entry simply disallows repair',async()=>{
  const c=context(),draft=candidate('清楚提醒{{name}}')
  const llm={sendMessageStructured:async(messages:any[])=>{const p=JSON.parse(messages[1].content);return {content:JSON.stringify({passed:false,issues:[{kind:'addition',sourceQuote:'',candidateQuote:'清楚提醒',reason:'controlled rejection'}],coverage:p.currentRequirements.requirements.map((r:any)=>({requirementId:r.id,status:'covered',candidateQuote:p.candidate,reason:'controlled coverage'}))})}}} as any
  await expect(enforceFidelity(llm,'test',c,draft,{sharedLimits:{claimRepair:()=>false,claimRecovery:()=>false}})).rejects.toThrow('此候选不允许修订，或')
 })
 it('selects only an approved exact candidate; reports usage and preserves slot bytes without exposing them',async()=>{
  const llm=mock({winner:'candidate-1'});let report!:CandidateSelectionReport;let selected:any
  const out=await runCandidateSelection(llm,'test',context(),[{role:'user',content:'{}'}],{templateId:'professional',onSelection:r=>report=r,onReview:r=>selected=r})
  expect(report.selectedId).toBe('candidate-1');expect(out).toBe(selected.finalPrompt);expect(out).toContain('SECRET-SLOT-BODY-DO-NOT-SEND')
  expect(JSON.stringify(llm.sendMessageStructured.mock.calls)).not.toContain('SECRET-SLOT-BODY-DO-NOT-SEND')
  expect(report.calls).toHaveLength(6);expect(report.calls.every(c=>c.usage?.totalTokens===20)).toBe(true)
  expect(candidateSelectionReportSchema.safeParse(report).success).toBe(true)
 })
 it('keeps the same-information baseline on ties and does not claim downstream gains',async()=>{
  const c=context();c.clarifications=[{field:'补充',question:'补充？',answer:'不加日期'}]
  let report!:CandidateSelectionReport
  await runCandidateSelection(mock(), 'test',c,[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.status).toBe('kept_original');expect(report.finalPrompt).toContain('不加日期');expect(report.selectedId).toBe('original')
 })
 it('deduplicates exact candidates without extra generation or review retries',async()=>{
  let report!:CandidateSelectionReport
  await runCandidateSelection(mock({generation:source}),'test',context(),[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.calls).toHaveLength(3);expect(report.candidates.slice(1).map(c=>c.duplicateOf)).toEqual(['original','original'])
 })
 it('shares a single repair for all candidates and never publishes invalid candidates',async()=>{
  let report!:CandidateSelectionReport
  await runCandidateSelection(mock({generation:'遗漏占位符'}),'test',context(),[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.selectedId).toBe('original');expect(report.repairUsed).toBe(true);expect(report.calls.filter(c=>c.purpose.startsWith('repair'))).toHaveLength(1)
  expect(report.candidates.slice(1).every(c=>!['passed','repaired'].includes(c.review?.status??''))).toBe(true)
 })
 it('shares review and comparison recovery and retains an approved original with incomplete comparison',async()=>{
  let report!:CandidateSelectionReport
  await runCandidateSelection(mock({invalidReviews:1,badComparison:true}),'test',context(),[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.recoveryUsed).toBe(true);expect(report.selectionCompleted).toBe(false);expect(report.status).toBe('kept_original')
  expect(report.calls.filter(c=>c.purpose==='comparison')).toHaveLength(1)
 })
 it('never publishes when no baseline or candidate passes',async()=>{
  let report!:CandidateSelectionReport
  await expect(runCandidateSelection(mock({invalidReviews:99}),'test',context(),[{role:'user',content:'{}'}],{onSelection:r=>report=r})).rejects.toThrow('没有可发布')
  expect(report.finalPrompt).toBeUndefined();expect(report.calls.length).toBeLessThanOrEqual(9)
 })
 it('does not transmit pre-cancelled or unconfirmed work',async()=>{
  const llm=mock(),controller=new AbortController();controller.abort()
  await expect(runCandidateSelection(llm,'test',context(),[],{signal:controller.signal})).rejects.toThrow()
  const c=context();c.boundary.inputsConfirmed=false
  await expect(runCandidateSelection(llm,'test',c,[])).rejects.toThrow('确认')
  expect(llm.sendMessageStructured).not.toHaveBeenCalled()
 })
 it('allows exactly nine calls in the worst path, with one shared repair and recovery',async()=>{
  const base=mock({invalidReviews:1,winner:'candidate-1'}),usage={inputTokens:10,outputTokens:10,cachedInputTokens:0,totalTokens:20}
  const llm={sendMessageStructured:async(messages:any[])=>{
   const p=JSON.parse(messages.at(-1).content)
   if(messages[0].content.startsWith('Repair'))return {content:candidate('修订{{name}}'),metadata:{usage}}
   const response=await base.sendMessageStructured(messages)
   if(p.candidate==='清楚提醒{{name}}'){
    const value=JSON.parse(response.content);value.passed=false;value.issues=[{kind:'addition',sourceQuote:'',candidateQuote:'清楚提醒',reason:'Controlled review negative to exercise bounded repair'}];response.content=JSON.stringify(value)
   }
   return response
  }} as any
  let report!:CandidateSelectionReport
  await runCandidateSelection(llm,'test',context(),[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.calls).toHaveLength(9);expect(report.repairUsed&&report.recoveryUsed).toBe(true);expect(report.selectedId).toBe('candidate-1')
  expect(candidateSelectionReportSchema.safeParse(report).success).toBe(true)
 })
 it('cancellation at the final publication callback removes the final result',async()=>{
  const controller=new AbortController();let report!:CandidateSelectionReport
  await expect(runCandidateSelection(mock(),'test',context(),[{role:'user',content:'{}'}],{signal:controller.signal,onSelection:r=>report=r,onReview:()=>controller.abort(new Error('最后取消'))})).rejects.toThrow('最后取消')
  expect(report.status).toBe('cancelled');expect(report.finalPrompt).toBeUndefined();expect(report.selectedId).toBeUndefined()
 })
 it.each([
  ['处理全部数字字符，不擅自限定范围。','只处理0-9数字字符'],
  ['依据原资料写失物招领。','写本人遗失物品的通知'],
 ])('does not let ranking rescue a semantically rejected candidate: %s',async(text,bad)=>{
  const c=context();c.source=text;c.boundary.sourceRevision=text;c.analysis.goal={value:text,evidence:text,sourceId:'source'}
  const base=mock(),llm={sendMessageStructured:async(messages:any[])=>{
   const p=JSON.parse(messages.at(-1).content)
   if(messages[0].content.startsWith('Repair'))return {content:candidate(bad)}
   if(p.candidate===bad){const value=JSON.parse((await base.sendMessageStructured(messages)).content);value.passed=false;value.issues=[{kind:'distortion',sourceQuote:text,candidateQuote:bad,reason:'Controlled semantic rejection (not a production keyword classifier)'}];return {content:JSON.stringify(value)}}
   if(!p.currentRequirements&&!p.candidates)return {content:candidate(messages[0].content.includes('minimal clarity')?bad:'保留原意：'+text)}
   return base.sendMessageStructured(messages)
  }} as any
  let report!:CandidateSelectionReport
  await runCandidateSelection(llm,'test',c,[{role:'user',content:'{}'}],{onSelection:r=>report=r})
  expect(report.selectedId).toBe('original');expect(report.candidates.find(e=>e.id==='candidate-1')?.review?.status).toBe('failed')
  expect(report.comparison?.pairs.every(p=>p.leftId!=='candidate-1'&&p.rightId!=='candidate-1')).toBe(true)
 })
 it('stops after a source state mutation without publishing a late result',async()=>{
  const c=context(),llm=mock({onCall:()=>{c.source+='改变'}});let report!:CandidateSelectionReport
  await expect(runCandidateSelection(llm,'test',c,[],{onSelection:r=>report=r})).rejects.toThrow()
  expect(report.finalPrompt).toBeUndefined();expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
 it('one deadline stops a provider that ignores abort and records unknown usage',async()=>{
  vi.useFakeTimers();const llm={sendMessageStructured:vi.fn(()=>new Promise(()=>{}))} as any;let report!:CandidateSelectionReport
  const result=expect(runCandidateSelection(llm,'test',context(),[],{workflowBudgetMs:50,onSelection:r=>report=r})).rejects.toThrow('预算')
  await vi.advanceTimersByTimeAsync(51);await result
  expect(report.status).toBe('timeout');expect(report.calls).toHaveLength(1);expect(report.calls[0].usage).toBeNull();expect(report.finalPrompt).toBeUndefined()
 })
 it.each(['unknown-id','bad-quote','unknown-requirement','duplicate-pair','unapproved'])('rejects malicious selector output: %s',mode=>{
  const review={status:'passed',finalPrompt:'validated'} as any
  const entries=[{id:'a',instructions:'text a',review},{id:'b',instructions:'text b',review}] as any
  const pair={leftId:'a',rightId:'b',winner:'a',leftQuote:'text a',rightQuote:'text b',requirementIds:['r'],reason:'evidence'}
  if(mode==='unknown-id')pair.winner='unknown'
  if(mode==='bad-quote')pair.leftQuote='forged'
  if(mode==='unknown-requirement')pair.requirementIds=['forged']
  if(mode==='unapproved')entries[0].review={status:'failed'}
  expect(()=>validateComparison({pairs:mode==='duplicate-pair'?[pair,pair]:[pair]},entries,new Set(['r']))).toThrow()
 })
})
