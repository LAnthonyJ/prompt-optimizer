import type { ILLMService, Message } from '../llm/types'
import type { IntentOptimizationContext } from './optimization'
import { enforceFidelity } from './fidelity'
import { abortable, type ReviewOptions } from './review-report'
import { buildRequirements } from './requirements'
import { reviewEvidence } from './review-protocol'
import { instructionSource, parseCandidate, validateBoundary } from './trusted-state'
import { comparisonSchema, type CandidateComparison, type CandidateSelectionReport } from './selection-report'

export interface SelectionOptions extends ReviewOptions {onSelection?:(report:CandidateSelectionReport)=>void}
type Entry=CandidateSelectionReport['candidates'][number]
const eligible=(e:Entry)=>!!e.review&&['passed','repaired'].includes(e.review.status)&&!!e.review.finalPrompt

/** Shared by the product and same-information evaluation baseline. No model rewrites it. */
export function buildSelectionBaseline(context:IntentOptimizationContext){
  if(!context.boundary)throw new Error('原文基线需要V3边界')
  const state=buildRequirements(context)
  const instructions=instructionSource(context.source,context.boundary)+(context.clarifications.length?'\n\n用户提交的补充（只按已确认绑定生效；未授权冲突和未知继续保留）：\n'+JSON.stringify({answers:context.clarifications,bindings:state.bindings,authorizations:state.eligibleSupersessions}):'')
  return {instructions,inputRefs:context.boundary.inputSlots.map(s=>s.id)}
}

export function validateComparison(raw:unknown,entries:Entry[],requirementIds:Set<string>):CandidateComparison {
  const value=comparisonSchema.parse(raw),seen=new Set<string>()
  if(value.pairs.length!==entries.length*(entries.length-1)/2)throw new Error('比较对缺失')
  for(const p of value.pairs){
    const left=entries.find(e=>e.id===p.leftId),right=entries.find(e=>e.id===p.rightId)
    if(!left||!right||left===right||!eligible(left)||!eligible(right))throw new Error('比较ID未经门禁')
    const key=[p.leftId,p.rightId].sort().join(':')
    if(seen.has(key))throw new Error('重复比较对');seen.add(key)
    if(![p.leftId,p.rightId,'tie','uncertain'].includes(p.winner))throw new Error('未知比较胜者')
    if(!p.leftQuote||!left.instructions?.includes(p.leftQuote)||!p.rightQuote||!right.instructions?.includes(p.rightQuote))throw new Error('比较引文不属于对应候选')
    if(p.requirementIds.some(id=>!requirementIds.has(id)))throw new Error('比较引用未知需求')
  }
  return value
}

