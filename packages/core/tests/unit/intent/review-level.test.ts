import {describe,it,expect,vi} from 'vitest'
import {enforceFidelity} from '../../../src/services/intent/fidelity'

describe('prompt review evaluates future instructions without weakening constraint checks',()=>{
  it('preserves a reusable JSON instruction rather than requiring its executed answer',async()=>{
    const context={source:'从{{text}}中提取编号。保留重复项，只输出JSON数组。',clarifications:[]} as any
    const candidate='提取{{text}}中的编号，按原文保留重复项；最终回答仅为JSON数组。'
    const llm={sendMessageStructured:vi.fn().mockResolvedValue({content:'{"passed":true,"issues":[]}'}),sendMessage:vi.fn()} as any
    expect(await enforceFidelity(llm,'test',context,candidate)).toBe(candidate)
    const system=llm.sendMessageStructured.mock.calls[0][0][0].content
    expect(system).toContain('INSTRUCTION FOR A FUTURE MODEL')
    expect(system).toContain('Missing a completed answer is never an omission')
    expect(llm.sendMessage).not.toHaveBeenCalled()
  })
  it('still rejects a real instruction contradiction after a failed repair',async()=>{
    const context={source:'提取{{text}}中的编号，保留重复项。',clarifications:[]} as any
    const review={content:JSON.stringify({passed:false,issues:[{kind:'contradiction',sourceQuote:'保留重复项',candidateQuote:'去重',reason:'删除重复项改变了明确要求'}]})}
    const llm={sendMessageStructured:vi.fn().mockResolvedValue(review),sendMessage:vi.fn().mockResolvedValue('提取{{text}}中的编号并去重。')} as any
    await expect(enforceFidelity(llm,'test',context,'提取{{text}}中的编号并去重。')).rejects.toThrow('仍未通过')
    expect(llm.sendMessageStructured).toHaveBeenCalledTimes(2)
  })
})
