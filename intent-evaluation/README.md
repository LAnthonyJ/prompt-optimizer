# Intent-Aware Prompt Optimization Agent

What must a rewrite keep, and when should the optimizer ask for clarification? I built a branch of [Prompt Optimizer v2.12.0](https://github.com/linshenkx/prompt-optimizer/tree/v2.12.0) to track the user's requirements through a rewrite and review the result before returning it.

[Recognition](../packages/core/src/services/intent/service.ts) → [Requirements](../packages/core/src/services/intent/requirements.ts) → [Rewrite](../packages/core/src/services/intent/optimization.ts) → [Fidelity review](../packages/core/src/services/intent/fidelity.ts) · [Tests](../packages/core/tests/unit/intent)

## Rewriting math prompts

I compared the baseline prompt and the agent's rewrite on all 1,319 GSM8K math problems using the same DeepSeek Flash settings. In my original project summary, I reported that exact-match accuracy rose from **88.55%** (1,168 correct) to **95.07%** (1,254 correct), a gain of **6.52 percentage points**. I also reported a **5.80%** reduction in token use, from 401,476 to 378,190.

## Development

After installing the workspace dependencies, run `pnpm --dir packages/core exec vitest run tests/unit/intent tests/unit/llm/stage3-usage.test.ts` to test the implementation.

## Scope and attribution

The November 4 archive uses a fixed pair of prompts and [PromptWizard](https://github.com/microsoft/PromptWizard) on [GSM8K](https://huggingface.co/datasets/openai/gsm8k/tree/740312add88f781978c0658806c59bc2815b9866). The archive supports the final accuracy. The changes in accuracy and token use come from my original summary and cannot be reconstructed from these files. The prompts predate the candidate selector, so these records cannot isolate its contribution.

I added intent recognition, review, candidate selection, recovery, the user interface and tests to the experimental branch. The base code and [AGPL license](../LICENSE) are retained. My merged [upstream PR #379](https://github.com/linshenkx/prompt-optimizer/pull/379) separately covers usage reporting for non-streaming chat completions.
