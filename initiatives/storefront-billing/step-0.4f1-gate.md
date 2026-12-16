# Step 0.4f1 — the gate record

## The go-ahead (owner, 2026-12-09)

Given ahead of the work, for step 0.4f and its three parts only.

- First, for 0.4f as one step: «добро на пуши, создание пулл реквестов и мержи даю наперёд для всего 0.4f шага. пулл реквесты которые не требуют моего гейта - мержи по готовности, требующие моего гейта - открывай и давай мне чек-лист».
- Then, to the contour that split it in three (0.4f1, 0.4f2, 0.4f3): «деление принял, добро на пуши и мержи на все три части».

What it sends out for 0.4f1: the step's initiative docs as they are written, each as a docs pull request against `main` that is squash-merged when its checks pass; the step branch and its one delivery pull request against `main`.

What it does not send out: the merge of 0.4f1's delivery pull request. The owner the same day: «шрифт не должен уйти дальше девелопмент хоста до тех пор, пока мы с дизайнером не выберем окончательно». The pull request stays open, as a draft, until he names the final pairing (it turned out to have no Vercel preview, see below); the merge is his word then.

## The handoff (2026-12-09)

**What the step delivers.** Fira Sans (body) and Fira Sans Extra Condensed (display) in marketing, admin, platform and Storybook, with the Latin and Cyrillic subsets preloaded and the rest served on demand; display line heights of 1.1 (hero, h1 to h3) and 1.2 for the three clipped titles; the family names in one leaf module, so a swap of the pairing is three files and a test fails on a half swap; the error page's retry button inherits the body's family.

**Branch and HEAD.** `feat/storefront-billing-fonts-cyrillic` at `1ababa89b`: 21 commits on `main@5298a8d7f`, 25 files.

**Verified by the planner at that HEAD (Phase 6), inside the resource fence.** vitest `ui` 330 passed, `admin` 616 passed, `platform` 1699 passed and 47 skipped; the ui package's own test script 330 passed (it was red before round two's fix pass); `check-types` 16 of 16; `dep:check` clean; `format:check` clean; the pre-push cone 32 of 32; the builds of marketing, admin, platform and Storybook; no `barlow` in tracked files outside `initiatives/`; `fira` in the three swap files only; no initiative file in the branch's diff; nothing of the step on origin before the publication.

