# `@repo/contracts`

Zod schemas + inferred types — the single source of truth for API request/response shapes ([ADR 0005](../../docs/adr/0005-contracts-first-with-zod.md)). Imported by route handlers, services, the API client, and React Query factories. The contracts are the law: shape disagreements between client and server resolve to "fix the contract first".

## Public API

Subpath exports per **bounded context → entity**. Consumers import the entity-shaped subpath, never the package root for entity work.

```ts
import {} from /* common */ "@repo/contracts/common";
import {} from /* CMS entities */ "@repo/contracts/cms/blog";
import {} from /* LMS entities */ "@repo/contracts/lms/training-plan";
import {} from /* coaching entities */ "@repo/contracts/coaching/coach-profile";
```

Subpath taxonomy:

- `common` — shared primitives (the API error response shape, id params, image URLs, money, time zones) and the value objects CMS and Billing share: `Currency` and the period (`PeriodUnit`, `periodSchema`, `formatPeriod`).
- `cms/<entity>` — CMS context: `blog`, `contact`, `dashboard`, `locale`, `pages`, `product`, `review`.
- `billing/<entity>` — billing context: `subscription`, `purchase`, `transaction`, `product-plan`.
- `lms/<entity>` — LMS context: `block`, `plan-enrollment`, `session`, `training-plan`, `week`, `one-rm-record`, `performed-session`, `benchmark-result`, `plan-timetable` (athlete-facing read projection). Shared primitives (e.g. `dayOfWeekSchema`, `intensitySchema`, `timeCapSchema`, `resultSchema`) live under `lms/_shared`.
- `coaching/<entity>` — coaching context: profiles, athletes lists, invites, notes, dashboards.
- `iam/<entity>` — identity + role contracts.
- `storage/<entity>` — storage context: `upload`.

## Conventions

- Each entity exports `<EntityName>Schema` (the Zod schema) and `<EntityName>` (the inferred type). List endpoints use `<EntityName>ListItemSchema` + `<EntityName>ListItem`; detail endpoints use the full schema. This trim is intentional ([ADR 0020](../../docs/adr/0020-api-design-decisions.md)).
- Discriminated payloads use Zod discriminated unions, not optional fields.
- ID brands live in `common` and are re-exported into entity files when they cross context boundaries.

## Related ADRs

- [ADR 0005 — contracts-first with Zod](../../docs/adr/0005-contracts-first-with-zod.md)
- [ADR 0020 — API design decisions](../../docs/adr/0020-api-design-decisions.md)
