# Step 0.4f3 — gate record

**The step.** The coach opens the site in a language that is switched off, from its row on the admin's Languages page; a visitor still gets the 404 (SB-53). The secret the admin and the site share leaves the address it travels in and gets a limit (SB-69). Prompt: `step-0.4f3-prompt.md`; the design is `design-small-questions-answer.md`, section 2.

**His answers.**

- 2027-01-02, 13:17 UTC, to the card «Когда делать предпросмотр языка?»: he tapped «Сейчас», whose text was «Делаю, пока 2.2 ждёт дизайнера. Принесу PR и чек-лист, украинский сможешь посмотреть на сайте до включения.» So there is a hand check at the end, the branch is pushed and the pull request opened, and the merge waits for his word.
- The mode was put to him on a card right after, with "full" recommended. He had not answered when the coordinator of the project asked the planner to go by that recommendation and withdraw the card. **So full is the planner's choice and not a word of his**; it can be changed until the code starts.
- Stock, a cloud container.

## The contour, 2027-01-02 (sent to him in chat)

- **Delivers.** The link Preview on the row of a language that is off; the site in that language in a new tab, with the yellow strip and its exit; the 404 for everybody else; the secret out of the address.
- **One pull request** against `main`, without a migration and without a new variable. `REVALIDATE_SECRET` is set on neither project in production; the preview works there once he sets one value for both, with the release.
- **Out.** Switching Ukrainian on, its texts, what is cached (SB-57 and SB-106 have no visible effect while every page renders per request), the offer page and the sitemap per language (0.4g).
- **His check, the idea.** Open the preview from the admin, walk the pages on a phone and on a computer, leave it with the button, and see in a private window that Ukrainian still answers 404.

## The research, 2027-01-02 (claude)

One research agent; it corrected the prompt in the points that stand at the head of `step-0.4f3-prompt.md`. Measured in a browser: a `Lax` cookie set on the redirect from the admin reaches the page at once, a `Strict` one does not. Nothing in it is the owner's.

## The plan gate, 2027-01-02 (claude)

The design and the plan came from one agent after the research. Ratified: one pull request, 14 tasks, no migration, no dependency, no new variable. Nothing in them is one of architecture; who may read a language that is off gets ADR-0049.

**How it is built.**

- **Two signed values instead of Next's draft mode.** Both are made from `REVALIDATE_SECRET` by a key of their own purpose. A ticket in the address lives 60 seconds and opens the preview; a pass in the site's cookie carries it for 8 hours. Each names one language and its end, and neither can stand in for the other or for the secret. Draft mode knows neither a language nor an end, and the site has no prerendered page for it to bypass.
- **Two sets of readers from one factory.** The public readers keep refusing a language that is off and cannot be asked to do otherwise; the preview readers stand behind one function that looks at the pass. A visitor's request costs no database read more than before.
- **The strip** stands in a frame that does not exist without a preview. The header finds its place under the strip by the browser's own layout, before the scripts as well.
- **The secret** is sent as a bearer and compared over digests by one helper, which takes the place of three checks; the revalidation route gets a limit of its own.

**Ruled by the planner.**

- The open menu and the dialogs move down by the height of the strip. It is not in the drawing: without it the strip covers the button that closes the menu.
- The tag and the button look as drawn, inside the strip only. Below 600 px the tag stands 4 px above the message.
- The site refuses a dead link with one sentence of plain text. A page of its own would be one more public address for a text seen when a minute has passed.
- A ticket may be used more than once in its minute: one use needs a store.
- A refused entry is logged only when the address carried something.
- Nothing tells search engines about a preview: they cannot reach one.

**New texts,** under his veto:

- "The preview is not set up yet: the admin and the site need the same shared secret (docs/DEPLOY.md)."
- "This language no longer exists, so there is nothing to preview."
- "The preview did not open. Try again in a minute."
- "This preview link does not work. It is good for one minute: go back to Languages in the admin and press Preview again. If that does not help, the admin and the site do not share the same secret (docs/DEPLOY.md)."

**To the ledger at the close:** the platform's two private page-load checks; `.env.example` and the root README, which do not name the variable; the admin's sign-in, which returns an admin to an address that does not exist.

**Beside it runs 2.2a** (the purchase on the site), which changes the English root layout, the proxy and the site's data. Whoever merges second lays his branch over the other and runs the suite again. Ledger numbers: SB-232 to SB-239 are 2.2a's, from SB-240 on 2.3's, SB-250 to SB-259 2.1d's, from SB-260 on this step's.

## Boundary 1, 2027-01-02 (claude)

Before any line of the code: the surface with nothing behind it, then the tests, written from the requirements by an agent that will not write the code. 383 tests in 25 files: 287 red, because the behaviour is not there yet, and 96 green, because they pin what has to stay. 101 of the red ones stop at the first call that signs a value, so their later lines have not run yet.

Seven points, all ruled by the planner. Five were no hole. Two closed a gap of the plan: a value signed with an empty secret is never read, and English always counts as public, whatever the table of languages holds.
