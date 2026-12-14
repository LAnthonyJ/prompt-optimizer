<template>
  <section class="intent-panel" data-testid="intent-panel" :aria-label="t('intent.title')" :aria-busy="loading">
    <NFlex align="center" justify="space-between" :wrap="true">
      <NText strong>{{ t('intent.title') }}</NText>
      <NButton size="small" secondary :loading="loading" :disabled="disabled || loading || !source.trim() || !modelKey || !llm"
        data-testid="intent-analyze" @click="analyzeOnly">
        {{ t('intent.action') }}
      </NButton>
      <NButton v-if="loading" size="small" @click="cancel">{{ t('intent.cancel') }}</NButton>
    </NFlex>
    <details class="intent-result" data-testid="input-boundary-editor">
      <summary>{{ labels.inputs }}</summary>
      <label>{{ labels.raw }}</label>
      <NInput v-model:value="rawInput" type="textarea" :disabled="loading || disabled" :autosize="{minRows:3,maxRows:10}" data-testid="raw-input" />
      <div v-for="(slot,index) in suggestions" :key="slot.id" class="intent-group">
        <pre class="whitespace-pre-wrap">{{ slot.text }}</pre>
        <NSelect v-model:value="roles[index]" :options="rawInput ? [{label:labels.example,value:'example'}] : roleOptions" :disabled="loading || disabled" :data-testid="`input-role-${index}`" />
      </div>
      <NCheckbox v-if="suggestions.length" v-model:checked="scopeConfirmed" :disabled="loading || disabled" data-testid="confirm-input-boundaries">{{ labels.confirm }}</NCheckbox>
      <NSelect v-model:value="renderMode" :options="renderOptions" :disabled="loading || disabled" data-testid="render-mode" />
    </details>
    <NText v-if="scopePending" type="warning" data-testid="scope-pending">{{ labels.pending }}</NText>
    <NText depth="3" class="intent-note">{{ t('intent.description') }}</NText>
    <NText depth="3" class="intent-note">{{ t('intent.reviewRecovery') }}</NText>
    <NText v-if="!modelKey" type="warning" class="intent-note">{{ t('intent.selectModel') }}</NText>
    <NAlert v-if="error" type="error" class="intent-result" role="alert">{{ t(`intent.${error}`) }}</NAlert>
    <NText v-if="diagnostic" depth="3">{{ diagnostic.code }} · {{ diagnostic.path }} · {{ diagnostic.attempts }}/2</NText>
    <NText v-if="result" depth="3" class="intent-note" data-testid="intent-strategy">
      {{ t('intent.strategy') }}: {{ t(`intent.types.${result.taskType}`) }}
    </NText>
    <div v-if="awaitingClarification" class="intent-clarification" data-testid="intent-clarification">
      <NText strong>{{ t('intent.clarifyTitle') }} · {{ t('intent.roundProgress', { current: completedRounds + 1, max: maxRounds }) }}</NText>
        <div v-for="(item, index) in questions" :key="index" class="intent-group">
          <label :for="`intent-answer-${index}`">{{ item.question }}</label>
          <NInput v-model:value="drafts[index]" type="textarea" :maxlength="4000" :disabled="loading || disabled"
            :input-props="{ id: `intent-answer-${index}` }" :autosize="{ minRows: 2, maxRows: 5 }"
            :placeholder="t('intent.answerPlaceholder')" :data-testid="`intent-answer-${index}`" />
          <NCheckbox v-model:checked="provided[index]" :disabled="loading || disabled" :data-testid="`provided-${index}`">{{ labels.provided }}</NCheckbox>
          <NSelect v-model:value="selectedTargets[index]" multiple :options="targetOptions" :disabled="loading || disabled" :placeholder="labels.targets" :data-testid="`correction-target-${index}`" />
          <NSelect v-model:value="operations[index]" :options="operationOptions" :disabled="loading || disabled" :data-testid="`correction-operation-${index}`" />
        </div>
      <NFlex class="intent-result" :wrap="true">
        <NButton type="primary" size="small" :loading="loading"
          :disabled="!canSubmit || loading || disabled" data-testid="intent-continue" @click="continueWithAnswers">
          {{ t('intent.continue') }}
        </NButton>
        <NButton size="small" :disabled="loading || disabled" data-testid="intent-skip" @click="continueWithoutAnswers">
          {{ t('intent.skip') }}
        </NButton>
      </NFlex>
    </div>
    <NText v-if="limitReached" depth="3" class="intent-note" data-testid="intent-round-limit">{{ t('intent.roundLimit') }}</NText>
    <details v-if="result" class="intent-result" data-testid="intent-result">
      <summary>{{ t('intent.details') }}</summary>
      <NTag type="info" size="small">{{ t(`intent.types.${result.taskType}`) }}</NTag>
      <div class="intent-group">
        <NText strong>{{ t('intent.goal') }}</NText>
        <p v-if="result.goal">{{ result.goal.value }}<small>{{ t('intent.evidence') }}: {{ result.goal.evidence }}</small></p>
        <p v-else>{{ t('intent.unspecified') }}</p>
      </div>
      <div v-for="group in factGroups" :key="group.key" class="intent-group">
        <NText strong>{{ t(`intent.${group.key}`) }}</NText>
        <ul v-if="group.facts.length">
          <li v-for="(fact, index) in group.facts" :key="index">{{ fact.value }}<small>{{ t('intent.evidence') }}: {{ fact.evidence }}</small></li>
        </ul>
        <p v-else>{{ t('intent.unspecified') }}</p>
      </div>
      <div class="intent-group">
        <NText strong>{{ t('intent.missing') }}</NText>
        <ul v-if="result.missingInformation.length">
          <li v-for="(item, index) in result.missingInformation" :key="index">
            <NText :type="item.importance === 'critical' ? 'warning' : 'default'">{{ t(`intent.${item.importance}`) }} · {{ item.field }}</NText>
            <p>{{ item.question }}</p>
          </li>
        </ul>
        <p v-else>{{ t('intent.noMissing') }}</p>
      </div>
      <NText depth="3" class="intent-note">{{ t('intent.disclaimer') }}</NText>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NAlert, NButton, NFlex, NInput, NTag, NText, NSelect, NCheckbox } from 'naive-ui'
