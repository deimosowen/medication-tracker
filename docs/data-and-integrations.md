# Data and integrations

## Storage

MedLog creates a single journal on the first write. The default Node.js path is `data/store/journal.json`. The Docker configuration maps the same host directory to `/records`. The store validates updates, checks the revision to prevent stale writes, and replaces the file after the new version is written.

MedLog keeps a snapshot before the first edit each day and before imports or restores. These snapshots share a disk with the journal. Make a separate protected backup before moving data between installations. A restore replaces the whole journal. Two installations do not synchronize automatically.

## Profile and overview

The optional profile and the overview selection belong to the same single-owner installation. Opening that installation on another device gives you the same saved profile, indicators and estimate visibility. Section order, the number of upcoming days, and diary visibility stay in each browser.

The first save creates `profile.json` or `overview.json` next to the journal. Both files contain readable private data. Each has an independent revision to prevent a stale browser tab from overwriting newer edits. The app requests contact fields only when you open **Профиль** (Profile). The lab importer and the optional model for data checks receive no profile fields.

Journal downloads, automatic journal snapshots and CSV reports exclude these two files. Restoring a journal leaves the settings intact. For a full migration, stop the service and transfer the protected data directory separately. Clearing the profile in the app leaves the journal, overview selection, and password unchanged. Existing external copies are independent.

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
- **INVITRO** is optional. The first connection requires an interactive sign-in on the provider's page. Open **Динамика результатов** after signing in. The importer matches measurements by order number and test code. Session expiry and changes to the provider's site can interrupt the integration.

The Windows helper uses a separate Edge or Chrome profile. The optional hosted worker uses a separate Chromium profile. Neither is included in a journal export. Treat both profiles as sensitive.

## Optional local data checks

On Windows the desktop helper can invoke a local Ollama container through Docker. The defaults are `ollama` for the container and `qwen3:4b` for the model. Override them with `MEDLOG_OLLAMA_CONTAINER` and `MEDLOG_OLLAMA_MODEL` in the helper's environment. Supply a compatible model yourself.

The model receives a fixed set of data-quality labels and aggregate counts. It can select up to three labels for review. The application calculates the numbers separately and validates the model response. This feature is disabled in hosted mode.

## Reading the charts

The calendar and inventory use recorded entries. Some analytical views apply experimental, marker-specific models. The estimates use earlier results, with the selected time and assumptions shown in the interface. An explicitly recorded time takes precedence. Missing times can affect the order of same-day events.

The shaded area shows how results vary under the assumptions used in the calculation. It has no assigned probability. The historical error summary compares earlier estimates with later observations. It cannot guarantee the accuracy of another estimate.
