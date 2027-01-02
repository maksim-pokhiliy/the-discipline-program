# Step 2.1c — gate record

**The step.** A buyer who mistyped his address gets help: a message from the site's contact form reaches the head coach by email (SB-181), and an admin changes a user's email (SB-182). Prompt: `step-2.1c-prompt.md`.

**His answers.** The step runs on his word of 2026-12-31 about two steps, quoted in `step-2.1b-gate.md`: from start to end without his reading the contour, the same mode (full), the same size, the same merge rules. His hand check is at the end, together with the ones of 2.1a and 2.1b; the pull request with the code waits for it and for his word. What is his to rule the planner rules under his veto and names in the handoff.

## The contour, 2026-12-31 (not read by him, by his word)

- **Delivers.** A letter to the head coach for every message from `/contact`; the email field of the user's form in the admin comes alive for an admin; the change ends the person's sessions and old links and sends one letter to the new address.
- **One pull request**, on top of 2.1b, no migration expected. It is merged after 2.1b.
- **Out.** Answering a visitor from the admin; merging two accounts; changing one's own address on the platform.
- **His check, the idea.** Send a message through the form and find the letter in the local mailbox; in the admin change the address of a buyer without a password and of an athlete with one, read the letter that came, sign in with the new address, see that the old link and the old session are dead, and try an address that is taken.

**Ruled for him in the contour, under his veto.**

- Only an admin changes an email. The head coach sees the field and cannot edit it, as with the name and the role.
- The person at the new address gets one letter: without a password, a new link to set it; with a password, a short word that he signs in with this address from now on.
- The old address gets nothing, because it can be a stranger's.
- The letter about a message from the site is in English, like the letter about a lead.

## The plan gate, 2026-12-31

- **The change of an address** is one function of IAM inside the transaction of the admin's save: the new address, the end of the sessions, of the invitation links and of the reset links, and the new link where there is no password. What it shares with the buyer's own repair (2.1a) is shared by name.
- **The change gives way, a payment never does.** Every wait of the change is bounded so that all of them together end before the database would break a deadlock by itself. An admin whose save ran out of time gets "try again", and nothing is written.
- **The letters are sent within the request and waited for below five seconds.** The admin reads whether the letter went; an unknown answer is said to be unknown.
- **The page after the payment** names the account's address only while it is the one of the order.

**Ruled by the planner, under his veto.**

- The links that an admin's change withdrew do not count towards the three letters a day. Those of the buyer's own repair go on counting.
- An admin who changes his own address is signed out and signs in with the new one.
- The letter to an administrator names the address and has no button.
- "Resend invite" tells whether the letter went and to which address. The coach's own repeat on the platform stays as it was.
- The password stays after a change. Whoever set it from the wrong mailbox still knows it and can guess an address that differs by a letter; dropping it would end the renewals of a paying athlete who does not read our letter (D-34). The letter says how to set a new one. **The choice is his.**
- A mistyped address of an ADMIN goes to a stranger who can then become an administrator by "Forgot password". The form asks for the address once; a second typing is proposed for ADMIN (SB-203). **The choice is his.**

## Built and reviewed, 2026-12-31

- **What stands.** Branch `claude/billing-address-help` on top of 2.1b, verified at `639a3f2a`. No migration, no new variable.
- **The first review** (three readers, one breaker; 39 candidates, 11 rows) found one defect of weight, each reader by himself: a payment that was being recorded could be rolled back while an admin changed the address, if somebody else held the person's row at the same moment; the bank's repeat recorded it later. The bound now covers the whole statement. Measured after it in some 300 rounds with other holders of that row: the payment is recorded every time, and the change ends within 880 ms.
- **The second review**, by fresh agents (41 candidates, 11 rows), found no defect in that bound. Closed: the old address in the field for an admin who left while the change was saved; a session of the iOS app that outlived the change when the sign-in overlapped it; two letters wider than a small phone with a long address.
- **The planner's own check at `639a3f2a`:** 7,098 api-server tests, 6,004 in the other projects, types, lint, boundaries, format, the builds of the admin, the platform and the site.

