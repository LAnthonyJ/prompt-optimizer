import {describe,it,expect,vi,afterEach} from 'vitest'
import {enforceFidelity,runReviewedOptimization} from '../../../src/services/intent/fidelity'
import {actualChanges,fidelityReportSchema,type FidelityReport} from '../../../src/services/intent/review-report'
const ctx=(source='仅输出JSON')=>({source,clarifications:[]} as any)
const response=(issues:any[]=[])=>({content:JSON.stringify({passed:issues.length===0,issues})})
afterEach(()=>vi.useRealTimers())
describe('stage two review records and budgets',()=>{
  it.each([
    ['每天一小时','学习计划','omission','每天一小时','','遗漏时间预算'],
    ['命令行参数','必须使用位置参数','addition','','位置参数','未指定接口形式'],
    ['提取日期','统一ISO格式并去重','addition','','统一ISO格式并去重','新增标准化和去重'],
    ['先代码再说明','仅提供代码','omission','再说明','','遗漏子任务'],
    ['仅输出JSON','输出JSON并追加Markdown解释','contradiction','仅输出JSON','追加Markdown解释','格式冲突'],
    ['写一句提醒','写长篇背景与操作手册','verbosity','','长篇背景与操作手册','扩大任务范围'],
    ['比较A和B','仅推荐C','distortion','比较A和B','仅推荐C','改变比较对象'],
  ])('records and repairs %s -> %s',async(source,candidate,kind,sourceQuote,candidateQuote,reason)=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce(response([{kind,sourceQuote,candidateQuote,reason}])).mockResolvedValueOnce(response()),sendMessage:vi.fn().mockResolvedValue(source)} as any
    expect(await runReviewedOptimization(llm,'kimi',ctx(source),async()=>candidate,{templateId:'professional',onReview:r=>report=r})).toBe(source)
    expect(report.status).toBe('repaired');expect(report.revisions).toBe(1);expect(report.calls).toBe(4)
    expect(report.rounds[0].issues[0]).toMatchObject({kind,reason});expect(report.rounds[1].issues).toEqual([])
    expect(fidelityReportSchema.safeParse(report).success).toBe(true)
  })
  it.each(['日期统一ISO格式并去重','使用位置参数','分段说明','F=C*9/5+32'])('does not force a repair when authorized or equivalent: %s',async source=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(response()),sendMessage:vi.fn()} as any
    await runReviewedOptimization(llm,'kimi',ctx(source),async()=>source,{onReview:r=>report=r})
    expect(report.status).toBe('passed');expect(report.calls).toBe(2);expect(report.revisions).toBe(0)
    expect(report.summary).toContain('未进行修订');expect(llm.sendMessage).not.toHaveBeenCalled()
  })
  it('rejects a quote manufactured across two source segments',async()=>{
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(response([{kind:'omission',sourceQuote:'原文\n回答',candidateQuote:'',reason:'x'}]))} as any
    await expect(enforceFidelity(llm,'kimi',{source:'原文',clarifications:[{answer:'回答'}]} as any,'候选')).rejects.toThrow('无效')
  })
  it('local placeholder failure repairs without trusting a model approval',async()=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(response()),sendMessage:vi.fn().mockResolvedValue('保留{{text}}')} as any
    await runReviewedOptimization(llm,'kimi',ctx('保留{{text}}'),async()=>'',{onReview:r=>report=r})
    expect(report.rounds[0].checks).toEqual({nonEmpty:false,placeholders:false})
    expect(report.rounds[0].modelReviewed).toBe(false);expect(report.calls).toBe(3)
  })
  it.each(['bad JSON',JSON.stringify({passed:true,issues:[{kind:'addition',candidateQuote:'新增',reason:'x'}]})])('fails closed for malformed or contradictory review: %s',async content=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValue({content}),sendMessage:vi.fn()} as any
    await expect(runReviewedOptimization(llm,'kimi',ctx(),async()=> '新增',{onReview:r=>report=r})).rejects.toThrow()
    expect(report.status).toBe('error');expect(report.errorCode).toBe('invalid_review');expect(report.finalPrompt).toBeUndefined();expect(llm.sendMessage).not.toHaveBeenCalled()
  })
  it('ends after one unsuccessful repair and keeps both rounds',async()=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(response([{kind:'addition',candidateQuote:'新增',reason:'未授权'}])),sendMessage:vi.fn().mockResolvedValue('仍新增')} as any
    await expect(runReviewedOptimization(llm,'kimi',ctx(),async()=> '新增',{onReview:r=>report=r})).rejects.toThrow('仍未通过')
    expect(report.status).toBe('failed');expect(report.calls).toBe(4);expect(report.rounds).toHaveLength(2)
    expect(llm.sendMessage).toHaveBeenCalledTimes(1)
  })
  it.each(['generation','review','repair','second-review'])('deadline stops %s even if a provider ignores cancellation',async stage=>{
    vi.useFakeTimers();let report!:FidelityReport;let signal!:AbortSignal
    const hang=()=>new Promise<string>(()=>{})
    const bad=response([{kind:'addition',candidateQuote:'新增',reason:'未授权'}])
    const llm={sendMessageStructured:vi.fn().mockImplementationOnce(()=>stage==='review'?hang():Promise.resolve(bad)).mockImplementationOnce(()=>hang()),sendMessage:vi.fn().mockImplementation(()=>stage==='repair'?hang():Promise.resolve('仍新增'))} as any
    const result=runReviewedOptimization(llm,'kimi',ctx(),async options=>{signal=options.signal!;return stage==='generation'?hang():'新增'},{workflowBudgetMs:50,onReview:r=>report=r})
    const assertion=expect(result).rejects.toThrow('预算')
    await vi.advanceTimersByTimeAsync(50);await assertion
    expect(signal.aborted).toBe(true);expect(report.status).toBe('timeout');expect(report.finalPrompt).toBeUndefined()
    expect(llm.sendMessage.mock.calls.length).toBeLessThanOrEqual(1)
  })
  it('cancellation before generation does not call the model',async()=>{
    let report!:FidelityReport;const controller=new AbortController();controller.abort()
    const generate=vi.fn()
    await expect(runReviewedOptimization({} as any,'kimi',ctx(),generate,{signal:controller.signal,onReview:r=>report=r})).rejects.toThrow('取消')
    expect(generate).not.toHaveBeenCalled();expect(report.status).toBe('cancelled');expect(report.calls).toBe(0)
  })
  it('keeps request failures distinct from semantic rejections',async()=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockRejectedValue(new Error('provider overloaded'))} as any
    await expect(runReviewedOptimization(llm,'kimi',ctx(),async()=> '候选',{onReview:r=>report=r})).rejects.toThrow('模型调用失败')
    expect(report.status).toBe('error');expect(report.errorCode).toBe('request_failed')
    expect(report.rounds[0].modelReviewed).toBe(false)
  })
  it('records real Unicode edits without inventing a summary of unchanged text',()=>{
    expect(actualChanges('前缀🙂去重后缀','前缀🙂保留重复后缀')).toEqual([{before:'去重',after:'保留重复'}])
    expect(actualChanges('相同','相同')).toEqual([])
    expect(actualChanges('','新增')).toEqual([{before:'',after:'新增'}])
  })
  it('does not publish a successful status when cancellation occurs at the last callback',async()=>{
    const controller=new AbortController();let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(response())} as any
    await expect(runReviewedOptimization(llm,'kimi',ctx(),async()=> '候选',{signal:controller.signal,onReview:r=>{report=r;if(r.status==='passed')controller.abort()}})).rejects.toThrow('取消')
    expect(report.status).toBe('cancelled')
  })
  it('discloses unchanged text and review disagreement instead of inventing edits',async()=>{
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn().mockResolvedValueOnce(response([{kind:'addition',candidateQuote:'新增',reason:'未授权'}])).mockResolvedValueOnce(response()),sendMessage:vi.fn().mockResolvedValue('新增')} as any
    await runReviewedOptimization(llm,'kimi',ctx(),async()=> '新增',{onReview:r=>report=r})
    expect(report.changes).toEqual([]);expect(report.summary).toContain('文本未变化')
    expect(report.summary).toContain('判定波动')
  })
  it('checks the monotonic deadline before another call even if the timer has not run',async()=>{
    const now=vi.spyOn(performance,'now').mockReturnValue(0)
    let report!:FidelityReport
    const llm={sendMessageStructured:vi.fn()} as any
    try {
      await expect(runReviewedOptimization(llm,'kimi',ctx(),async()=>{now.mockReturnValue(100);return '候选'},{workflowBudgetMs:50,onReview:r=>report=r})).rejects.toThrow('预算')
      expect(llm.sendMessageStructured).not.toHaveBeenCalled()
      expect(report.status).toBe('timeout');expect(report.budgetMs).toBe(50)
    } finally {now.mockRestore()}
  })
})
