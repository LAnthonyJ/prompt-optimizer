import { isUnknownAnswer } from './input-boundaries'
import { z } from 'zod'
import { ReviewFormatError } from './review-parser'
import type { buildRequirements } from './requirements'
const item = z.object({requirementId:z.string(), status:z.enum(['covered','missing','uncertain','conflict','unknown','superseded']), candidateQuote:z.string(), reason:z.string().min(1), answerIds:z.array(z.string()).default([])}).strict()
export const coverageSchema = z.array(item)
export type Coverage = z.infer<typeof coverageSchema>
export function validateCoverage(raw: unknown, hash: unknown, state: ReturnType<typeof buildRequirements>, candidate:string): Coverage {
  if(hash!==state.contextHash)throw new ReviewFormatError('schema','contextHash','需求状态已过期或未绑定')
  const parsed=coverageSchema.safeParse(raw)
  if(!parsed.success)throw new ReviewFormatError('schema','coverage','缺少有效的逐项覆盖结果')
  const ids=parsed.data.map(c=>c.requirementId)
  if(ids.length!==state.requirements.length||new Set(ids).size!==ids.length||state.requirements.some(r=>!ids.includes(r.id)))throw new ReviewFormatError('schema','coverage','需求ID缺失、重复或未知')
  for(const c of parsed.data){
    if(c.candidateQuote&&!candidate.includes(c.candidateQuote))throw new ReviewFormatError('candidate_quote',`coverage.${c.requirementId}`,'覆盖引文不属于当前候选')
    if(!['missing','uncertain','superseded'].includes(c.status)&&!c.candidateQuote)throw new ReviewFormatError('missing_quote',`coverage.${c.requirementId}`,'覆盖判定缺少候选证据')
    if(c.status==='superseded'){
      if(!c.answerIds.length||c.answerIds.some(answerId=>!state.eligibleSupersessions.some(a=>a.requirementId===c.requirementId&&a.answerId===answerId)))throw new ReviewFormatError('schema','coverage.superseded','缺少同字段、用户确认的替代授权；该requirementId可用的准确授权对：'+JSON.stringify(state.eligibleSupersessions.filter(a=>a.requirementId===c.requirementId)))
    }
    if(c.status==='unknown'){
      const req=state.requirements.find(r=>r.id===c.requirementId)!
      if(!(req.kind==='answer'?isUnknownAnswer(req.quote):/未知|不知道|不清楚|未提供|暂未|尚未|跳过|暂时不|unknown|not provided/i.test(req.quote)))throw new ReviewFormatError('schema','coverage.unknown','不能将已提供事实标为未知')
    }
  }
  return parsed.data
}
