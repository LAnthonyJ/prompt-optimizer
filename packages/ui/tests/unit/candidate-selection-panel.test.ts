import {mount} from '@vue/test-utils'
import {describe,it,expect} from 'vitest'
import CandidateSelectionPanel from '../../src/components/intent/CandidateSelectionPanel.vue'
const report:any={version:1,source:'源文',modelKey:'deepseek',templateId:'template',startedAt:1,budgetMs:300000,status:'kept_original',selectionCompleted:false,summary:'比较未完成，保留合规原文',selectedId:'original',finalPrompt:'源文',repairUsed:false,recoveryUsed:true,candidates:[{id:'original',strategy:'original',instructions:'<img src=x onerror=alert(1)>'},{id:'candidate-1',strategy:'minimal',duplicateOf:'original'}],diagnostics:['未知比较引用'],calls:[{index:1,purpose:'comparison',startedAt:1,status:'failed',usage:null,ms:20}]}
describe('candidate selection display',()=>{
 it('shows fallback, duplicate and unknown usage without claiming a win',()=>{
  const w=mount(CandidateSelectionPanel,{props:{report}})
  expect(w.text()).toContain('kept_original');expect(w.text()).toContain('比较未完成');expect(w.text()).toContain('unknown usage');expect(w.text()).toContain('candidate-1');expect(w.text()).toContain('未知比较引用');w.unmount()
 })
 it('renders instructions only as text and hides nonexistent history reports',()=>{
  const w=mount(CandidateSelectionPanel,{props:{report}});expect(w.find('img').exists()).toBe(false);expect(w.text()).toContain('<img');w.unmount()
  const empty=mount(CandidateSelectionPanel,{props:{report:null}});expect(empty.find('details').exists()).toBe(false);empty.unmount()
 })
})
