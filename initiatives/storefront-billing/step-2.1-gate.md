# Step 2.1 — gate record

**The step.** A stranger buys a program without an account, and the buyer reads Ukrainian where he bought in Ukrainian. The layout is D-33. The screens on the site are step 2.2 and wait for the designer (`design-2.2-purchase.md`).

## The contour, 2026-12-31

Sent to him in Russian; he answered the same night.

**His answers (2026-12-31).** «1. согласен 2. да 3. автопродление», then «погнали делать» and «дальше без меня, я спать, вернусь на чек-лист». So:

- the split into 2.1a, 2.1b and 2.1c in this order, a pull request each;
- the full mode, and his hand check at the end of 2.1a;
- auto-renewal is chosen when the dialog opens;
- 2.1a runs overnight without him. What is his to rule the planner rules under his veto and names in the morning; a departure from the architecture waits for him; the pull request with the code is not merged before his check and his word.

He added about languages: «мы со временем будем делать i18n так же как для маркетинг сайта, т.е. набор языков в админке и переводы каждого языка. просто учти это». The base of 2.1b therefore keeps the words apart from the screens and takes the list of languages from one place, so that both can move to the admin later.

**Three parts, each with a pull request of its own.** One would carry the purchase, the languages and two unrelated repairs, too much for one review.

| Part | What it delivers                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.1a | The purchase without an account, on the server: the order, monobank, the account and one letter after the payment; the way through the sign-in straight to monobank's page; the answers for the page after the payment; a wrong address and a new letter; unpaid orders deleted after 30 days. One migration |
| 2.1b | The base for languages on the platform; the sign-in, set-password and forgotten-password pages in Ukrainian; every email to a buyer in the language of his purchase                                                                                                                                          |
| 2.1c | A message from `/contact` is emailed to the head coach (SB-181); the admin changes a user's email (SB-182)                                                                                                                                                                                                   |

**Who pays, and what happens.** Told to him as a table of cases:

| Case                                                                                                | What happens                                                                                                                                              |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new email                                                                                         | He pays, the account appears, one letter says that the money arrived and brings the link for the password                                                 |
| The email has an account                                                                            | The sign-in, then monobank's page at once                                                                                                                 |
| The account has no password yet (invited by the coach, or bought earlier and never opened a letter) | He cannot sign in, so he pays like a new buyer; the payment lands on the same account and the letter comes again                                          |
| He did not pay                                                                                      | No account; the order is deleted after 30 days, no letter is sent                                                                                         |
| He sees a wrong address on the page after the payment                                               | He fixes it there while the password is not set, the old link dies. An address that already has an account is not joined to the purchase: he writes to us |
| He opens the letter after 72 hours                                                                  | The link is dead; the page offers a new letter. Today it sends him to a coach                                                                             |
| A free program                                                                                      | The lead form, as now, until 3.1 (SB-180)                                                                                                                 |

**Corrected to him.** The site and the platform cannot share one store of words: the site reads its words from the admin (ADR-0045, ADR-0046), the platform will hold them in code. They share the list of languages and the way dates and amounts are written. And monobank returns a buyer to one address after a success and after a failure alike, so everybody comes to the page on the site; it sends an account holder on by itself once the payment is confirmed.

**The questions.**

1. The split and its order: 2.1a, 2.1b, 2.1c.
2. The full mode and his hand check, as in the payment steps before. The idea of the check, for 2.1a: in monobank's test mode a new address pays, gets the letter, sets the password and sees the program; a wrong address is fixed; an address with an account goes through the sign-in; an abandoned payment leaves no account. There is no dialog yet, so the purchase starts with a command in the terminal. For 2.1b: the pages and the letters in both languages.
3. For the designer: which way to pay is chosen when the dialog opens. Recommended: auto-renewal, with the amount and the date of the next charge in sight.

What goes out is not asked: work branches and pull requests are pushed, documents are merged, the code waits for his word.

**For the plan gate of 2.1a, not for him** (carried into `step-2.1a-prompt.md`).

- `Purchase.userId` is mandatory and `userId` is the key of the purchase lock, of the saved card's wallet and of the card cipher (D-20). Either the order is a record of its own that becomes a `Purchase` at the payment, or the column turns nullable. The first keeps the billing core as it is.
- `UserInviteToken.createdByAdminId` is mandatory, and nobody invites a buyer.
- `redirectUrl` is `/athlete/profile` for every purchase today (`purchase-invoice.ts`).
- The sign-in page honours a `callbackUrl` under the role's home only, the proxy drops its query, and a signed-in user who opens `/login` is sent home. The way to monobank needs a path of its own.
- The public start of a purchase needs limits by address and by email, and it tells a stranger that an email has an account. D-33 accepts that; what the account has bought is never told without a sign-in.
- Two people can pay for one address, and the coach can invite that address between the order and the payment. Whoever paid gets the period (D-28).
- A soft-deleted account keeps its email in the unique index. (Wrong: the deletion renames it, `step-2.1a-gate.md`.)
- The answer of a start can take longer than the web client waits (SB-143).
