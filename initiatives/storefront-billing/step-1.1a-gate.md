# Step 1.1a — gate record

**The step.** The access gate and the subscription state machine. Prompt: `step-1.1a-prompt.md`. Mode full, calibre full, stock. Branch `feat/storefront-billing-access-gate` from `main`.

## The go-aheads

- **The question (2026-12-22):** «Даёшь добро на пуш доков этого шага по мере готовности? Это промпты, доска и журнал, отдельными ПР в `main`, которые я сразу мержу», and, at the end of the same message, the push, the pull request and the merge of `chore/local-db-port`.
- **His answer (2026-12-22):** «даю добро на пуш всего в рамках этого шага по готовности. мержить по готовности можешь всё что идёт без моего гейта. а что с моим гейтом - просто создавай ПР».
- **What it covers.** The step's docs, pushed and merged as they are written. The step's code, pushed with its one pull request once it is verified; its merge is his. A release to production is not named and is asked for apart.

## What went out on it

- #504, `chore/local-db-port`: the local database on port 5460. Merged 2026-12-22 as `a693b5cf9`.
- The step's docs, first batch: the prompt, this record, the board, D-7 amended, SB-129.
