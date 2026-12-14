import {effectScope,reactive,ref} from 'vue'
import {describe,it,expect,vi} from 'vitest'
import {useBasicWorkspaceLogic} from '../../src/composables/workspaces/useBasicWorkspaceLogic'
vi.mock('../../src/composables/ui/useToast',()=>({useToast:()=>({success:vi.fn(),error:vi.fn(),warning:vi.fn()})}))
vi.mock('vue-i18n',async(original)=>({...await original<typeof import('vue-i18n')>(),useI18n:()=>({t:(k:string)=>k})}))
const review={version:3,source:'源文',modelKey:'deepseek',templateId:'template',startedAt:1,status:'passed',revisions:0,calls:1,rounds:[],changes:[],summary:'通过',answers:[],finalPrompt:'最终结果'}
const report={version:1,source:'源文',modelKey:'deepseek',templateId:'template',startedAt:1,budgetMs:300000,status:'selected',selectionCompleted:true,summary:'选择',selectedId:'candidate-1',finalPrompt:'最终结果',repairUsed:false,recoveryUsed:false,candidates:[{id:'candidate-1',strategy:'minimal',instructions:'最终结果',review}],diagnostics:[],calls:[]}
function setup(service:any){
 const store:any=reactive({prompt:'源文',optimizedPrompt:'之前结果',reasoning:'',chainId:'',versionId:'',testContent:'',selectedOptimizeModelKey:'deepseek',selectedTestModelKey:'deepseek',selectedTemplateId:'template',selectedIterateTemplateId:'',isCompareMode:false,updatePrompt:(v:string)=>store.prompt=v,updateOptimizedResult:(v:any)=>Object.assign(store,v),saveSession:vi.fn()})
 let saved:any;const historyManager={createNewChain:vi.fn(async(v:any)=>{saved=v;return {chainId:'chain',versions:[v],currentRecord:v}})}
 const scope=effectScope();const logic=scope.run(()=>useBasicWorkspaceLogic({services:ref({promptService:{optimizePromptStream:service},historyManager} as any),sessionStore:store,optimizationMode:'user',promptRecordType:'userOptimize' as any}))!
 return {logic,scope,store,historyManager,saved:()=>saved}
}
describe('Basic candidate history and invalidation',()=>{
 it('commits only a matching selection and restores it from successful history',async()=>{
  const s=setup(async(req:any,cb:any)=>{req.onSelection(report);req.onReview(review);cb.onToken('最终结果');await cb.onComplete()})
  await s.logic.handleOptimize({intentContext:{} as any,multiCandidate:true})
  expect(s.store.optimizedPrompt).toBe('最终结果');expect(s.saved().metadata.candidateSelection.selectedId).toBe('candidate-1')
  s.logic.handleSwitchVersion(s.saved());expect(s.logic.selectionReport.value?.selectedId).toBe('candidate-1')
  s.store.optimizedPrompt='手工修改';expect(s.logic.selectionReport.value).toBeNull();s.scope.stop()
 })
 it('rejects a result whose selection is missing and does not create successful history',async()=>{
  const s=setup(async(req:any,cb:any)=>{req.onReview(review);cb.onToken('最终结果');await cb.onComplete()})
  await s.logic.handleOptimize({intentContext:{} as any,multiCandidate:true})
  expect(s.store.optimizedPrompt).toBe('之前结果');expect(s.historyManager.createNewChain).not.toHaveBeenCalled();s.scope.stop()
 })
 it.each(['source','manual-edit','scope'])('discards late publication after %s changes',async(mode)=>{
  let finish!:()=>void
  const s=setup(async(req:any,cb:any)=>{req.onSelection(report);req.onReview(review);await new Promise<void>(resolve=>finish=resolve);cb.onToken('最终结果');await cb.onComplete()})
  const pending=s.logic.handleOptimize({intentContext:{} as any,multiCandidate:true})
  if(mode==='source')s.store.prompt='新源文'
  if(mode==='manual-edit')s.store.optimizedPrompt='手工输入'
  if(mode==='scope')s.logic.invalidateReview()
  finish();await pending
  expect(s.historyManager.createNewChain).not.toHaveBeenCalled();expect(s.store.optimizedPrompt).not.toBe('最终结果');expect(s.logic.selectionReport.value).toBeNull();s.scope.stop()
 })
})