**Texts.** The letter to the new address: `changedAddress` in `packages/email/src/words/uk.ts` and `en.ts`. The admin, in English: "If you change the email, the person is signed out and gets a letter at the new address.", "Another account already uses this email", "User updated successfully. A letter went to <address>.", "The email is changed, but we could not confirm that the letter to <address> went out." with "Open the user and press “Resend invite”." or "Tell the person yourself to sign in with this address.", "Invite resent to <address> — expires at <date>". The letter to the head coach: "New message from the site".

**What he should know.**

- An order that was opened with the old address and is paid after the change makes an account at the old address again.
- The iOS app refuses an email longer than 100 characters at the sign-in; the admin takes a longer one.
- The bound on the waiting assumes the database's usual second before it breaks a deadlock. He read `SHOW deadlock_timeout` on production on 2027-01-02: `1s`.
- A letter that leaves in the very second of the change can still reach the old mailbox (SB-187).
- For 2.2: the page after the payment offers the repair of an address only once the state is `RECEIVED`. While it is `CHECKING` the repair answers `WRITE_TO_US`.

## The handoff

Pull request [#548](https://github.com/maksim-pokhiliy/the-discipline-program/pull/548) on top of #547, pushed at `639a3f2a` on 2026-12-31. The checklist is the third part of `step-2.1-hand-check.md`. The merge waits for his word and comes after #541 and #547.

- [x] A message from the site reaches the head coach (item 16)
- [x] The address of a buyer without a password (item 17)
- [x] An address that is taken (item 18)
- [x] The address of an athlete with a password (item 19)
- [x] The mail did not take the letter (item 20)
- [x] An invitation reads as before (item 21)

**His check, 2027-01-02.** «чек-лист прошёл, всё работает идеально, можем релизить» (10:01 UTC); asked about both checklists, he answered «прошёл оба», and to the scope of the release «да, всё верно» (10:04 UTC).

**Merged** on that word on 2027-01-02, squash `afe68229`.

**His answers of the same day.** The password of a person whose address an admin changes stays («оставить»). The second typing of an administrator's new address comes later (SB-203). How long a paid order keeps the name and the email is decided with the privacy text (SB-184). The reminder three days before the end is added (D-35).

## The release, 2027-01-02

- **What went out.** `afe68229`, the head of `main` after the four merges: everything since `d25c1b38` of 2026-12-28, so 1.3a, 1.3b, 1.4, 2.1 and 0.4f2. Four migrations stand between the two, all of them on production.
- **How.** From the cloud, by a deployment of that commit from GitHub through the Vercel API, one project at a time: admin `dpl_Bh4nGmu6428GQaEd4tFRTNv3wTrh`, marketing `dpl_DW17w72smJfA1WsGwfcL2K8EBTTW`, platform `dpl_3SJUm9f2ZdvHC7HVMMN5vZPFk6FP`. The way is in `docs/DEPLOY.md`.
- **The way back.** The three they replaced, all of `d25c1b38`: `dpl_AUi8yTsotfX7Ub43apwuejRGW5at`, `dpl_XaQiaRnmryqNjTGoUL5XUDgbFRe1`, `dpl_GUs9GZ6GVAS97FoUMJXpx7VRmEgj`. It is free while `app_purchase_orders` is empty and no purchase is a `RENEWAL` (`docs/DEPLOY.md`).
- **Checked on production.** The three hosts name `afe68229` and answer ready. The site is English alone: `/uk` answers 404 and the sitemap names no second language; the blog article has its own title again. The sign-in of the platform is in Ukrainian with the switch to English. The apex answers the iOS app's list of levels. No runtime error in the three projects in the two hours around the release. The platform logged a closed database connection for two requests at 11:19 UTC, eight minutes before the switch, so on the old deployment; nothing of the kind on the new one.
- **Not checked.** The admin behind its sign-in (SB-28) and a signed-in athlete: no account was used. The production database is out of reach of the cloud, so what runs on it is the owner's.
- **Left switched off.** Payments: no Monobank variable and no encryption key. Ukrainian on the site. The hourly run and the nightly cleanup: no `CRON_SECRET` (SB-230).
