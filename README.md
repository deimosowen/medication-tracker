# MedLog

**MedLog is a self-hosted medication journal for one person.** Plan upcoming doses, record what you took, and see how long your supplies will last. Keep lab results and daily notes alongside the calendar.

MedLog starts with an empty journal. The interface and spreadsheet labels are in Russian. This guide and the deployment notes are in English.

## What you can do

| Workspace | Main tasks |
| --- | --- |
| Calendar | Schedule recurring entries, record a dose, skip a date, or repeat a previous set of entries. |
| Inventory | Track unopened packs, partial containers, concentrations, expiry dates, and stock by batch. Preview how far the current supply covers planned entries. |
| Medication catalog | Define names, aliases, units, package sizes, and concentrations. Switch between mass and volume when a concentration is available. |
| Lab results | Enter results manually, review a text-based PDF import, or connect an INVITRO account. Compare two dates and inspect the entries around a measurement. |
| Journal and reports | Record notes, blood pressure, pulse, and weight. Filter a report by date, print it, or export CSV files. |

The experimental charts display estimates alongside recorded lab measurements. Do not use these estimates to choose medication, change a dose, or schedule treatment.

## Quick start

### Docker Compose

Run these commands from the repository root with Docker running.

```sh
docker compose up --build -d --wait
```

Open [MedLog on this computer](http://127.0.0.1:4318/). To stop it, run `docker compose down`. The journal and local backups stay under `data/store/`. The container runs as a non-root user. On Linux, ensure that user can write to `data/store/` and `data/bridge/` before the first launch. Set `TZ` to your time zone if it differs from the Compose default of UTC.

**Local mode has no sign-in screen.** Keep it on a trusted computer and bound to the loopback address. For a hosted instance, read the [deployment notes](docs/deployment.md) before configuring any network access.

### Node.js

Use Node.js 22 LTS and npm. The minimum supported Node.js version is 20.19.

```sh
npm ci
npm run build
npm start
```

Use the same [local address](http://127.0.0.1:4318/). Stop the service with Ctrl+C. Run only one instance for each data directory.

On Windows, `start-local.bat` starts the Node.js version. With Docker Desktop installed, `start.bat` also starts the optional desktop helper for browser imports and local data-quality checks. The core journal works without a lab account or a language model.

## First entry

1. Open **Справочник** (Catalog) and add a medication. Choose its unit and add a package if you want to track supplies.
2. In **Запасы** (Inventory), enter the number of unopened packages and any usable amount left in an open package.
3. Pick a date in **Календарь** (Calendar). Enter a quantity or select a previous entry. Review the date, quantity, and stock deduction before confirming.
4. Use **Данные** (Data) to download a backup before a bulk import. Backups contain readable health information. Keep them outside version control.

## Development

```sh
npm ci
npm run build
npm test
npm run test:ui
```

The browser suite uses an isolated test journal and synthetic records. It expects Edge on Windows. On Linux or macOS, install Chromium with `npx playwright install chromium` first. The test service uses port 45491.

| Directory | Contents |
| --- | --- |
| [src](src/) | React views, forms, charts, and responsive layouts |
| [shared](shared/) | Data validation, inventory accounting, scheduling, and analysis |
| [server](server/) | Node.js API, file storage, authentication, and import workers |
| [test](test/) | Unit tests and Playwright workflows |
| [deploy](deploy/) | Example configuration for a password-protected installation |

See [Data and integrations](docs/data-and-integrations.md) for spreadsheet layout, backups, optional integrations, and data boundaries. Read the [security notes](SECURITY.md) before using personal data.

Golos Text is bundled under the [SIL Open Font License](public/fonts/OFL.txt).
