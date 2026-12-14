import {z} from 'zod'
import type {ReviewIssue} from './review-report'
const schema=z.object({contextHash:z.string().optional(),coverage:z.unknown().optional(),passed:z.boolean(),issues:z.array(z.object({
  kind:z.enum(['omission','addition','distortion','contradiction','verbosity']),
  sourceQuote:z.string().max(4000).optional(),candidateQuote:z.string().max(4000).optional(),
  evidence:z.string().min(1).max(4000).optional(),reason:z.string().min(1).max(2000),
}).strict()).max(20)}).strict()
export class ReviewFormatError extends Error {
  constructor(public code:'json'|'schema'|'inconsistent'|'missing_quote'|'source_quote'|'candidate_quote',public path:string,message:string){super(message)}
}
export function parseReview(content:string,segments:string[],candidate:string):ReviewIssue[]{
  let value:unknown
  try {value=JSON.parse(content.trim().replace(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i,'$1'))}
  catch {throw new ReviewFormatError('json','$','评审响应不是有效JSON')}
  const parsed=schema.safeParse(value)
  if(!parsed.success){const issue=parsed.error.issues[0];throw new ReviewFormatError('schema',issue.path.join('.')||'$',`评审字段不符合约定（${issue.code}）`)}
  const review=parsed.data
  if(review.passed!==(review.issues.length===0))throw new ReviewFormatError('inconsistent','passed','通过标志与问题列表矛盾')
  return review.issues.map((item,i)=>{
    const sourceQuote=item.sourceQuote??(item.kind==='omission'?item.evidence??'':'')
    const candidateQuote=item.candidateQuote??(item.kind!=='omission'?item.evidence??'':'')
    const sourceRequired=['omission','distortion','contradiction'].includes(item.kind)
    const candidateRequired=item.kind!=='omission'
    if(sourceRequired&&!sourceQuote)throw new ReviewFormatError('missing_quote',`issues.${i}.sourceQuote`,'该问题缺少必要的原文引文')
    if(candidateRequired&&!candidateQuote)throw new ReviewFormatError('missing_quote',`issues.${i}.candidateQuote`,'该问题缺少必要的候选引文')
    if(sourceQuote&&!segments.some(s=>s.includes(sourceQuote)))throw new ReviewFormatError('source_quote',`issues.${i}.sourceQuote`,'引文未逐字匹配任何单一原文或补充回答片段')
    if(candidateQuote&&!candidate.includes(candidateQuote))throw new ReviewFormatError('candidate_quote',`issues.${i}.candidateQuote`,'引文未逐字匹配本轮候选文本')
    return {kind:item.kind,sourceQuote,candidateQuote,reason:item.reason}
  })
}
