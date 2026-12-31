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
