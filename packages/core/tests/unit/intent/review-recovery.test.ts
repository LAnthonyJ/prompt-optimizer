import {describe,it,expect,vi} from 'vitest'
import {runReviewedOptimization} from '../../../src/services/intent/fidelity'
import {parseReview} from '../../../src/services/intent/review-parser'
import {fidelityReportSchema,type FidelityReport} from '../../../src/services/intent/review-report'
import {FIDELITY_POLICY} from '../../../src/services/intent/fidelity-policy'
const ctx={source:'保留原意',clarifications:[]} as any
const good={content:'{"passed":true,"issues":[]}'}
const bad={content:'not json'}
const issue={content:JSON.stringify({passed:false,issues:[{kind:'addition',candidateQuote:'新增',reason:'未授权'}]})}
describe('bounded review format recovery',()=>{
 it.each([
  ['not json','json','$'],
  ['{"passed":"true","issues":[]}','schema','passed'],
  [JSON.stringify({passed:true,issues:[{kind:'addition',candidateQuote:'新增',reason:'x'}]}),'inconsistent','passed'],
  [JSON.stringify({passed:false,issues:[{kind:'omission',reason:'x'}]}),'missing_quote','issues.0.sourceQuote'],
  [JSON.stringify({passed:false,issues:[{kind:'omission',sourceQuote:'虚构',reason:'x'}]}),'source_quote','issues.0.sourceQuote'],
  [JSON.stringify({passed:false,issues:[{kind:'addition',candidateQuote:'虚构',reason:'x'}]}),'candidate_quote','issues.0.candidateQuote'],
 ])('recovers %s with specific diagnostics',async(content,code,path)=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce({content}).mockResolvedValueOnce(good),sendMessage:vi.fn()} as any
  expect(await runReviewedOptimization(llm,'test',ctx,async()=>'新增',{onReview:r=>report=r})).toBe('新增')
  expect(report.calls).toBe(3);expect(report.revisions).toBe(0)
  expect(report.diagnostics).toEqual([expect.objectContaining({code,path,recovered:true,round:1,attempt:1})])
  expect(JSON.parse(llm.sendMessageStructured.mock.calls[1][0].at(-1).content).reviewFormatCorrection.code).toBe(code)
  expect(fidelityReportSchema.safeParse(report).success).toBe(true)
 })
 it('fails closed after the only recovery and preserves exact quote requirements',async()=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValue(bad),sendMessage:vi.fn()} as any
  await expect(runReviewedOptimization(llm,'test',ctx,async()=>'候选',{onReview:r=>report=r})).rejects.toThrow('一次恢复机会已用尽')
  expect(report.calls).toBe(3);expect(report.errorCode).toBe('invalid_review');expect(report.finalPrompt).toBeUndefined()
  expect(report.diagnostics).toHaveLength(2);expect(llm.sendMessage).not.toHaveBeenCalled()
 })
 it('uses the same policy in review, repair and re-review with at most five calls',async()=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(issue).mockResolvedValueOnce(good),sendMessage:vi.fn().mockResolvedValue('原意')} as any
  await runReviewedOptimization(llm,'test',ctx,async()=>'新增',{onReview:r=>report=r})
  expect(report.calls).toBe(5);expect(report.revisions).toBe(1);expect(report.status).toBe('repaired')
  for(const call of llm.sendMessageStructured.mock.calls)expect(call[0].some((m:any)=>m.content.includes(FIDELITY_POLICY))).toBe(true)
  expect(llm.sendMessage.mock.calls[0][0][0].content).toContain(FIDELITY_POLICY)
 })
 it('does not grant another recovery to the second candidate',async()=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(issue).mockResolvedValueOnce(bad),sendMessage:vi.fn().mockResolvedValue('原意')} as any
  await expect(runReviewedOptimization(llm,'test',ctx,async()=>'新增',{onReview:r=>report=r})).rejects.toThrow('恢复机会')
  expect(report.calls).toBe(5);expect(report.diagnostics?.map(d=>d.round)).toEqual([1,2]);expect(report.finalPrompt).toBeUndefined()
 })
 it('can spend the sole recovery on re-review',async()=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce(issue).mockResolvedValueOnce(bad).mockResolvedValueOnce(good),sendMessage:vi.fn().mockResolvedValue('原意')} as any
  await runReviewedOptimization(llm,'test',ctx,async()=>'新增',{onReview:r=>report=r})
  expect(report.status).toBe('repaired');expect(report.calls).toBe(5);expect(report.diagnostics?.[0]).toMatchObject({round:2,recovered:true})
 })
 it('cancellation at invalid-review notification prevents the recovery request',async()=>{
  const controller=new AbortController();const llm={sendMessageStructured:vi.fn().mockResolvedValue(bad)} as any
  await expect(runReviewedOptimization(llm,'test',ctx,async()=>'候选',{signal:controller.signal,onReview:r=>{if(r.diagnostics?.length)controller.abort()}})).rejects.toThrow('取消')
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
 })
 it('network errors are not retried as format errors',async()=>{
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockRejectedValue(new Error('offline'))} as any
  await expect(runReviewedOptimization(llm,'test',ctx,async()=>'候选',{onReview:r=>report=r})).rejects.toThrow('模型调用失败')
  expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1);expect(report.errorCode).toBe('request_failed')
 })
 it('checks the workflow deadline before spending the recovery call',async()=>{
  const clock=vi.spyOn(performance,'now').mockReturnValue(0)
  let report!:FidelityReport
  const llm={sendMessageStructured:vi.fn().mockResolvedValue(bad)} as any
  try {
   await expect(runReviewedOptimization(llm,'test',ctx,async()=>'候选',{workflowBudgetMs:50,onReview:r=>{report=r;if(r.diagnostics?.length)clock.mockReturnValue(51)}})).rejects.toThrow('预算')
   expect(report.status).toBe('timeout');expect(llm.sendMessageStructured).toHaveBeenCalledTimes(1)
  }finally{clock.mockRestore()}
 })
 it('accepts complete JSON fences but rejects paraphrased and cross-segment evidence',()=>{
  expect(parseReview('```JSON\n{"passed":true,"issues":[]}\n```',['原文'],'候选')).toEqual([])
  const text=(quote:string)=>JSON.stringify({passed:false,issues:[{kind:'omission',sourceQuote:quote,reason:'x'}]})
  expect(()=>parseReview(text('每天不超过30分钟'),['每天最多30分钟'],'候选')).toThrow('逐字')
  expect(()=>parseReview(text('原文\n回答'),['原文','回答'],'候选')).toThrow('单一')
 })
})
