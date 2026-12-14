import { describe, it, expect, vi } from 'vitest'
import { enforceFidelity } from '../../../src/services/intent/fidelity'
const context = {source:'日期输出JSON数组，保留{{text}}', clarifications:[]} as any
const answer = (passed:boolean, issues:any[] = []) => ({content:JSON.stringify({passed,issues})})
describe('fidelity gate', () => {
  it('publishes a passing prompt without repair', async () => {
    const llm = {sendMessageStructured:vi.fn().mockResolvedValue(answer(true)),sendMessage:vi.fn()} as any
    expect(await enforceFidelity(llm,'test',context,'保留{{text}}')).toBe('保留{{text}}')
    expect(llm.sendMessage).not.toHaveBeenCalled()
  })
  it('repairs unsupported rules once and reviews again', async () => {
    const llm = {sendMessageStructured:vi.fn().mockResolvedValueOnce(answer(false,[{kind:'addition',evidence:'去重',reason:'未要求'}])).mockResolvedValueOnce(answer(true)),sendMessage:vi.fn().mockResolvedValue('日期{{text}}')} as any
    expect(await enforceFidelity(llm,'test',context,'去重{{text}}')).toBe('日期{{text}}')
    expect(llm.sendMessageStructured).toHaveBeenCalledTimes(2)
    expect(llm.sendMessage).toHaveBeenCalledTimes(1)
  })
  it('rejects fabricated review evidence', async () => {
    const llm = {sendMessageStructured:vi.fn().mockResolvedValue(answer(false,[{kind:'addition',evidence:'不存在',reason:'x'}]))} as any
    await expect(enforceFidelity(llm,'test',context,'{{text}}')).rejects.toThrow('无效')
  })
  it('rejects lost placeholders even when the model approves both drafts', async () => {
    const llm = {sendMessageStructured:vi.fn().mockResolvedValue(answer(true)),sendMessage:vi.fn().mockResolvedValue('仍缺少变量')} as any
    await expect(enforceFidelity(llm,'test',context,'缺少变量')).rejects.toThrow('仍未通过')
    expect(llm.sendMessage).toHaveBeenCalledTimes(1)
  })
})
