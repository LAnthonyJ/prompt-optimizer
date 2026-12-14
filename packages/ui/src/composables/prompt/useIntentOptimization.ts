import { ref, watch, computed } from 'vue'
import { buildRequirements, type TrustedBoundary, type InputSlot, type IntentClarification, type IntentOptimizationContext } from '@prompt-optimizer/core'
import { useIntentRecognition } from './useIntentRecognition'

export function useIntentOptimization(options: Parameters<typeof useIntentRecognition>[0] & { inputs?:()=>{confirmed:boolean;slots:InputSlot[];renderMode:'text'|'unwrapped'} }) {
  const questionBindings=ref<TrustedBoundary['questionBindings']>([]),authorizations=ref<TrustedBoundary['authorizations']>([])
  const selectedTargets=ref<string[][]>([]),provided=ref<boolean[]>([]),operations=ref<Array<'resolve_unknown'|'correct'>>([]),identities=ref<Array<{questionId:string;fieldId:string}>>([])
  const boundary=():TrustedBoundary|undefined=>options.inputs?{version:3,sourceRevision:options.source(),inputsConfirmed:options.inputs().confirmed,inputSlots:JSON.parse(JSON.stringify(options.inputs().slots)),questionBindings:JSON.parse(JSON.stringify(questionBindings.value)),authorizations:JSON.parse(JSON.stringify(authorizations.value)),renderMode:options.inputs().renderMode}:undefined
  const recognition = useIntentRecognition({...options,boundary,extraIdentity:()=>JSON.stringify(options.inputs?.())})
  const scopePending=computed(()=>!!options.inputs&&!options.inputs().confirmed)
  const targetOptions=computed(()=>{
    if(!recognition.result.value||scopePending.value)return []
    const state=buildRequirements({source:options.source(),modelKey:options.modelKey(),analysis:recognition.result.value,clarifications:clarifications.value,skippedClarification:true,boundary:boundary()})
    return state.requirements.filter(r=>r.sourceId==='source'&&r.scope==='instruction').map(r=>({value:r.id,label:r.quote.slice(0,100)}))
  })
  const questions = ref<NonNullable<typeof recognition.result.value>['missingInformation']>([])
  const drafts = ref<string[]>([])
  const clarifications = ref<IntentClarification[]>([])
  const awaitingClarification = ref(false)
  const maxRounds = 3
  const completedRounds = ref(0)
  const limitReached = computed(() => completedRounds.value >= maxRounds)
  let acceptedAnswerCount = 0
  let pendingSubmission = false
  const canSubmit = computed(() => questions.value.length > 0 && questions.value.every((_, index) => drafts.value[index]?.trim()&&(operations.value[index]!=='correct'||selectedTargets.value[index]?.length)))

  function reset() {
    questions.value = []; drafts.value = []; clarifications.value = []
    awaitingClarification.value = false; completedRounds.value = 0
    acceptedAnswerCount = 0; pendingSubmission = false
    questionBindings.value=[];authorizations.value=[];selectedTargets.value=[];provided.value=[];operations.value=[];identities.value=[]
  }
  watch([options.source, options.modelKey, options.language, () => JSON.stringify(options.inputs?.())], reset, { flush: 'sync' })

  async function analyzeOnly() {
    if (recognition.loading.value||scopePending.value) return
    reset()
    await recognition.analyze()
  }

  async function prepare(skip = false): Promise<IntentOptimizationContext | null> {
    if (recognition.loading.value||scopePending.value) return null
    // Retrying via the main optimize button must finish the same submission,
    // rather than starting an uncounted fourth clarification round.
    if (!skip && pendingSubmission && !recognition.result.value) return submitAnswers()
    const analysis = recognition.result.value ?? await recognition.analyze(clarifications.value)
    if (!analysis) return null
    const critical = analysis.missingInformation.filter(item => item.importance === 'critical')
    if (critical.length && !skip && !limitReached.value) {
      if (!awaitingClarification.value) {
        questions.value = critical
        drafts.value = critical.map(() => '')
        identities.value=critical.map(q=>({questionId:crypto.randomUUID(),fieldId:questionBindings.value.some(b=>b.fieldId===q.fieldId)?q.fieldId!:crypto.randomUUID()}))
        selectedTargets.value=critical.map(()=>[]);provided.value=critical.map(()=>false);operations.value=critical.map(()=>'resolve_unknown')
      }
      awaitingClarification.value = true
      return null
    }
    awaitingClarification.value = false
    return {
      source: options.source(), modelKey: options.modelKey(), analysis,
      clarifications: clarifications.value.map(item => ({ ...item })),
      skippedClarification: critical.length > 0,
      boundary: boundary(),
    }
  }

  async function submitAnswers(): Promise<IntentOptimizationContext | null> {
    if (!awaitingClarification.value || !canSubmit.value || limitReached.value || recognition.loading.value) return null
    const answers = questions.value.map((item,index)=>({questionId:identities.value[index].questionId,fieldId:identities.value[index].fieldId,field:item.field,question:item.question,answer:drafts.value[index].trim(),confirmedProvided:provided.value[index]}))
    // These records come only from explicit UI selection; never from model response fields.
    questionBindings.value=questionBindings.value.filter(q=>!answers.some(a=>a.questionId===q.questionId))
    authorizations.value=authorizations.value.filter(a=>!answers.some(c=>c.questionId===a.questionId))
    answers.forEach((a,index)=>{
      const selected=selectedTargets.value[index]??[]
      const targets=selected.length?selected:operations.value[index]==='resolve_unknown'?[`pending:${a.fieldId}`]:[]
      if(targets.length){
        questionBindings.value.push({questionId:a.questionId,fieldId:a.fieldId,fieldLabel:a.field,question:a.question,targetRequirementIds:[...targets],confirmedBy:'user'})
        if(a.confirmedProvided)authorizations.value.push({answerId:`answer-${acceptedAnswerCount+index}`,questionId:a.questionId,targetRequirementIds:[...targets],operation:operations.value[index],confirmedBy:'user'})
      }
    })
    // Keep answers on failure so retries do not discard the user's work.
    clarifications.value = [...clarifications.value.slice(0, acceptedAnswerCount), ...answers]
    pendingSubmission = true
    const analysis = await recognition.analyze(clarifications.value)
    if (!analysis) return null
    pendingSubmission = false
    acceptedAnswerCount = clarifications.value.length
    completedRounds.value++
    awaitingClarification.value = false
    return prepare()
  }

  return { ...recognition, analyzeOnly, prepare, submitAnswers, questions, drafts, clarifications,
    awaitingClarification, completedRounds, maxRounds, limitReached, canSubmit, selectedTargets, provided, operations, targetOptions, scopePending }
}
