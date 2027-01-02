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

## The plan gate, 2027-01-01 (claude)

The design and the plan are ratified: one pull request, no migration, no new variable. No question in them is one of architecture; the routing got ADR-0048.

**How it is built.**

- English pages and the pages of every other language are two route trees with two root layouts, and no address is rewritten. A page is defined once, a route file only binds it to a language. So every English address stays what it is, and a language that is off answers a real 404. The price: changing the language is a full page load.
- Menu, footer, lead form, error pages and the head of a page are read inside the server, with the English word behind every word. A catalog that cannot be read never takes an English page down; one that hangs holds it for five seconds at most.
- The public answers say in which language each section, product and program option was served, and the page marks the English parts for a screen reader.
- The step gives 2.2 one hook for the language, the words and the links of a page (`apps/marketing/README.md`).

**Ruled for him, under his veto.**

- **Blog articles get their own title.** On production every article is titled "Article Not Found | The Discipline Program" today, because its date was read the wrong way. Repaired here.
- **New words**, English and Ukrainian: Loading… / Завантаження…; Skip to content / Перейти до вмісту; Created in Ukraine. / Створено в Україні.; Name is required / Вкажи ім’я; Message is required / Напиши повідомлення. The program grid's Free, Learn More, Close and Get started are words of the admin now: Безкоштовно, Детальніше, Закрити, Почати.
- **Only the personal image of the About page is ever deleted from storage**, and only after no language names it any more. Files of the other page images stay when they are replaced, as today.
- **Reviews carry no mark of their language**, because the CMS does not know it. The price period on a card stays English ("month") until 0.4g.
- **The lock file changes by two entries**, the test libraries of the marketing app, which are in the catalog already.
- The drawer of the phone closes when a page is chosen in it. Until now it stayed open over the new page.
- The lead dialog belongs to one program. Until now a second program opened with the text and the "sent" of the first, and a lead could go out under the wrong title or be lost.
- One press is one request in both forms.

## Built and reviewed, 2027-01-01

- **What stands.** Branch `claude/project-thread-xkf2xi`, cut from `main` at `ef69694a`, verified at `9737fe45`. The contract and the tests from the prompt came before the code, and no code agent touched them.
- **The first review** (three readers, two refuters, one breaker; 61 candidates, 23 reported, then seven more) found nothing critical. Closed: a head that asked the public route seven times per view; a contact form that a double press sent twice; a menu word that could lie under the switch; the lead dialog above; a full message with an ellipsis refused by the server; a hanging database that held back the whole page; a global error page that loaded the component library twice.
- **The second review**, by agents that had not seen the first (46 candidates, 14 reported, then the breaker's), found nothing critical. Closed: a contact of markup alone that was stored empty; a phone header that stood several times too tall until the scripts came; a lead that failed behind another program's dialog and said nothing.
- **The planner's own check at `9737fe45`:** 6,308 api-server tests, 5,455 in the other projects, types, lint, boundaries, format, the builds of the site and the admin without a database. The branch lies over #541, #547 and #548 without a conflict, and the tests of the site and of the CMS are green on the result.
- **The walk.** Every item of `step-0.4f2-hand-check.md` in a browser, on a database that holds the migrations of 2.1 as well.

**Not measured.** The production site cannot be reached from the cloud container, so what Vercel answers for a broken address like `/%zz` is not known (SB-212).

**What the release needs.** No migration. After the deploy, and on his word, the script `docs/runbooks/site-chrome-seed.md` writes the words to the production database; it creates Ukrainian switched off. Ukrainian is switched on later, by him or the coach, when its pages are translated.

## The handoff

Pull request [#551](https://github.com/maksim-pokhiliy/the-discipline-program/pull/551) against `main`, pushed at `c4e3fd9f` on 2027-01-01, open and not merged. That head is the verified `9737fe45` and one repaired test: the database of GitHub's run is called `test`, and a check that the script prints no database name found those letters inside "attested". No code of the site changed. The checklist is `step-0.4f2-hand-check.md`; an item is ticked here when he says that it passed. The merge waits for his word. It deploys nothing and applies no migration.

- [x] The switch (item 1)
- [x] The menu stays in the language, the blog is English (item 2)
- [x] An address that does not exist (item 3)
- [x] A lead for a program (item 4)
- [x] The form of a second program is empty (item 5)
- [x] The contact page (item 6)
- [x] The English site as before (item 7)
- [x] A phone (item 8)
- [x] A word of the menu (item 9)
- [x] A section without a translation (item 10)
- [x] The language switched off (item 11)

**His check, 2027-01-02.** «чек-лист прошёл, всё работает идеально, можем релизить» (10:01 UTC); asked whether he had walked both checklists, this one and the one of 2.1, he answered «прошёл оба», and to the list of what the release does, the merge of #551 and the script on the production database among it, «да, всё верно» (10:04 UTC). The merges and the release are run in one place with those of 2.1. The contact that loses its address (SB-221) is repaired before the sales open, in a pull request of its own: «починить до открытия продаж».

**Merged** on that word on 2027-01-02, squash `665ac178`.

**After the release, 2027-01-02.** The repair of SB-221 is #555, merged on his «мержи» (11:30 UTC) as `cdeb9c65`. The release had gone out a few minutes before, so the site alone was deployed once more on his «да, выкладывай» (11:35 UTC): `dpl_BCGd1mueM2U9da4btkmNx6Wvh7ys` from GitHub through the Vercel API. No migration. The way back is the deployment it replaced, `dpl_DW17w72smJfA1WsGwfcL2K8EBTTW`.

**The words are on production, 2027-01-02.** He ran `site-chrome-seed` on the production database himself, the dry run first: 58 words written, the second run found nothing to do (11:37 UTC). Ukrainian stays switched off.