**The proof (the step prompt's acceptance gate), on the planner's own marketing build.** Preloads per route: 16 files, 199,092 bytes (`main`: 16 files, 199,468 bytes). Emitted font files: 56, 712,600 bytes (`main`: 24, 237,092 bytes); the extra files load on demand by `unicode-range`. Є, І, Ї, Й, Д, Щ, Ґ and ґ resolve in the preloaded Cyrillic file of both families; the hryvnia sign resolves in the `latin-ext` file, which is not preloaded.

**The checklist (the owner's, on the local stack, in his own terminal).**

- [ ] Marketing home at 390 px and at 1280 px: headings and body text are in the new pairing, heading lines do not touch.
- [ ] Marketing home in a short window (about 1280 by 640): the hero heading fits and its lines do not collide.
- [ ] Marketing header between 900 and 1000 px wide: the menu stays on one row.
- [ ] Admin below 900 px wide, a page with a long title: the top-bar title ends in an ellipsis and the tops of its letters are whole.
- [ ] Admin, Products, a product priced in UAH: the hryvnia sign is in the same face as the digits.
- [ ] Admin, any text field, type «Їжак ґанок Щедрий Й»: every letter is in one face.
- [ ] Platform, an athlete's session with a long title: the clipped title reads whole, nothing cut at the top.
- [ ] Platform, coach, a plan (the editor and the timetable): titles and labels neither overlap nor clip.
- [ ] Platform, coach profile name field and a schema card title with «Їжак Й» typed in: the tops of Й and Ї are whole (these inputs stay at 1.1).
- [ ] Any page title with «ЙЇ» on his own screen: whether the tops of Й and Ї are cut at 1.2 (SB-120: a sub-pixel strip is lost in Chromium on Linux).
- [ ] A first load with an empty cache (a private window) of a page that shows a price in UAH: the hryvnia sign may flash in a fallback face before the web font arrives; acceptable or not.
- [ ] Storybook (`pnpm --filter storybook dev`, port 4713): Typography, PageHeader with an editable title, TextField.

**The stack.** Local, since the pull request gets no Vercel preview (below). The main tree stands on the step branch at `1ababa89b`; the local Postgres container is up on 5432 with every migration applied; it holds `dev-admin` and `dev-coach` (the passwords are in `docs/runbooks/local-stack.md`), the demo athlete and the owner's three test products, one of which the planner switched to a UAH price for the hryvnia item. The dev servers are his to start: `pnpm dev` from the root serves marketing on 4710, the platform on 4711, the admin on 4712 and Storybook on 4713. No smoke request was made, since no server is started for him. The local admin's Blob token writes to the production store: no image uploads during the look. Before the step, the tree stood on `main`.

**No preview exists (found at the publication).** The three Vercel projects have had no Git link since 2026-11-30: the activity log shows the repository disconnected from the dashboard that day, the last deployment of each project is production at `d05267e63` (2026-11-26), and no preview has been built since August. So a push builds nothing on Vercel, and a merge into `main` deploys nothing either until the link is restored or a deployment is made by hand. The contour had read "the development host" as the Vercel preview of the branch; that host does not exist today, and what the owner means by it is his to say.

**What stays unproven.** Rendering on Windows, macOS and Firefox (every measurement was Chromium on Linux); the hero variant in a browser.

**What goes out now, on the go-ahead above.** The step branch at `1ababa89b` and its delivery pull request against `main`, opened as a draft and not merged (while `main` deploys nowhere by itself, the merge still waits for the final pairing: the next deployment of `main` would carry the font to production); this record, the board and the journal entry as a docs pull request, merged when its checks pass.

**What went out (2026-12-09).** `feat/storefront-billing-fonts-cyrillic` pushed at `1ababa89b`; the delivery pull request is #490 (https://github.com/maksim-pokhiliy/the-discipline-program/pull/490), a draft, every checklist item unticked. The go-ahead is used for this push and this pull request; a later push into #490 is asked for again, and its merge is the owner's word after the final pairing is picked.

**A fix after publication (2026-12-09).** CI on #490 came back green except CodeQL: one high alert, `js/incomplete-multi-character-sanitization`, on the line of `font-swap-surface.test.ts` that stripped HTML comments from Storybook's head with a regular expression (added by round two's fix pass; the local battery runs no CodeQL). The input is a file of the repository, so nothing was exploitable, and it was fixed in code all the same: the guard now parses the head with jsdom's `DOMParser` and reads the `href` of its links and the text of its styles. Two local commits on the published head: `40dc3b1e5` (the test) and `7a70acce9` (the one README bullet that describes it). The fix also closes a false green the old strip had (an HTML comment marker inside a `<style>` hid a live rule). Planner verification at `7a70acce9`: the diff read whole; ui 330 on both runners (jsdom 29.0.2 and 26.1.0); `format:check` and `dep:check` clean; the pre-push cone 32 of 32; the guard red (2 of 35) with the head's `<style>` commented out, the head restored to its hash. The branch stands at `7a70acce9`, two commits ahead of origin; the checklist and the stack above are unchanged by it (a test and a README line). Its push into #490 was asked for again, as the line above says.

**The fix went out (2026-12-09).** Asked «Даёшь добро на пуш двух коммитов исправления в открытый ПР #490?», the owner answered: «сегодня дальше шага со шрифтами не двигаемся, даю добро на пуш всего что нужно». The branch was pushed at `7a70acce9` into #490, still an open draft. CI on that head: all nine checks green, CodeQL among them, no open code scanning alert on the pull request. That go-ahead is used; a later push into #490 (a defect from his look, the final pairing's swap) is asked for again. By the same words nothing past the fonts step runs today: the 0.4f2 executor is not started.

**The final pairing (2026-12-16).** The designer's round-3 handoff, which the owner carried to the planner the same day, records his pick: F, Inter for text and Science Gothic at width 50 for headings (`design-0.4.md`, "Round 3"). So the condition of the rule above («пока мы с дизайнером не выберем окончательно») is met from the design side, and what stands between this branch and its merge is the swap, his look at it and his word. The swap is a second leg of this step on the same branch, with its own prompt (`step-0.4f1-swap-prompt.md`) and the pipeline's two review rounds: it is more than the three files the first leg prepared, because the headings are the width-50 cut of a variable family, loaded from files in the repository, and the clipped titles move to 1.3. The checklist above was written for pairing C and nobody ticked an item of it: it is replaced by the one the swap's handoff brings. Pull request #490 stays an open draft at `7a70acce9`; the push of the swap into it is asked for when the leg is verified, and the merge is the owner's word after his look.

**A go-ahead for the second leg (owner, 2026-12-16, given while the executor planned).** «в рамках текущего шага можешь пушить всё что нужно, мержить можно всё что не требует моего гейта, а то что требует - создавай ПР и стоп». What it sends out: the second leg's commits into pull request #490 once the planner has verified them (the push this record said would be asked for again), with the local merge of `main` that lies under them (`c70811d09`, initiative docs only), and the pull request's description brought in line with what it then holds; the step's docs as they are written, each docs pull request merged when its checks pass. What it does not send out: the merge of #490. That one needs his gate: after the push the planner stops and hands him the checklist, and the merge is his word after his look.
