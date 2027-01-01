# Step 0.4f2 — gate record

**The step.** The marketing site reads its language from the address: English stays where it is, Ukrainian lives under `/uk`, with a switch in the header, the menu, the footer, the forms and the error pages in the page's language. Prompt: `step-0.4f2-prompt.md`, written in December with the designer's handoff; its first section says what changed since.

**His answers.** 2027-01-01, 13:20 UTC: «стартуй пожалуйста следующий шаг, думаю это будет последний шаг перед тем, как я завтра вернусь за комп и пройду чеклисты по всему, что еще не проверял». The day before he had asked for two steps «от начала до конца, контур читать не буду, режим/размер/правила мержа те же». That word named 2.1b and 2.1c; the planner reads today's as the same way for this step and tells him so. So:

- the mode is full and the calibre is full, as he had already chosen for this step on 2026-12-09; stock, a cloud container;
- his hand check is at the end, together with the one of 2.1;
- branches are pushed, the pull request is opened, documents are merged; the pull request with the code waits for his check and his word;
- he does not read the contour, so what is his to rule the planner rules under his veto and names in the handoff. A departure from the architecture waits for him.

The order 2.1, 0.4f2, 2.2, 2.3 is his (D-33).

## The contour, 2027-01-01 (not read by him)

- **Delivers.** Every enabled language under `/{code}`, English on today's addresses, a 404 for a language that is off; the switch (A1); the menu, the footer, the lead form, the 404 and the error page from the CMS in the page's language, each with its English behind it; titles and descriptions of the pages from the CMS; links that stay in the visitor's language; `lang="en"` on what falls back to English; the four labels of the program grid; the message counter and the required-field lines of round 3; an image that is not deleted while a language still shows it; the first tests of the marketing app; a script that writes the designer's Ukrainian for the chrome.
- **One pull request** against `main`, without a migration and without a new variable. It does not depend on #541, #547 and #548, and the merges may come in any order.
- **Out.** The offer page, prices per language, `hreflang` and the sitemap per language (0.4g); the preview of a language that is off and what a save in the admin revalidates (0.4f3); the blog, which stays English.
- **His check, the idea.** Run the script on his local stack, switch Ukrainian on in the admin, walk the site on a wide and on a narrow window in both languages, send the two forms, open an address that does not exist, translate one section and see the other one marked as English, switch Ukrainian off and see `/uk` gone.

**Ruled for him in the contour, under his veto.**

- SB-126 rides along: the picture a shared link shows, which answers 404 today.
- Ukrainian is not switched on anywhere by this step: the script creates the language switched off, and on production it runs with the release, on his word.
