# Data and integrations

## Accounts and storage

A fresh installation provisions one owner. Registration always creates a regular member. Each account owns a versioned journal, a profile and an overview document in PostgreSQL. Documents are stored as JSONB with a user ID, document kind and revision. The journal includes the catalog, schedules, inventory, notes, results and import history. Profile contact details are independent of sign-in. Only an address confirmed through the separate security flow can receive a reset code. Clearing them preserves the account.

Each write checks its revision and the authenticated session. If a different tab changed the document, reload before trying again. A session marker protects a stale tab after an account switch. The calendar view and layout preferences use separate browser keys for each account.

When the optional mail overlay is enabled, the isolated mailer sends a destination address, a purpose-specific message and an expiring code to Resend over HTTPS. Security notifications omit the code. The provider receives no journal content, passwords or recovery codes. Pending address records expire after ten minutes and are removed on later requests. Hashed delivery limits use a rolling 24-hour window. Backups can retain older records.

The first edit of the day and each import, sync or restore save the previous journal. Each account retains up to 30 new snapshots with a combined storage target of 100 MiB. Imported historical backups are retained separately. The journal size limit is 10 MiB per member and 40 MiB for the owner. Snapshots share the database volume. Keep separate protected [database backups](deployment.md#backup-and-recovery).

## Migrating a file-based installation

1. Stop the previous version and copy the entire private data directory to a protected location outside the repository. Confirm that the copy can be read. Use the same Compose project directory and volume names for future starts.
2. Keep the original `journal.json`, any `profile.json`, `overview.json` and the `backups` directory under `data/store/`. A first start imports them as the owner's data. The optional profile email becomes the login if valid. Otherwise use `owner`. See [first sign-in](../README.md#first-sign-in) for the local setup code and [hosted deployment](deployment.md) for transferring an existing password verifier.
3. Build the image with `docker compose build journal` and start the database with `docker compose up -d --wait db`. For an upgrade, run `docker compose run --rm --no-deps -e REQUIRE_LEGACY=yes migrate`. Run the same command with `node build/server/migrate.js --verify` appended to compare the stored copies against the sources before any user activity.
4. Start the app with `docker compose up -d --wait`. Subsequent migrations preserve existing accounts. The old files remain untouched. Only PostgreSQL receives new edits. The offline spreadsheet utility in `scripts/import.ts` prepares a legacy file for initial setup. Use the app to import into an existing account.

Use **Данные** (Data) to download a personal JSON journal. Restoring it replaces only that account's journal. The profile, overview, credentials and browser sessions stay separate. Private exports and reports contain readable personal data. Independent installations do not synchronize.

## Spreadsheet import

On the **Данные** page, select an XLSX workbook and review the preview. The importer looks for a sheet named **Приёмы** or **Приемы**, falling back to the first sheet. Put **Дата** in A1, one medication per column, then **Анализы**. For example, this fictional sheet records a quantity on one day and a check mark without a quantity on the next.

| Дата | Пример А | Пример Б | Анализы |
| --- | --- | --- | --- |
| 2025-01-02 | 1 шт | — | |
| 2025-01-03 | — | Приём | Анализы |

Use Excel dates, ISO dates, or `DD.MM.YYYY`. Blank cells and dashes are ignored. A cell containing `Приём` has no known quantity. An analysis marker creates a visit, separate from the individual measurements. Review names, forms, and units in the catalog before relying on inventory totals.

The importer checks the date and source column to avoid duplicate entries. It treats past entries as historical and leaves current stock untouched. Review conflicts and unrecognized cells before confirming.

## Lab results

- **Manual entry** works without a lab account.
- **PDF import** reads text-based reports in the browser. Review the parsed date, values, units, and reference intervals against the original. Scanned images require manual entry.
- **INVITRO** is optional and available to the installation owner only. The first connection requires an interactive sign-in on the provider's page. Open **Динамика результатов** after signing in. The importer matches measurements by order number and test code. Session expiry and changes to the provider's site can interrupt the integration.

The Windows helper uses a separate Edge or Chrome profile. The optional hosted worker uses a separate Chromium profile. Neither is included in a journal export. Treat both profiles as sensitive.

## Optional local data checks

For the installation owner on Windows, the desktop helper can invoke a local Ollama container through Docker. The defaults are `ollama` for the container and `qwen3:4b` for the model. Override them with `MEDLOG_OLLAMA_CONTAINER` and `MEDLOG_OLLAMA_MODEL` in the helper's environment. Supply a compatible model yourself.

The model receives a fixed set of data-quality labels and aggregate counts. It can select up to three labels for review. The application calculates the numbers separately and validates the model response. This feature is disabled in hosted mode.

## Reading the charts

The calendar and inventory use recorded entries. Some analytical views apply experimental, marker-specific models. The estimates use earlier results, with the selected time and assumptions shown in the interface. An explicitly recorded time takes precedence. Missing times can affect the order of same-day events.

The shaded area shows how results vary under the assumptions used in the calculation. It has no assigned probability. The historical error summary compares earlier estimates with later observations. It cannot guarantee the accuracy of another estimate.
