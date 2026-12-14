<template>
  <details class="my-2 p-2 border rounded" data-testid="fidelity-report">
    <summary>{{ t('review.title') }} · {{ report ? t(`review.status.${report.status}`) : t('review.unrecorded') }}</summary>
    <p v-if="!report">{{ t('review.legacy') }}</p>
    <template v-else>
      <p>{{ t('review.scope') }}</p>
      <p>{{ report.summary }}</p>
      <p v-if="report.errorCode">{{ t(`review.error.${report.errorCode}`) }}</p>
      <details v-if="report.diagnostics?.length" data-testid="review-diagnostics">
        <summary>{{ t('reviewDiagnostics.title') }}</summary>
        <p>{{ t('reviewDiagnostics.note') }}</p>
        <ul><li v-for="(item,i) in report.diagnostics" :key="i">
          {{ t('review.round') }} {{item.round}} · {{ t('reviewDiagnostics.attempt') }} {{item.attempt}} · {{item.code}} · {{item.path}}:
          {{item.message}} · {{ t(item.recovered ? 'reviewDiagnostics.recovered' : 'reviewDiagnostics.unresolved') }}
        </li></ul>
      </details>
      <details v-if="report.changes?.length"><summary>{{ t('review.changes') }}</summary>
        <div v-for="(change,i) in report.changes" :key="i">
          <p>{{ t('review.before') }}</p><pre class="whitespace-pre-wrap break-words">{{change.before}}</pre>
          <p>{{ t('review.after') }}</p><pre class="whitespace-pre-wrap break-words">{{change.after}}</pre>
        </div>
      </details>
      <p>{{ t('review.started') }}: {{ new Date(report.startedAt).toLocaleString() }}</p>
      <p>{{ t('review.model') }}: {{ report.modelKey }} · {{ t('review.template') }}: {{ report.templateId }}</p>
      <p>{{ t('review.calls') }}: {{ report.calls }} · {{ t('review.revisions') }}: {{ report.revisions }}</p>
      <p v-if="report.budgetMs">{{ t('review.budget') }}: {{ report.budgetMs / 1000 }}s</p>
      <details><summary>{{ t('review.source') }}</summary><pre class="whitespace-pre-wrap break-words">{{ report.source }}</pre></details>
      <details v-if="report.boundary" data-testid="trusted-input-report">
        <summary>{{ locale.startsWith('zh') ? '已确认的资料及更正范围' : 'Confirmed inputs and correction scope' }}</summary>
        <div v-for="slot in report.boundary.inputSlots" :key="slot.id">
          <strong>{{ slot.id }} · {{ slot.role }}</strong><pre class="whitespace-pre-wrap break-words">{{ slot.text }}</pre>
        </div>
        <p v-for="(auth,i) in report.boundary.authorizations" :key="i">{{ auth.operation }} · {{ auth.answerId }} → {{ auth.targetRequirementIds.join(', ') }}</p>
      </details>
      <details v-if="report.answers?.length"><summary>{{ t('review.answers') }}</summary><pre v-for="(answer,i) in report.answers" :key="i" class="whitespace-pre-wrap break-words">{{answer}}</pre></details>
      <section v-for="(round,index) in report.rounds" :key="index" class="mt-2 border-t pt-2">
        <strong>{{ t('review.round') }} {{ index+1 }}</strong>
        <p>{{ t('review.nonEmpty') }}: {{ round.checks.nonEmpty ? '✓' : '✗' }} · {{ t('review.placeholders') }}: {{ round.checks.placeholders ? '✓' : '✗' }} · {{ t('review.modelReview') }}: {{ round.modelReviewed ? t('review.completed') : t('review.skipped') }}</p>
        <ul v-if="round.issues.length">
          <li v-for="(issue,i) in round.issues" :key="i">
            <strong>{{ t(`review.kind.${issue.kind}`) }}</strong>: {{ issue.reason }}
            <blockquote v-if="issue.sourceQuote">{{ t('review.sourceQuote') }}: {{ issue.sourceQuote }}</blockquote>
            <blockquote v-if="issue.candidateQuote">{{ t('review.candidateQuote') }}: {{ issue.candidateQuote }}</blockquote>
          </li>
        </ul>
        <details v-if="round.coverage" data-testid="requirement-coverage"><summary>{{ report.version === 2 ? "Requirement coverage / 需求覆盖" : "Coverage" }}</summary><ul><li v-for="c in round.coverage" :key="c.requirementId">{{ c.requirementId }} · {{ c.status }}: {{ c.reason }}<blockquote>{{ c.candidateQuote }}</blockquote></li></ul></details>
        <p v-if="!round.issues.length && round.modelReviewed">{{ t('review.noIssues') }}</p>
        <details><summary>{{ t('review.candidate') }}</summary><pre class="whitespace-pre-wrap break-words">{{ round.candidate }}</pre></details>
      </section>
      <p>{{ t('review.limit') }}</p>
    </template>
  </details>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ref, type Ref } from 'vue'
import type { FidelityReport } from '@prompt-optimizer/core'
defineProps<{report:FidelityReport|null}>()
const composer=useI18n()
const {t}=composer
const locale=(composer as unknown as {locale?:Ref<string>}).locale??ref('en-US')
</script>
