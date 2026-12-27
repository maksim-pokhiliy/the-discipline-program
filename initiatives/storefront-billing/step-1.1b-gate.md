# Step 1.1b — gate record

**The step.** The purchase endpoints. Prompt: `step-1.1b-prompt.md`. Mode full, calibre full, stock (a cloud container). Branch `claude/project-thread-toko2f` from `main`.

## His answers at the contour, 2026-12-27

- **Mode:** «полный».
- **His check at the end:** «конечно, локально переключусь на рабочую ветку, запущу и пройду по чек-листу, который ты мне скинешь».
- **A migration:** «конечно можно миграцию, если это часть фичи». Applying it to production is asked for apart.
- **The api-server tests:** «конечно можно. кстати удали это правило, оно больше неактуально» (#510).
- **What goes out:** his standing go-ahead for cloud sessions: the push and the pull request; docs merge as they open. The merge of the code is his.
- **A program already paid for inside another product:** he first asked whether that can happen today (it cannot: nothing writes a binding before 3.1), then doubted a full refusal: «правильно ли это бизнесу запрещать юзеру платить деньги?». The rule that came out of it is D-27; his word: «да, берём».
- **The run.** A spawned executor cannot spawn agents in this container, so the planner orchestrates the `/ai-shared:feature` stages himself: every stage is still an agent of its own, and he writes no code.
- The rulings on repeat payments and on the token are D-26.

## The plan gate, 2026-12-27

The design and the plan are ratified as written: one pull request, 14 tasks, one additive migration. One agent did the research, another the design and the plan. The rulings, all the planner's:

- **One payable page per training plan**, wider than the prompt's R4: two open pages for bundles that share a program would let the athlete pay for it twice without being told, which D-27 promises he is. Overlapping bundles are bought one after another.
- **An invoice lives one hour**, not monobank's 24: an old price or a forgotten page does not stay payable for a day.
- **D-27 holds for an extension and a "pay now" as well.**
- **A parallel request is a 409 `PURCHASE_IN_PROGRESS`:** a double click is no server error; the screen of 2.3 asks again on that code.
- **The purchase record is written before monobank is called** and holds the terms as sold, because the admin edits a price in place. An earlier invoice is replaced only when its status, read after the remove, says it is dead.
- **A cancel drops the card token from our row and does not call monobank.** One card may stand behind several subscriptions.
- **An extension keeps the start of the current period**, and the machine calls any paid period that starts before the row's end `STALE`. 1.2 owes one more duty: the dates of an extension are fixed once, with its transaction.
- **The list also carries the price's id and whether it renews**, or 2.3 would have a pay button and nothing to send.
- **Fence:** one false sentence each in `packages/api-server/src/infrastructure/README.md` and `apps/platform/README.md`.
- **Open for the owner's check:** what monobank does with a `localhost` webhook address; what a declined invoice answers afterwards.
