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
