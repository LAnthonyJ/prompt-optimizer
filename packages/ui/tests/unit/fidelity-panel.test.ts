import {mount} from '@vue/test-utils'
import {describe,it,expect} from 'vitest'
import FidelityReviewPanel from '../../src/components/intent/FidelityReviewPanel.vue'
const report:any={version:1,source:'日期提取',modelKey:'kimi',templateId:'professional',startedAt:1,status:'repaired',revisions:1,calls:4,summary:'修订并复检',rounds:[{candidate:'去重',checks:{nonEmpty:true,placeholders:true},modelReviewed:true,issues:[{kind:'addition',sourceQuote:'',candidateQuote:'去重',reason:'原文未要求去重'}]},{candidate:'提取日期',checks:{nonEmpty:true,placeholders:true},modelReviewed:true,issues:[]}]}
describe('fidelity review report',()=>{
  it('shows precise failing fields and recovery outcome without raw responses',()=>{
    const wrapper=mount(FidelityReviewPanel,{props:{report:{...report,calls:5,diagnostics:[{round:1,attempt:1,code:'candidate_quote',path:'issues.0.candidateQuote',message:'引文未逐字匹配',recovered:true}]}}})
    expect(wrapper.get('[data-testid="review-diagnostics"]').text()).toContain('issues.0.candidateQuote')
    expect(wrapper.text()).toContain('Recovered after re-review')
    wrapper.unmount()
  })
  it('does not fabricate an approval for an older record',()=>{
    const wrapper=mount(FidelityReviewPanel,{props:{report:null}})
    expect(wrapper.findAll('section')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('去重')
    wrapper.unmount()
  })
  it('shows the source, evidence and both actual candidates',()=>{
    const wrapper=mount(FidelityReviewPanel,{props:{report}})
    expect(wrapper.findAll('section')).toHaveLength(2)
    expect(wrapper.text()).toContain('原文未要求去重')
    expect(wrapper.text()).toContain('提取日期')
    expect(wrapper.text()).toContain('kimi');expect(wrapper.text()).toContain('professional')
    wrapper.unmount()
  })
  it('renders candidate content as text, never executable markup',()=>{
    const wrapper=mount(FidelityReviewPanel,{props:{report:{...report,status:'failed',rounds:[{...report.rounds[0],candidate:'<img src=x onerror=alert(1)>'}]}}})
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain('<img')
    wrapper.unmount()
  })
})
