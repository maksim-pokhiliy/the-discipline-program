# Step 1.4 — gate record

**The step.** An athlete whose subscription is closed sees a text in the iOS app in place of the training, and the web wall gets from the server what its pay button of 2.3 needs. Prompt: `step-1.4-prompt.md`. Mode full, calibre full, stock (a cloud container).

## The contour, 2026-12-30

Sent to him with the picture of the closed day as the app draws it, "Training number: 1", "Subscription inactive", "Program access is paused.", and an example: the period ends on 10 January, the charge fails, the 48 hours of grace run out on the 12th, and from then on every date, past, future or a rest day, shows that text. He was also told, with no question put:

- Signing in and the profile work as before. The text says nothing of paying: outside the United States Apple's guidelines still forbid a call to pay elsewhere (<https://developer.apple.com/APP-store/review/guidelines/>, read on 2026-12-30).
- After a payment the training comes back when the athlete turns the day or restarts the app, because the app reads a day only then.
- Only an enrollment that is tied to a subscription can close. By the initiative's documents production has no subscription, so the release closes nobody.
- Web: the wall stands since 1.1a. The server now also says why a program is closed and which subscription pays for it. The screen stays as it is until 2.3.
- Not in the step: the coach's false alarm (SB-136), proposed for 3.2, before the sales open; the iOS athletes without an enrollment (SB-11), who stay open until 4.1.
- The golden contract tests compare us with the old backend, which no longer runs. So today's answers are pinned by our own tests before the change: an open day may not change by a byte. Another test proves that a closed day cannot crash the app. No migration is expected.

The questions, and his answers of the same day:

1. **"The coach removed the athlete from the program or paused him. What does the app show?"** With the example: on 12 January the access closes for want of a payment, on the 20th the coach removes the athlete, and he sees the trainings again, because the enrollment is gone. Recommended: for an enrollment tied to a subscription, "There is no program for today", as the program disappears on the web too; everybody else as now. «вообще не понял о чём речь. поясни немного детальнее пожалуйста». Explained to him anew with one athlete and three dates; he asked «а как предлагаешь закрывать дыру?» and was shown a check on our server, no release of the app and no migration, that reads the last enrollment of the athlete in that program:

   | The enrollment                                      | What the app shows              |
   | --------------------------------------------------- | ------------------------------- |
   | none                                                | the training, as now            |
   | there, without a subscription (the coach added him) | the training, as now            |
   | with a subscription, the access is open             | the training                    |
   | with a subscription, the grace has run out          | "Subscription inactive"         |
   | with a subscription, paused or removed by the coach | "There is no program for today" |

   He was also told that the trainings come back when the coach ends the pause or adds the athlete again, or when the athlete buys the program anew. «да, делаем». This is D-32.

2. **"The mode: full or hybrid?"** «полный».
3. **"Is your check needed at the end?"** The idea: the real app in the browser through Appetize, tunnelled to his local database. He opens a training, closes the subscription with a command, sees the text on yesterday, today and tomorrow, checks the sign-in and the profile, and brings the subscription back. If the build does not start, the same answers are read with commands in the terminal. «буду».
4. **What goes out** was not put as a question; he answered it himself: «пушить и мержить можно всё что идёт без моей проверки, а что с проверкой - создавай ПР и без мержа». So the documents are pushed and merged, and the pull request with the code is opened and waits for his check and his word.

## The plan gate, 2026-12-30

Stages before it: one research agent, one agent for design and plan, both fresh; the planner read the three artifacts whole and the code they lean on. The design has nine tasks in one pull request: a rule in front of the day that the app reads, the text day, two keys on the list of subscriptions, one on a closed session, and the documents. No migration, no flag. Rulings R1 to R15 are in the prompt; these are the planner's on what the research, the design and the authors of the tests found.

**What the app gets.** One read more on every request for a day: the newest enrollment of this athlete on each plan that is linked to him. The table of D-32 is applied to each plan, the day is taken from the plans that are left, and when none has one, a closed plan gives the text and anything else today's 404.

