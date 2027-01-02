# Step 2.1d — gate record

**The step.** A buyer who has not set a password is reminded three days before the paid period ends (D-35). Prompt: `step-2.1d-prompt.md`.

**His word for the step**, 2027-01-02, 10:01 UTC, to the question whether to add such a letter: «добавить». It was given to this work after the release.

**The questions of the contour** were put to him on 2027-01-02 on one card, «Как делать письмо-напоминание тем, кто без пароля?»: hybrid with his check (recommended), full with his check, hybrid without a check and merged by the planner, the migration going to production with it. Branches are pushed and the pull request is opened without a question, documents are merged, by his standing word of 2026-12-27. The run is stock: a cloud container. **His answer**, 11:34 UTC the same day: «Гибрид, с проверкой».

So the planner writes the code after an agent's research and plan and after another agent's tests, one independent review follows, and the merge waits for his check and his word.

## The contour, 2027-01-02

- **Delivers.** One letter per paid period, in the language of the purchase: the date, "without a password the subscription does not go on", the button that sets one. Nobody with a password gets it. Charges do not change.
- **One pull request**, on `main`, with one additive migration.
- **Out.** The reminder of a purchase without a renewal, which exists; the site; the admin.
- **His check, the idea.** Buy without an account, move the period to "three days left", read the letter, set the password by its button, see that no second letter comes.

## The plan gate, 2027-01-02

- **A kind of letter of its own**, owed by the hourly run beside the two notices about the end, and judged once more when it is sent: by the end in its key, the password, the renewal and the link. It leaves only with its own living link; once that link is replaced or used, it is dropped, because whatever replaced it brought a working link of its own.
- **One reminder to a person at a time.** Among ends that fall together the earliest is told. The password mends all his subscriptions at once, and a second letter would kill the button of the first.
- **"Without a password"** is the same test that stops the renewal, read while the links are held.
- **The letter names neither the sum nor the day of the next charge**: both depend on the password.
- **Only the read of the new list is guarded.** If it fails, the run reports it and goes on to the charges. The two older reads end the run as before.

**Ruled by the planner, under his veto.**

- A second subscription that ends close to the first may be told late or not at all: there is one letter with one working button, and the password saves both.
- After a coach's invitation or an admin's change of the address the newer letter holds the button and does not name the day; the reminder is not repeated for that end.
- The link lives 72 hours like the others. In the one week of the autumn clock change it can die an hour before the end; its page sends a new letter.
- A program closed in the seconds between the owing and the sending can still be named in the letter; the next run stops the subscription and tells him so.

## Built and reviewed, 2027-01-02

- **What stands.** Branch `claude/project-thread-d2do0v`, verified at `a9df9df5`, which is the step's own last commit `47ea766e` and a merge of `main` that brought process documents alone. One additive migration, `20270102120034_storefront_billing_password_reminder`. No new variable.
- **The review** (three readers, one agent that tried to refute them, one that attacked the code) found no defect in who is told, when and how often. Repaired: two sentences of the documents, and two statements that no test held (a mutant of each stayed green), for which the tester wrote a test each. To the ledger: SB-251, SB-252, and SB-250, found on the way.
- **The planner's own check at `a9df9df5`:** 7,340 api-server tests, 6,619 in the other projects, types, lint, boundaries, format, the builds of the platform and the admin. The tester's files carry the tester's commits alone. The checklist and step 12 of the runbook were walked in a browser on a local stand, each letter and number as written.

**Texts.** New are the subject and the sentence about the paid period, `passwordReminder` and `paidUntil` in `packages/email/src/words/uk.ts` and `en.ts`; the rest stands in the older letters already:

| Where            | Ukrainian                                                                                           | English                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Subject          | Встанови пароль до {date}: {program}                                                                | Set your password by {date}: {program}                                                                              |
| First paragraph  | Програму «{program}» оплачено до {moment}. Якщо до {date} пароля не буде, підписка не продовжиться. | {program} is paid until {moment}. If your account still has no password on {date}, the subscription will not renew. |
| Second paragraph | В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.                    | Your account has no password yet. Set it with the button below, and you can sign in.                                |
| Button           | Встановити пароль                                                                                   | Set your password                                                                                                   |

## The handoff

Pull request [#564](https://github.com/maksim-pokhiliy/the-discipline-program/pull/564) against `main`, pushed at `a9df9df5` on 2027-01-02, open and not merged. The checklist is `step-2.1d-hand-check.md`; an item is ticked here when he says that it passed. The merge waits for his word. It applies the migration to production and deploys nothing. For the check he starts the platform, the local Monobank and the mailbox in his own terminals; `task stack:migrate` brings the migration to his local database.

- [ ] Bought, and no password set: the reminder comes (item 1)
- [ ] The letter comes once, the older link is dead (item 2)
- [ ] The password by the button, the renewal, no reminder afterwards (item 3)
- [ ] In English, the reminder did not help: nothing is charged (item 4)
