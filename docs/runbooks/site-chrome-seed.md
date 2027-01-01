# Runbook — Ukrainian site chrome seed

Writes the designer's Ukrainian menu, footer, lead form and error pages into the CMS, and the
English words that the marketing site gained with its second language. A word that already holds a
value is never changed.

Script: `packages/api-server/scripts/site-chrome-seed.ts`. Dry run by default; writing takes two
more flags. It never enables a language, never deletes a row and never touches an image.

## Why this exists

The marketing site reads its chrome from the `site` sections of the CMS, in the language of the
page. Three things are missing from a database that predates that:

- Ukrainian itself. The script creates `uk` (Українська) **disabled** when it is absent. An existing
  `uk` keeps its name, its place in the order and its state.
- The English of the new words: the loading label, the skip link and the origin statement of the
  `site` sections, the two missing-field messages of the contact form, and the four grid labels of
  the storefront grid and of the home preview. Until they are stored, the site falls back to the
  same words in its code, and a translation has nothing to be compared with.
- The Ukrainian of all of it, which the coach can edit afterwards like any other translation.

## The safety model in one paragraph

The script attests its target before it opens a connection: `--expect-host=<host>` and
`--expect-database=<name>` are required in a dry run too, and are checked against `DATABASE_URL`.
`<host>` is the host of that address, and `host:port` when the address names a port. A
write also takes `--write --expect-plan=<digest>`, the digest printed by the dry run you read. The
apply reads the database again, makes the plan again and refuses when its digest differs. Right
before each write it reads that one section once more, and a section that somebody saved in between
is left alone and reported. Writes go through the server's own section write, the one the admin
uses, so its rules decide what goes live. **Each section is its own transaction**: there is no
single roll-back. A failed write stops the run, the report says what was written and what was not,
and running it again finishes the rest.

The script's own lines withhold the host and the password. **A driver error can still name the
host**: during the apply the server's own client prints one when the connection is lost. Read driver
errors on your own terminal and never paste one into a pull request, an issue or any other public
artifact.

What is left open: the server's write replaces a whole section, so a save that lands in the
milliseconds between that last read and the write is lost. Run it when nobody is editing pages.

**What the digest covers:** the language if it is to be created, whether it is enabled, every row
to be written in full, and a hash of each of the fourteen stored rows, also of those the plan leaves
alone. The wording of the report is not in it.

## 1. Rehearse on a local database

The local stack will do (`docs/runbooks/local-stack.md`). Use the port and the name of your own
database in both places.

```
cd packages/api-server
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5460/tdp"
SKIP_ENV_VALIDATION=1 pnpm exec tsx scripts/site-chrome-seed.ts \
  --expect-host=127.0.0.1:5460 --expect-database=tdp
SKIP_ENV_VALIDATION=1 pnpm exec tsx scripts/site-chrome-seed.ts \
  --expect-host=127.0.0.1:5460 --expect-database=tdp \
  --write --expect-plan=<the digest that dry run printed>
```

`SKIP_ENV_VALIDATION=1` is needed because the server's section write loads the package's environment
check, which asks for variables this script does not use. Without it the dry run works and the apply
stops before its first write with `Invalid environment variables`.

Run it from `packages/api-server` with `pnpm exec`, not `pnpm --filter … exec`: the filter wrapper
swallows the guard's refusal message and prints only its own exit-code noise.

On a fresh database the storefront grid, the home preview and the contact form have no English
content, so their words are skipped in both languages: labels alone would put a section with no
title on the site. Save those sections in the admin and run the script again.

## 2. Production

After the deploy that brings the site in two languages, not before it: the older admin does not know
the new words, and its next save of a section drops them.

```
cd packages/api-server
DATABASE_URL="$(env -u DATABASE_URL_PROD node -e "process.loadEnvFile('../../.env.prod'); process.stdout.write(process.env.DATABASE_URL_PROD)")" \
  SKIP_ENV_VALIDATION=1 pnpm exec tsx scripts/site-chrome-seed.ts \
    --expect-host=<host, or host:port when the address names a port> --expect-database=<database>
```

Read the dry run, then run it again with `--write` and the `--expect-plan=<digest>` that report
printed. The host, its port and the database come from your own record of the production database, never
from `.env.prod` and never from the report.

The English half is visible on the public site at once, because English is always enabled. It shows
the same words the site shows without it.

## 3. Reading the report

The head names the database, what happens to the language, the count of words and the digest. Then
comes one block per section and language, `site:footer [uk]`, with its words grouped by what
happens to them. Words are named by their field; a stored value is never printed.

| Line                                                          | What it means                                                                                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `to write` / `written`, `the row ends live` or `as a draft`   | the word was blank. A draft is a translation with words still missing: the public page keeps its English section                 |
| `kept, the word already holds a value`                        | somebody wrote it; the seed has no opinion on it                                                                                 |
| `skipped, the English section has no content yet`             | save the English section in the admin first                                                                                      |
| `skipped, the stored section cannot be read`                  | the row does not match its schema; open the section in the admin and save it                                                     |
| `skipped, the English section is switched off`                | a write would switch it on                                                                                                       |
| `skipped, the English write of this section was skipped`      | the translation waits for its English                                                                                            |
| `skipped, the word has no English counterpart`                | the English field is blank, so there is nothing to translate                                                                     |
| `skipped, a live translation would become a draft`            | the translation is live and lacks another word; writing ours would take the whole section off the page. Complete it in the admin |
| `left alone, the section changed since the plan`              | it was saved while the script ran; run the dry run again                                                                         |
| `NOT WRITTEN, the write failed` / `the run stopped before it` | the run ended there with exit code 1; the cause is in the last lines                                                             |

Two more blocks appear when they have something to say:

- **TRANSLATIONS THAT STOOD AT "ENGLISH IS NEWER"** — the coach had not caught up with a later
  English change in these sections. Writing one of them moves its date, and the admin then shows it
  as translated. Read its other words against the English.
- **VISIBLE AT ONCE** — the language is enabled already, so these sections are on the public site the
  moment they are written.

An English write also moves the date of its English section. A translation that the seed does not
write, in any language, then shows "English is newer" in the admin.

## 4. After applying

- Run the dry run again: it says `NOTHING TO DO`.
- In the admin, open the site page in Ukrainian: navigation, footer, lead form and error pages are
  translated. The storefront grid, the home preview and the contact form are drafts until the
  coach writes their other words.
- Enable Ukrainian in the admin when the owner says so. Then look at `/uk`: the menu, the footer and
  the language switch in the header; `/uk/nope` for the error page; the button of a program for the
  lead form.
- Disabling the language takes all of it off the site again. Nothing has to be undone in the rows.

## What CI does and does not cover

The plan, the guard, the races and the failures run against a real test database, through the
server's own write. **The command line itself is not covered**: that the script starts under `tsx`
and that the environment check is skipped is only ever proven by the rehearsal in §1. Run it before
any production apply.
