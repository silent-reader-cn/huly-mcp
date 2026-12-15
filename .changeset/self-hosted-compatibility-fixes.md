---
"@firfi/huly-mcp": minor
"@firfi/huly-cli": minor
---

Self-hosted compatibility fixes:

- Silence benign model-application drift warnings on every connection. They are aggregated into a single line only when `HULY_MODEL_DRIFT_LOG` is set (`summary`/`1`/`true`) or replayed per transaction with `all`.
- Accept named flags for fields documented as positional arguments, so `huly issues update --project GEEK --identifier 42` works as well as `huly issues update GEEK 42`. The positional form is unchanged and an explicit flag wins over the positional value.
- Infer `contentType` from the filename extension for every upload path (attachments, chat, drive, inventory, recruiting, HR, person, storage) instead of requiring it. Unrecognized extensions fall back to `application/octet-stream` and the existing allow-list still applies.
- Report a redacted cause summary for unexpected failures instead of a bare `An unexpected error occurred`, and redact token/password/secret/authorization/bearer values.
- Fix `list_office_rooms` (`huly office rooms list`) failing on deployments that ship a floor-less room such as `love:ids:Reception`: `RoomSummary.floorId` is now optional.
- Add `scripts/compat-sweep.mjs` (`pnpm compat:sweep`), a read-only sweep that reports which Huly modules answer on a given deployment. See `docs/geek-self-hosted-compatibility.zh.md`.
