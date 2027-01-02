# Step 2.1a — gate record

**The step.** A stranger buys a program with a name and an email; the account appears after the money arrived. The server only: the dialog and the page of the site are 2.2. Prompt: `step-2.1a-prompt.md`. Mode full, calibre full, stock (a cloud container), overnight.

**His answers** are at the head of `step-2.1-gate.md`: full mode, his hand check at the end, auto-renewal chosen by default, «погнали делать», «дальше без меня, я спать, вернусь на чек-лист». The pull request with the code is opened and not merged.

## The plan gate, 2026-12-31

Stages before it: one research agent, one agent for design and plan, both fresh; the planner read the three artifacts whole and the code they lean on. The plan has 18 tasks and about 76 files without the tests, in one pull request with one migration.

**How it works.**

- **The order.** A new table, `app_purchase_orders`: the terms at the start, the name, the email, the language, monobank's invoice. At the confirmed payment it becomes a `Purchase` under the same id, inside the transaction that writes the money, together with the account, the period and the letter. So a crash leaves nothing half made, and everything after the payment works as it did.
- **Whose address.** Nobody's, or an athlete's who has no password yet: monobank's page. An account with a password: the sign-in. An athlete without a password to whom this program cannot be sold now, because it renews by itself or is being paid: no page, his letter goes out again. A coach's or an admin's account without a password: "write to us".
- **The account holder** opens one address on the platform, `/athlete/checkout/<order>`, which draws nothing: the ordinary sign-in, then monobank's page. A refusal leads to the site's dialog with a code. Tried in a browser on a copy of the platform.
- **The page after the payment** gets its answers by a secret that stands in the address monobank returns to. The answer comes from the database at once, and the platform asks the bank after it, at most once in ten seconds, so a buyer waits neither for monobank's message nor for the hourly run.
- **The letter** is today's "Payment received" with a link to set the password, valid for 72 hours. Its link is the same at every try of sending. Three letters in 24 hours for one account, a coach's and an admin's invitations counted in.
- **A wrong address** can be repaired only by the order that created the account, while it has no password, no other purchase and no invitation of a person. Otherwise whoever pays for a stranger's address could move that stranger's account to his own mailbox.
- **30 days.** The nightly cleanup, which the admin app runs, deletes the orders nobody paid.

**Ruled by the planner.**

- A soft-deleted account frees its email, because the deletion renames it. The contour said the opposite. So a deleted person who buys again is a new buyer.
- When the bank's answer to the creation of a page is lost, nobody searches for that page: its address never left the server, so nobody can pay it.
- A full refund that is heard of before the payment creates no account. The order keeps the fact and is never deleted.
- A payment that lands on an account that became a coach's meanwhile gives what it gives to a coach who buys today, and is reported once.
- When a payment without a sign-in adds to a period that was there before, the page does not say until when the access lasts: that would tell whoever typed the address that the account had bought before. The letter says it.
- An address without a password whose program renews by itself gets "we sent you the letter" and not a page. A stranger could learn from it that the program is on; the other way is to charge a person twice.
- `coach-invite/resend.ts` joins the step: it read the address before the lock, so a link could go to a wrong address in the moment of its repair.
- The design limited one address to ten orders an hour. Taken out: a stranger could stop a buyer by typing his email.

**For him, in the morning.**

- Auto-renewal goes on charging an account whose owner never set a password (SB-183).
- A paid order keeps the name and the email with no end date (SB-184).
- After the first purchase without an account the platform's code cannot be rolled back freely: the old code cannot read a link that nobody issued.
- The first letter goes to an address nobody has proved, so a typo shows a stranger the program and the amount until the buyer repairs it. This follows from D-33.

**What 2.2 owes** (the contract is in the README of billing): the site has to allow the platform in its content policy, call the start without automatic repeats, cut the secret out of the address bar and out of the analytics, and keep the session replay off on that page.

## Built and reviewed, 2026-12-31