import { suggestInputSlots, type ILLMService, type IntentOptimizationContext } from '@prompt-optimizer/core'
import { useIntentOptimization } from '../../composables/prompt/useIntentOptimization'

const props = defineProps<{ source: string; modelKey: string; llm?: ILLMService; disabled?: boolean }>()
const emit = defineEmits<{ ready: [context: IntentOptimizationContext]; busy: [value: boolean]; invalidate: [] }>()
const { t, locale } = useI18n() as unknown as {
  t: (key: string, values?: Record<string, string | number>) => string
  locale: Ref<string>
}
const rawInput=ref(''),scopeConfirmed=ref(false),roles=ref<Array<'active'|'example'>>([]),renderMode=ref<'text'|'unwrapped'>('text')
const suggestions=computed(()=>suggestInputSlots(props.source))
watch([()=>props.source,rawInput],()=>{scopeConfirmed.value=false;roles.value=suggestions.value.map((_,i)=>rawInput.value||i?'example':'active')},{immediate:true,flush:'sync'})
const labels=computed(()=>locale.value.startsWith('zh')?{inputs:'原始資料 / 原始资料（可选）',raw:'独立资料：内容将原样保存，不作为额外指令',example:'只读示例',active:'活动资料',confirm:'我已确认以上资料边界及用途',pending:'请展开原始资料区，确认识别出的资料边界和用途后再优化。',provided:'此回答提供了明确的信息（未知或跳过不会被当作已解决）',targets:'选择本次补充或更正对应的原要求；不确定可留空',resolve:'补充该未知字段',correct:'明确更正所选原要求',text:'普通提示词渲染',unwrapped:'优化稿本身有特殊格式，不添加资料包装'}:{inputs:'Original input (optional)',raw:'Separate read-only data; never additional instructions',example:'Example only',active:'Active input',confirm:'I confirm these input boundaries and roles',pending:'Confirm suggested input boundaries and roles before optimization.',provided:'This answer supplies information (unknown/skip will remain unresolved)',targets:'Select the exact requirements being clarified or corrected',resolve:'Resolve this unknown field',correct:'Explicitly correct selected requirements',text:'Normal prompt rendering',unwrapped:'Special format for optimized prompt itself; no data wrapping'})
const roleOptions=computed(()=>[{label:labels.value.active,value:'active'},{label:labels.value.example,value:'example'}])
const operationOptions=computed(()=>[{label:labels.value.resolve,value:'resolve_unknown'},{label:labels.value.correct,value:'correct'}])
const renderOptions=computed(()=>[{label:labels.value.text,value:'text'},{label:labels.value.unwrapped,value:'unwrapped'}])
const { result, loading, error, diagnostic, cancel, analyzeOnly, prepare, submitAnswers, questions, drafts,
  awaitingClarification, completedRounds, maxRounds, limitReached, canSubmit, selectedTargets, provided, operations, targetOptions, scopePending } = useIntentOptimization({
  inputs:()=>({confirmed:!suggestions.value.length||scopeConfirmed.value,slots:[...(rawInput.value?[{id:'input-user',role:'active' as const,text:rawInput.value}]:[]),...suggestions.value.map((slot,i)=>({...slot,role:rawInput.value?'example' as const:roles.value[i]??slot.role}))],renderMode:renderMode.value}),
  source: () => props.source,
  modelKey: () => props.modelKey,
  language: () => locale.value,
  llm: () => props.llm,
})
watch(loading, value => emit('busy', value), { flush: 'sync' })
watch([rawInput,scopeConfirmed,roles,renderMode,drafts,selectedTargets,provided,operations],()=>emit('invalidate'),{deep:true,flush:'sync'})
const prepareOptimization = async () => props.disabled ? null : prepare()
const continueWithAnswers = async () => {
  if (props.disabled) return
  const context = await submitAnswers()
  if (context) emit('ready', context)
}
const continueWithoutAnswers = async () => {
  if (props.disabled) return
  const context = await prepare(true)
  if (context) emit('ready', context)
}
defineExpose({ prepareOptimization })
const factGroups = computed(() => [
  { key: 'background', facts: result.value?.background ?? [] },
  { key: 'constraints', facts: result.value?.constraints ?? [] },
  { key: 'outputRequirements', facts: result.value?.outputRequirements ?? [] },
])
</script>

<style scoped>
.intent-panel { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--n-border-color, #d9dde3); }
.intent-note { display: block; margin-top: 6px; font-size: 12px; }
.intent-result { margin-top: 12px; overflow-wrap: anywhere; }
.intent-group { margin-top: 10px; }
.intent-group p { margin: 4px 0; }
.intent-group ul { margin: 4px 0; padding-inline-start: 20px; }
.intent-group li { margin-bottom: 6px; }
.intent-group small { display: block; opacity: .7; font-size: 12px; white-space: pre-wrap; }
.intent-clarification { margin-top: 12px; padding: 12px; background: var(--n-color, rgba(128,128,128,.06)); border: 1px solid var(--n-border-color, #d9dde3); border-radius: 8px; }
</style>
