# Architecture and maintenance

The UI and HTTP service are deployed together. A local installation and a hosted installation can run the exact same application image. Keep volumes, browser state, private Compose files and instance defaults in a separate deployment directory. The repository needs no connection to a working database to build or test.

## Module boundaries

- [shared](../shared) contains data schemas, pure calculations, API contracts and change builders. It cannot depend on the browser, React, Node built-ins or server modules.
- [src](../src) renders the journal. [useJournal](../src/use-journal.ts) owns the confirmed snapshot, drafts and writes. [useSync](../src/use-sync.ts) handles status polling. The entry editor uses [entry-change](../shared/entry-change.ts) to build the forward and inverse changes together.
- [server/application](../server/application.ts) composes authentication, request limits, assets, journal operations and integrations. The [PostgreSQL store](../server/database.ts) applies user context within transaction boundaries. Both methods of the sync endpoint return the same [status contract](../shared/contracts.ts).
- Inventory uses one [consumption algorithm](../shared/stock.ts) for the ledger and forecasts. Lab imports and UI share the [indicator](../shared/lab-identity.ts) and [visit](../shared/lab-visits.ts) rules. With several visits on the same day, the detail screen needs an unambiguous link. The day view lists all visits.

Run `npm run check:architecture` to check imports, including type-only dependencies, and detect cycles. The [quality workflow](../.github/workflows/quality.yml) runs build, unit, browser, PostgreSQL and mail checks. No production service or provider keys are needed. The disposable databases exercise upgrades, repeat provisioning, row isolation, concurrency and backup restoration.

## Writes and parallel edits

Each form keeps the snapshot and revision that it opened with. A background read can refresh the latest journal without changing that draft. The write guard disables conflicting actions while a request is pending. A confirmed single-row quick action can advance the revision of an editor for a different entry only when it directly follows that editor's original snapshot. A response can dismiss only the dialog that submitted the change.

If a second client changed the journal, the server rejects an obsolete write with HTTP 409. The editor retains the draft for review. Review the current data before retrying. Do not retry stale updates with an automatically substituted revision.

## Per-installation configuration

The defaults work out of the box. To customize an installation, use a Compose override with explicit service environment variables or a private `env_file`. Apply relevant settings to both the journal and the migration service. Keep the provider key in the separate mail relay mount. Never pass it through these settings.

| Variable | Purpose |
| --- | --- |
| `TZ` | IANA time zone for the service and journal calendar. The browser uses the journal zone for today's date and current time. Stored timestamps are preserved. |
| `MEDLOG_NAME` | Display name on login, in the app and in the page title. |
| `MEDLOG_NAMESPACE` | Stable lowercase identifier for hosted cookies, client session notifications and backup filenames. Preserve this across upgrades. |
| `MEDLOG_DEFAULT_TIME` | Optional HH:mm fallback for entries without an explicit time in the estimate. |
| `MEDLOG_LEGACY_FILE` | Filename for the first import from the legacy store. Defaults to `journal.json`. |
| `MEDLOG_IMPORT_OPTIONS` | JSON object with optional preferred worksheet names, source identifiers and catalog presets. |
| `MEDLOG_LOCAL_PORT` | Loopback port used by the desktop helper. For a custom web port, also set the container's `PORT` and its loopback mapping. |

Example import configuration with fictional names

```json
{
  "sheets": ["Log"],
  "source": "medication",
  "previousSources": ["legacy"],
  "presets": [
    { "name": "Example", "unit": "мг", "form": "tablet", "color": 0, "aliases": ["Sample"] }
  ]
}
```

Set `previousSources` before importing an older workbook under a new identifier. Existing matches, visits and deletion markers use the same lookup rules. Matched keys remain unchanged in storage. Validate the preview before applying an import. Import presets are installation-wide defaults for new catalog entries. Use only non-personal values.

## Database upgrades

1. Keep the previous application image and a verified PostgreSQL backup outside the repository. Confirm that all journal tables can be restored. See [deployment](deployment.md).
2. Append table changes to [the ordered migration list](../server/migrations.ts). Keep previously applied SQL immutable. The migration runner verifies names and checksums, acquires the installation lock and updates the migration history in the same transaction. The original installation version and the journal document format are independent of this history.
3. For an existing installation without a migration ledger, the first two steps adopt the base and email tables using idempotent DDL. Functions, access policies and grants are refreshed after the ordered steps. The web service never mounts the provisioning key.
4. Exercise both an upgrade from the previous release and a second run with `npm run test:postgres`. Test the mail-enabled path with `npm run test:mail`. For a hosted service, run its maintenance migration before switching the web container.
5. Keep changes compatible with the previous application during rollout. Roll back the app image and configuration on failure. Replacing a live database with an old backup can discard newer writes.
