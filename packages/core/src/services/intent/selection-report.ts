import { z } from 'zod'
import { fidelityReportSchema } from './review-report'

export const comparisonSchema=z.object({
  pairs:z.array(z.object({leftId:z.string(),rightId:z.string(),winner:z.string(),leftQuote:z.string(),rightQuote:z.string(),requirementIds:z.array(z.string()).min(1),reason:z.string().min(1).max(2000)}).strict()).max(3),
}).strict()
export type CandidateComparison=z.infer<typeof comparisonSchema>
export const candidateSelectionReportSchema=z.object({
  version:z.literal(1),source:z.string(),modelKey:z.string(),templateId:z.string(),
  startedAt:z.number(),finishedAt:z.number().optional(),budgetMs:z.number().positive().max(300000),
  status:z.enum(['pending','selected','kept_original','failed','cancelled','timeout','error']),
  selectionCompleted:z.boolean(),summary:z.string(),selectedId:z.string().optional(),finalPrompt:z.string().optional(),
  repairUsed:z.boolean(),recoveryUsed:z.boolean(),
  candidates:z.array(z.object({id:z.string(),strategy:z.enum(['original','minimal','constraints']),draft:z.string().optional(),instructions:z.string().optional(),duplicateOf:z.string().optional(),error:z.string().optional(),review:fidelityReportSchema.optional()}).strict()).max(3),
  comparison:comparisonSchema.optional(),diagnostics:z.array(z.string()),
  calls:z.array(z.object({index:z.number(),purpose:z.string(),startedAt:z.number(),finishedAt:z.number().optional(),ms:z.number().optional(),status:z.enum(['pending','completed','failed']),usage:z.object({inputTokens:z.number().nullable(),outputTokens:z.number().nullable(),cachedInputTokens:z.number().nullable(),totalTokens:z.number().nullable()}).nullable(),error:z.string().optional()}).strict()).max(9),
}).strict()
export type CandidateSelectionReport=z.infer<typeof candidateSelectionReportSchema>
