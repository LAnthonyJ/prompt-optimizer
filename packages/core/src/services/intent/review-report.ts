import { boundarySchema, promptCandidateSchema } from './trusted-state'
import { coverageSchema } from './coverage'
import { z } from 'zod'
export const reviewIssueSchema = z.object({
  kind:z.enum(['omission','addition','distortion','contradiction','verbosity','placeholder','empty']),
  sourceQuote:z.string().max(4000),candidateQuote:z.string().max(4000),reason:z.string().min(1).max(2000),
}).strict()
export const fidelityReportSchema = z.object({
  version:z.union([z.literal(1),z.literal(2),z.literal(3)]),boundary:boundarySchema.optional(),contextHash:z.string().optional(),source:z.string(),modelKey:z.string(),templateId:z.string(),
  answers:z.array(z.string()).default([]),
  startedAt:z.number(),finishedAt:z.number().optional(),budgetMs:z.number().positive().max(300000).optional(),
  status:z.enum(['pending','passed','repaired','failed','cancelled','timeout','error']),
  errorCode:z.enum(['invalid_review','request_failed','quality_failed','cancelled','budget_exhausted']).optional(),
  revisions:z.number().int().min(0).max(1),calls:z.number().int().min(0).max(5),
  diagnostics:z.array(z.object({round:z.number().int().min(1).max(2),attempt:z.number().int().min(1).max(2),code:z.enum(['json','schema','inconsistent','missing_quote','source_quote','candidate_quote']),path:z.string().max(200),message:z.string().max(500),recovered:z.boolean()})).max(2).optional(),
  rounds:z.array(z.object({candidate:z.string(),structuredCandidate:promptCandidateSchema.optional(),inputValidated:z.boolean().optional(),coverage:coverageSchema.optional(),checks:z.object({nonEmpty:z.boolean(),placeholders:z.boolean()}),modelReviewed:z.boolean(),issues:z.array(reviewIssueSchema)})).max(2),
  summary:z.string(),finalPrompt:z.string().optional(),
  changes:z.array(z.object({before:z.string(),after:z.string()})).max(1).default([]),
}).strict()
export type FidelityReport=z.infer<typeof fidelityReportSchema>
export type ReviewIssue=z.infer<typeof reviewIssueSchema>
export interface ReviewOptions {
  sharedLimits?: { claimRepair: () => boolean; claimRecovery: () => boolean }
  signal?:AbortSignal;onStatus?:(status:string)=>void;onReview?:(report:FidelityReport)=>void
  templateId?:string;workflowBudgetMs?:number
}
export function createReviewReport(source:string,modelKey:string,options:ReviewOptions,answers:string[]=[]):FidelityReport {
  return {version:2,source,answers,modelKey,templateId:options.templateId??'',startedAt:Date.now(),status:'pending',revisions:0,calls:0,rounds:[],changes:[],summary:'正在生成与评审；该报告仅属于本次输入。'}
}
/** A factual changed span, not a model-generated account of edits. */
export function actualChanges(before:string,after:string):FidelityReport['changes'] {
  if(before===after)return []
  const a=Array.from(before),b=Array.from(after)
  let start=0,endA=a.length,endB=b.length
  while(start<endA&&start<endB&&a[start]===b[start])start++
  while(endA>start&&endB>start&&a[endA-1]===b[endB-1]){endA--;endB--}
  return [{before:a.slice(start,endA).join(''),after:b.slice(start,endB).join('')}]
}
export function emitReview(report:FidelityReport,options:ReviewOptions) {options.onReview?.(JSON.parse(JSON.stringify(report)))}
/** Discard late responses even from providers that ignore AbortSignal. */
export async function abortable<T>(operation:()=>Promise<T>,signal?:AbortSignal):Promise<T> {
  if(signal?.aborted) throw signal.reason??new Error('操作已取消')
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>reject(signal?.reason??new Error('操作已取消'))
    signal?.addEventListener('abort',abort,{once:true})
    Promise.resolve().then(()=>{if(signal?.aborted) throw signal.reason;return operation()}).then(resolve,reject).finally(()=>signal?.removeEventListener('abort',abort))
  })
}
