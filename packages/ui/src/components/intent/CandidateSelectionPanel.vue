<template>
  <details v-if="report" class="my-2 p-2 border rounded" data-testid="candidate-selection-report">
    <summary>{{ zh ? '候选生成与自动筛选' : 'Candidate selection' }} · {{ report.status }}</summary>
    <p>{{ report.summary }}</p>
    <p>{{ zh ? '最终选择' : 'Selected' }}: {{ report.selectedId || '—' }} · {{ report.calls.length }}/9 · {{ report.budgetMs/1000 }}s</p>
    <p>{{ zh ? '模型比较不等于下游效果验证；费用未知不表示免费。' : 'Model comparison does not prove downstream gains. Unknown usage is not free.' }}</p>
    <section v-for="c in report.candidates" :key="c.id" class="mt-2 border-t">
      <strong>{{ c.id }} · {{ c.strategy }} · {{ c.review?.status || 'pending' }}</strong>
      <p v-if="c.duplicateOf">{{ zh ? '与已有版本相同，复用门禁' : 'Duplicate; gate reused' }}: {{ c.duplicateOf }}</p>
      <p v-if="c.error">{{ c.error }}</p>
      <details><summary>{{ zh ? '查看候选' : 'Candidate text' }}</summary><pre class="whitespace-pre-wrap break-words">{{ c.instructions || c.draft }}</pre></details>
      <FidelityReviewPanel v-if="c.review" :report="c.review" />
    </section>
    <section v-if="report.comparison">
      <p v-for="(p,i) in report.comparison.pairs" :key="i">{{ p.leftId }} / {{ p.rightId }} → {{ p.winner }}: {{ p.reason }}<br />{{ p.requirementIds.join(', ') }}<br /><q>{{ p.leftQuote }}</q> / <q>{{ p.rightQuote }}</q></p>
    </section>
    <p v-for="(d,i) in report.diagnostics" :key="i">{{ d }}</p>
    <details><summary>{{ zh ? '逐次用量与耗时' : 'Calls and timing' }}</summary>
      <p v-for="c in report.calls" :key="c.index">{{ c.index }} · {{ c.purpose }} · {{ c.status }} · {{ c.ms?.toFixed(1) || '—' }}ms · {{ c.usage?.totalTokens ?? (zh ? '用量未知' : 'unknown usage') }} token</p>
    </details>
  </details>
</template>
<script setup lang="ts">
import { computed, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CandidateSelectionReport } from '@prompt-optimizer/core'
import FidelityReviewPanel from './FidelityReviewPanel.vue'
defineProps<{report:CandidateSelectionReport|null}>()
const {locale}=useI18n() as unknown as {locale:Ref<string>}
const zh=computed(()=>locale.value.startsWith('zh'))
</script>