- **What stands.** Branch `claude/project-thread-d2do0v`, verified at `9dabf5d2`. One migration, `20261231040827_storefront_billing_orders`: one table, one enum, nullable columns, and the issuer of an invitation link may be empty. No new variable. The contract and the tests from the prompt came before the code, and no code agent touched them.
- **The first review** found no money lost, doubled or given twice. It found holes in privacy and in the repair of an address: the page after the payment read the subscription as it stands and not its own payment, so an old address of it told a stranger what the account did later; a name could carry invisible characters; a link of a repaired address could come alive again. All closed.
- **The second review**, by agents that had not seen the first, found no defect in money, access or accounts. Its main finding: a signed-in buyer whose card was declined did not see "not paid" for an hour. Closed. The migration was rehearsed on 2,000 users and 20,000 messages, and yesterday's code runs on the migrated database.
- **The planner's own check at `9dabf5d2`:** 6,681 api-server tests, 4,588 in the other projects, types, lint, boundaries, format, the builds of the admin, the site and the platform. Then the first part of the checklist below in a browser, item by item, with the local bank and mailbox.
- **Not proved here:** monobank's own page. No request went to it. Whether its test mode takes `localhost` as the address to return to shows in item 10; production uses the site's address.

**Ruled in the reviews, under his veto.**

- The page after the payment tells what its own payment gave, and nothing that happened to the account later.
- A name with control characters or without a letter or a digit is refused at the start.
- A repair of the address kills every earlier link of the account. The page of a killed link does not offer a new letter.
- Pressing "buy" again sends at most two letters in 24 hours, so a stranger cannot use up the letters of the owner; "send again" and the repair keep the third.
- A signed-in buyer whose card was declined sees "not paid" at once, as a stranger does. A message of monobank about it changes nothing by itself: only an answer to our own question is believed.
- The nightly cleanup spares the dead link of a buyer who has not set a password, so that "Send a new letter" still works for him after 30 days.

**New texts, in English until 2.1b.** The first letter of a new buyer: "Your account has no password yet. Set it with the button below, and you can sign in.", the button "Set your password". The page of a dead link: "This link no longer works. It may have expired, or a newer letter has replaced it. We can send you a new letter with a link to set your password.", the button "Send a new letter"; after it "Check your inbox. A new letter is on its way. Open the link in it to set your password. If the letter does not come, look in your spam folder." Its errors: "This link cannot bring a new letter.", "Three letters were sent in the last 24 hours. Use the newest one, or try again later.", "Could not send the letter. Please try again."

**What he has to know beside the four points above.**

- A buyer types any name, and it stands in our reset and invitation letters ("Hi <name>,"). So whoever pays for a stranger's address can put his own words into one of our letters to that address. It costs him a payment each time. It is mended in 2.1b, where the greeting is rewritten, before the release (SB-185).
- After the first renewal the buyer cannot repair a mistyped address by himself: the page says "write to us". That is 2.1c.
- An email address with a domain in letters other than Latin is refused.
- The buyer's page after the payment knows only the newest page of an order: an address from an earlier page answers "not found". 2.2 has to say that in words.
- The release takes the platform and the admin together, after the migration; the site's address in the platform's variables has to be the `www` one. All of it is in `docs/DEPLOY.md`.

## The handoff

Pull request [#541](https://github.com/maksim-pokhiliy/the-discipline-program/pull/541), pushed at `9dabf5d2` on 2026-12-31. The code scanning of GitHub then named the helpers of one test, which took the tags out of our own letter by a replace; a tester rewrote them, nothing the tests expect changed, and the head is `e5d7061a`. Outside that one test file it is the tree verified at `9dabf5d2`. The checklist went to him the same day.

His check is the first part of `step-2.1-hand-check.md`, which covers the three parts of 2.1 and took the place of `step-2.1a-hand-check.md` on 2026-12-31; the merge waits for his word after it. The merge applies the migration to production by itself, through the `db-migrate` workflow; the code that is live keeps working on it. The code reaches production only with a release.

- [x] A new buyer pays: no account before the payment, one after it
- [x] The letter, the password, the program on his screen
- [x] A declined card: "not paid", then the order closes and leaves no account
- [x] A wrong address is repaired, the old link is dead
- [x] An address that belongs to somebody is not given away
- [x] Bought and set no password: a letter instead of a second payment, the dead link brings a new one
- [x] An address with an account goes through the sign-in to the payment
- [x] The bank said nothing: the page finds the payment by itself
- [x] A refund: "not paid", the access is over
- [x] Monobank's own page in its test mode

**His check, 2027-01-02.** «чек-лист прошёл, всё работает идеально, можем релизить» (10:01 UTC); asked about both checklists, he answered «прошёл оба», and to the scope of the release «да, всё верно» (10:04 UTC).

**Merged** on that word on 2027-01-02, squash `d656efc2`. Its migration `20261231040827_storefront_billing_orders` is on production.
