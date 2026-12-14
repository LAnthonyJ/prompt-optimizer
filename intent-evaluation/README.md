# Intent-aware prompt optimization

What must a rewrite keep, and when should the optimizer ask for clarification? I built a branch of [Prompt Optimizer v2.12.0](https://github.com/linshenkx/prompt-optimizer/tree/v2.12.0) to track the user's requirements through a rewrite and review the result before returning it.

[Recognition](../packages/core/src/services/intent/service.ts) → [Requirements](../packages/core/src/services/intent/requirements.ts) → [Rewrite](../packages/core/src/services/intent/optimization.ts) → [Fidelity review](../packages/core/src/services/intent/fidelity.ts) · [Tests](../packages/core/tests/unit/intent)

## One frozen comparison

I ran the baseline and rewritten math instructions on the same 1,319 GSM8K questions with DeepSeek Flash at temperature zero. I used PromptWizard's evaluation workflow, with a fixed pair of prompts. This comparison covers the frozen prompts from November 4, 2026. It cannot isolate individual modules or measure the candidate selector added later.

| Metric | Baseline | Rewrite |
|---|---:|---:|
| Correct | 1,242 / 1,319 | 1,254 / 1,319 |
| Accuracy | 94.16% | 95.07% |
| Downstream input + output tokens | 401,476 | 398,283 |
| Including one-time preparation | 401,476 | 403,320 |

The rewrite corrected **17** answers and lost **5**. The net change was **+0.91 percentage points**. Downstream token use fell 0.80%. Including 5,037 preparation tokens increased total usage 0.46% on this run. This comparison uses a single benchmark and model, with no monetary cost claim.

## Recalculate without an API key

Run `python intent-evaluation/check.py`. It checks paired correctness flags and token counts by question digest. [Prompts and overhead](prompts.json) · [Paired results](paired.tsv) · [Script](check.py)

The extract omits provider IDs, raw questions and generated reasoning. It verifies the arithmetic of the recorded grades, without rerunning the model. [GSM8K dataset revision](https://huggingface.co/datasets/openai/gsm8k/tree/740312add88f781978c0658806c59bc2815b9866) · [PromptWizard](https://github.com/microsoft/PromptWizard)

To test the implementation after installing workspace dependencies, run `pnpm --dir packages/core exec vitest run tests/unit/intent tests/unit/llm/stage3-usage.test.ts`.

## Scope and attribution

This branch adds the intent service, review logic, selection, recovery, UI and related tests to the upstream project. The base code and [AGPL license](../LICENSE) are retained. My merged [upstream PR #379](https://github.com/linshenkx/prompt-optimizer/pull/379) separately covers usage reporting for non-streaming chat completions.
