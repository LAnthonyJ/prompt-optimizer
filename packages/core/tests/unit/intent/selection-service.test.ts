import {beforeEach,describe,expect,it,vi} from 'vitest'
import {PromptService} from '../../../src/services/prompt/service'
import {runCandidateSelection} from '../../../src/services/intent/candidate-selection'
vi.mock('../../../src/services/intent/candidate-selection',async(original)=>({...await original<typeof import('../../../src/services/intent/candidate-selection')>(),runCandidateSelection:vi.fn().mockResolvedValue('reviewed-selection')}))
const request=()=>({optimizationMode:'user',targetPrompt:'写提醒',modelKey:'test',templateId:'template',multiCandidate:true,intentContext:{source:'写提醒',modelKey:'test',analysis:{taskType:'general',goal:{value:'写提醒',evidence:'写提醒',sourceId:'source'},background:[],constraints:[],outputRequirements:[],missingInformation:[]},clarifications:[],skippedClarification:true,boundary:{version:3,sourceRevision:'写提醒',inputsConfirmed:true,inputSlots:[],questionBindings:[],authorizations:[],renderMode:'text'}}}) as any
function service(){
 const llm={sendMessage:vi.fn(),sendMessageStream:vi.fn()} as any
 const result=new PromptService({getModel:vi.fn().mockResolvedValue({id:'test',enabled:true})} as any,llm,{getTemplate:vi.fn().mockResolvedValue({id:'template',content:'优化{{originalPrompt}}',metadata:{templateType:'userOptimize',version:'1',language:'zh'}})} as any,{} as any)
 return {result,llm}
}
beforeEach(()=>vi.clearAllMocks())
describe('selection service dispatch',()=>{
 it('uses the same orchestrator in non-streaming and streaming routes',async()=>{
  const {result,llm}=service(),r=request(),selection=vi.fn();r.onSelection=selection
  expect(await result.optimizePrompt(r)).toBe('reviewed-selection')
  const onToken=vi.fn(),onComplete=vi.fn(),onError=vi.fn()
  await result.optimizePromptStream(r,{onToken,onComplete,onError})
  expect(runCandidateSelection).toHaveBeenCalledTimes(2);expect(onToken).toHaveBeenCalledWith('reviewed-selection');expect(onComplete).toHaveBeenCalledWith({content:'reviewed-selection'});expect(onError).not.toHaveBeenCalled();expect(llm.sendMessageStream).not.toHaveBeenCalled()
  expect(vi.mocked(runCandidateSelection).mock.calls[1][4]).toMatchObject({onSelection:selection})
 })
 it.each(['missing-context','system-mode','advanced','images'])('rejects unsupported requests before selection: %s',async(mode)=>{
  const {result}=service(),r=request()
  if(mode==='missing-context')delete r.intentContext
  if(mode==='system-mode')r.optimizationMode='system'
  if(mode==='advanced')r.advancedContext={variables:{}}
  if(mode==='images')r.inputImages=[{}]
  await expect(result.optimizePrompt(r)).rejects.toThrow('多候选');expect(runCandidateSelection).not.toHaveBeenCalled()
 })
})