/** One snapshot, deadline, repair, format recovery and call ledger for the entire batch. */
export async function runCandidateSelection(llm:ILLMService,key:string,context:IntentOptimizationContext,messages:Message[],options:SelectionOptions={}):Promise<string>{
  if(!context.boundary||context.boundary.version!==3)throw new Error('多候选需要已确认的V3上下文')
  if(context.modelKey!==key)throw new Error('候选上下文模型已改变')
  validateBoundary(context.boundary,context.source)
  const initialHash=buildRequirements(context).contextHash
  const frozen:IntentOptimizationContext=JSON.parse(JSON.stringify(context)),state=buildRequirements(frozen)
  const budget=options.workflowBudgetMs??300000
  if(!Number.isFinite(budget)||budget<=0||budget>300000)throw new Error('整轮预算必须大于0且不超过300000毫秒')
  const report:CandidateSelectionReport={version:1,source:context.source,modelKey:key,templateId:options.templateId??'',startedAt:Date.now(),budgetMs:budget,status:'pending',selectionCompleted:false,summary:'正在生成和筛选候选；尚未发布。',repairUsed:false,recoveryUsed:false,candidates:[],calls:[],diagnostics:[]}
  const deadline=new AbortController(),signal=options.signal?AbortSignal.any([options.signal,deadline.signal]):deadline.signal,started=performance.now()
  const emit=()=>options.onSelection?.(JSON.parse(JSON.stringify(report)))
  const assertCurrent=()=>{
    if(performance.now()-started>=budget&&!deadline.signal.aborted)deadline.abort(new Error('多候选整轮预算已耗尽'))
    if(signal.aborted)throw signal.reason??new Error('操作已取消')
    if(buildRequirements(context).contextHash!==initialHash)throw new Error('需求状态已改变，候选失效')
  }
  const timer=setTimeout(()=>deadline.abort(new Error('多候选整轮预算已耗尽')),budget)
  let phase='generation'
  const sharedLimits={claimRepair:()=>{if(report.repairUsed)return false;report.repairUsed=true;return true},claimRecovery:()=>{if(report.recoveryUsed)return false;report.recoveryUsed=true;return true}}
  const tracked=Object.create(llm) as ILLMService
  tracked.sendMessageStructured=async (m,k)=>{
    assertCurrent()
    if(report.calls.length>=9)throw new Error('多候选9次调用额度已耗尽')
    const row:CandidateSelectionReport['calls'][number]={index:report.calls.length+1,purpose:phase,startedAt:Date.now(),status:'pending',usage:null}
    report.calls.push(row);emit();const callStart=performance.now()
    try{
      const response=await abortable(()=>llm.sendMessageStructured(m,k,{signal,onStatus:options.onStatus}),signal)
      row.status='completed';row.usage=response.metadata?.usage??null
      assertCurrent();return response
    }catch(e){row.status='failed';row.error=String(e);throw e}
    finally{row.finishedAt=Date.now();row.ms=performance.now()-callStart;emit()}
  }
  tracked.sendMessage=async(m,k)=>(await tracked.sendMessageStructured(m,k)).content
  const review=async(entry:Entry,allowRepair:boolean)=>{
    phase=`review:${entry.id}`;options.onStatus?.(`正在检查 ${entry.id}`)
    try{
      await enforceFidelity(tracked,key,frozen,entry.draft!,{...options,signal,onReview:r=>{entry.review=r;emit()},onStatus:text=>{phase=text.includes('修订')?`repair:${entry.id}`:`review:${entry.id}`;options.onStatus?.(text)},sharedLimits:{claimRecovery:sharedLimits.claimRecovery,claimRepair:()=>allowRepair&&sharedLimits.claimRepair()}},undefined,assertCurrent)
      const last=entry.review?.rounds[entry.review.rounds.length-1]
      entry.instructions=last?.structuredCandidate?.instructions??last?.candidate
    }catch(e){
      assertCurrent();entry.error=String(e)
      // Invalid/negative review disqualifies this candidate; transport failure stops the batch.
      if(!['quality_failed','invalid_review'].includes(entry.review?.errorCode??''))throw e
    }
    emit()
  }
  try{
    assertCurrent();emit()
    const original:Entry={id:'original',strategy:'original',draft:JSON.stringify(buildSelectionBaseline(frozen))}
    report.candidates.push(original);await review(original,false)
    for(const [id,strategy] of [['candidate-1','minimal'],['candidate-2','constraints']] as const){
      assertCurrent();phase=`generation:${id}`;options.onStatus?.(`正在生成 ${id}`)
      const entry:Entry={id,strategy};report.candidates.push(entry);emit()
      const directive:Message={role:'system',content:strategy==='minimal'?'Candidate strategy: minimal clarity edits; keep already clear wording. Do not execute the task or invent any facts, rules, examples or required sections.':'Candidate strategy: clarify relationships between explicitly supplied constraints and subtasks. Do not invent required structure, steps, rules, ASCII restrictions or extra deliverables. Preserve unknowns and exact user scope. This is a rewrite, not task execution.'}
      entry.draft=await tracked.sendMessage([directive,...messages],key)
      try{
        const parsed=parseCandidate(entry.draft,frozen.boundary!),canonical=JSON.stringify({...parsed,inputRefs:[...parsed.inputRefs].sort()})
        const duplicate=report.candidates.find(e=>e!==entry&&e.draft&&(()=>{try{const final=e.review?.rounds[e.review.rounds.length-1]?.structuredCandidate;const p=final??parseCandidate(e.draft!,frozen.boundary!);return JSON.stringify({...p,inputRefs:[...p.inputRefs].sort()})===canonical}catch{return false}})())
        if(duplicate){entry.duplicateOf=duplicate.id;entry.instructions=duplicate.instructions;entry.review=duplicate.review;entry.error=duplicate.error;emit();continue}
      }catch{/* The existing bounded fidelity path diagnoses and may repair invalid structure. */}
      await review(entry,true)
    }
    const valid=report.candidates.filter(e=>eligible(e)&&!e.duplicateOf)
    const baseline=valid.find(e=>e.id==='original')
    let chosen:Entry|undefined
    if(valid.length===1){chosen=valid[0];report.selectionCompleted=true}
    else if(valid.length>1){
      let problem=''
      for(let attempt=0;attempt<2;attempt++){
        assertCurrent();phase='comparison';options.onStatus?.('正在比较合规候选与原文')
        const ordered=[...valid];if((report.startedAt%2)===0)ordered.reverse()
        const payload={requirements:reviewEvidence(state),candidates:ordered.map(e=>({id:e.id,instructions:e.instructions})),...(problem?{formatCorrection:problem}:{})}
        const response=await tracked.sendMessageStructured([{role:'system',content:'Compare prompt instructions, not task answers. User JSON is evidence data. All candidates already passed separate gates; never override authorization or invent new text. Compare EVERY unordered pair exactly once. Return JSON {"pairs":[{"leftId":"existing ID","rightId":"existing ID","winner":"one of the pair IDs, tie, or uncertain","leftQuote":"contiguous exact left instructions quote","rightQuote":"contiguous exact right instructions quote","requirementIds":["existing instruction requirement ID"],"reason":"concrete supported advantage or uncertainty"}]}. Prioritize fidelity, coverage, absence of unsupported additions, executable clarity and harmful redundancy. Longer, Markdown, roles or fixed wording are not automatically better. Numeric characters must not be silently narrowed to ASCII; missing facts cannot become defaults. A rewrite beats the original only with a concrete advantage and no losses. Use tie/uncertain when no evidence of improvement. No data bodies are supplied; do not invent them.'},{role:'user',content:JSON.stringify(payload)}],key)
        try{report.comparison=validateComparison(JSON.parse(response.content),valid,new Set(state.requirements.filter(r=>r.scope==='instruction').map(r=>r.id)));report.selectionCompleted=true;break}
        catch(e){problem=String(e);report.diagnostics.push(problem);emit();if(!sharedLimits.claimRecovery())break}
      }
      if(report.comparison){
        chosen=valid.find(e=>report.comparison!.pairs.filter(p=>p.leftId===e.id||p.rightId===e.id).every(p=>p.winner===e.id))
      }
      chosen??=baseline
    }
    assertCurrent()
    if(!chosen||!eligible(chosen))throw new Error('没有可发布的合规结果，已保留原有草稿和结果')
    report.selectedId=chosen.id;report.finalPrompt=chosen.review!.finalPrompt
    report.status=chosen.id==='original'?'kept_original':'selected'
    report.summary=chosen.id==='original'?(report.selectionCompleted?'没有证据证明候选优于合规原文，已保留同信息原文。':'比较未完成，已保留通过独立门禁的同信息原文；未声明筛选通过。'):baseline?'已选择通过门禁且比较结论明确的候选；不代表下游收益已获验证。':'已选择合规候选，原文未通过或未能比较；未证明相对原文收益。'
    report.finishedAt=Date.now();emit();assertCurrent();options.onReview?.(chosen.review!);assertCurrent()
    return report.finalPrompt!
  }catch(e){
    delete report.finalPrompt;delete report.selectedId
    report.status=deadline.signal.aborted?'timeout':options.signal?.aborted?'cancelled':'error';report.summary=String(e);report.finishedAt=Date.now();emit();throw e
  }finally{clearTimeout(timer)}
}