- A plan of his level on which he has no enrollment is served as before, also beside a plan that is closed for him: the first row of the table he approved. So an athlete who stopped paying for one of two programs of one level still sees the days of the other. For 4.1, which gives every athlete his enrollment (SB-176).
- Beside a closed plan, on a date with nothing to serve, a program that the coach gave him without a subscription answers "There is no program for today", as his own; a paused or a removed one does not count, and the text comes.
- The text day has the number 0, which no stored day has, and repeats the date that was asked for.
- A closed athlete whose level is not in the catalog gets the same 500 as on a stored day today. No writer makes such an athlete, and a silent 404 would hide a broken row.
- An athlete with nothing closed is read by the same query for the day as before, key for key.

**What the web gets.**

- `closedReason` says why the access is closed, and is empty while it is open. There are three reasons, the first that fits: he cancelled; the renewal payment did not go through; the period is over and does not renew. The last one covers a one-off period, one given by hand or free, a full refund and a program closed for good. A fourth, neutral value stood in the design and went away: it told equal cases apart by an accident of the row. No reason is stored, so there is no new column.
- `enrolledPlanIds` lists the plans that hang on a subscription, the paused ones too and the removed ones not, so that a plan never stands under two subscriptions. A personal copy stands under its own id.
- The closed session says which plan it belongs to. The screen of 2.3 finds the subscription by that id and needs no other request.

**On the check.** The states of the subscription are set by SQL in the file for his check. The demo seed does not change, because the same script serves production.

**What he has to know.** An open screen of the app changes when the day is turned or the app restarted. After a full refund a screen can say that the period is over and not that the money went back. An admin of the app whose own access is closed sees "Edit" over the text; its saving goes to an address that the platform does not have, so nothing can be written.

## Built and reviewed, 2026-12-30

- **What stands.** Pull request [#535](https://github.com/maksim-pokhiliy/the-discipline-program/pull/535), branch `claude/project-thread-jnuw94`, verified at `c7714eb2`, its nine checks green. No migration, no variable, no flag. The contract and the tests from the prompt came before the code, and no code agent touched them.
- **The first review** found no wrong answer to the app: 800 combinations and 160 random athletes against a model of D-32. It found a cancel that was written and then answered with an error, when the plans for its answer could not be read; now the plans are read in the same transaction, so the cancel is taken back and the error tells the truth. The rule of the enrollment that decides became simpler: the live one, or else the one removed last (the words in D-32).
- **The second review**, by agents that had not seen the first, found no defect in behaviour: 20,196 checks along 104 random lives through the application's own writers, 860 cancels that fail or race at every step, 928 hostile requests against the old code. It found four gaps in the tests, the main one a day of another level or athlete that no test would have noticed. They are closed.
- **The planner's own check at `c7714eb2`:** 6,154 api-server tests, 4,951 in the other projects, types, lint, boundaries, format, the build of the platform. On the built app, over HTTP: every state of the checklist below, the headers as before the change, the list of subscriptions with the reason and the plan.
- **One consequence of the table, for his information.** An athlete who was closed or removed by the coach, and whom the coach then adds without a subscription and removes again, sees the trainings in the app again: the last enrollment has no subscription. This is the second row of his table and today's behaviour; 4.1 ends it together with SB-11.
- **Left over:** SB-176, SB-177, SB-178.

## The handoff

Sent to him on 2026-12-31, soon after midnight in Kyiv, with the checklist of `step-1.4-hand-check.md`. #535 waited for his check and his word. For the check the app on the Appetize stand was built against the tunnel (`https://mono-dev.thedisciplineprogram.com`), which answers only while his local platform and `task stack:tunnel` run.

- [x] As now: trainings
- [x] Paid: trainings, nothing changes
- [x] In the grace: trainings
- [x] The grace is over: "Subscription inactive" on every date, a rest day too
- [x] Closed, the profile and the sign-in work
- [x] The site's list of subscriptions gives the reason and the plan
- [x] Paid again: the trainings are back
- [x] Paused by the coach: "There is no program for today"
- [x] Closed, then removed by the coach: "There is no program for today"
- [x] Two programs, one closed: the other one's days alone

**His check, 2026-12-31.** «чек-лист прошёл, смержил, всё круто». He walked the ten items and merged #535 himself: squash `039c8a25`. Outside `initiatives/` the tree of `main` is the one verified at `c7714eb2`. Nothing is released by it: the projects have no Git link. After his check a build of the app for the stand was started with `https://platform.thedisciplineprogram.com`, the address that `docs/runbooks/appetize-stand.md` gives (run 52863428806 in the fork).
