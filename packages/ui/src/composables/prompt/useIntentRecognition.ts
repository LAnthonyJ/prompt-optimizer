import { ref, watch, onScopeDispose } from 'vue'
import { recognizeIntent, IntentResponseError, type IntentAnalysis, type IntentClarification, type ILLMService, type TrustedBoundary } from '@prompt-optimizer/core'

export function useIntentRecognition(options: {
  source: () => string
  modelKey: () => string
  language: () => string
  llm: () => ILLMService | undefined
  boundary?: () => TrustedBoundary | undefined
  extraIdentity?: () => string
}) {
  const result = ref<IntentAnalysis | null>(null)
  const loading = ref(false)
  const error = ref<'invalidResponse' | 'requestFailed' | null>(null)
  const diagnostic = ref<{code:string;path:string;attempts:number}|null>(null)
  let controller: AbortController | undefined
  const cancel = () => { revision++; controller?.abort() }
  let revision = 0
  let disposed = false

  watch([options.source, options.modelKey, options.language, () => options.extraIdentity?.()], () => {
    cancel()
    result.value = null
    error.value = null
    diagnostic.value = null
  }, { flush: 'sync' })
  onScopeDispose(() => { disposed = true; cancel() })

  async function analyze(clarifications: IntentClarification[] = []) {
    const source = options.source()
    const modelKey = options.modelKey()
    const llm = options.llm()
    if (loading.value || !source.trim() || !modelKey || !llm) return
    controller = new AbortController()
    const requestRevision = ++revision
    loading.value = true
    result.value = null
    error.value = null
    diagnostic.value = null
    try {
      const analysis = await recognizeIntent(llm, source, modelKey, options.language(), clarifications, controller.signal, options.boundary?.())
      if (!disposed && requestRevision === revision) {
        result.value = analysis
        return analysis
      }
    } catch (cause) {
      if (!disposed && requestRevision === revision) {
        if(cause instanceof IntentResponseError)diagnostic.value={code:cause.code,path:cause.path,attempts:cause.attempts}
        error.value = cause instanceof IntentResponseError ? 'invalidResponse' : 'requestFailed'
      }
    } finally {
      if (!disposed) loading.value = false
    }
  }
  return { result, loading, error, diagnostic, analyze, cancel }
}
