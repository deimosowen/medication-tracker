# MedLog

A self-hosted medication journal for one person. Open today's schedule, record a dose and see what remains in each package. Lab results and daily notes share the same calendar.

[Quick start](#quick-start) · [First entry](#first-entry) · [Imports and backups](docs/data-and-integrations.md) · [Deployment](docs/deployment.md) · [Security](SECURITY.md)

[![MedLog on desktop and a seven-day calendar on a phone](docs/images/medlog.png)](docs/images/medlog.png)

MedLog starts with an empty journal. All examples shown here use fictional data. The interface and spreadsheet labels are in Russian. Documentation is in English.

## Everyday use

- **Open a day.** Tap a date in the overview or switch the calendar between month, week and list views. On a phone, the **+** button stays within reach as you scroll.
- **Record or skip a dose.** Copy a recent quantity, choose a time and review the stock deduction before saving. Skipped entries leave inventory unchanged.
- **Check supplies.** See unopened packages, partial containers and the dates covered by the current plan. Try another interval in the calculator without changing the schedule.
- **Review a lab result.** Open a trend, check its units and reference range, and see which entries preceded that measurement. Compare two dates or filter by medication.
- **Personalize the overview.** Choose **Выбрать** (Select) under lab results, search by test name or code, and order the results with the arrows. Each one shows its own latest measurement date. Switch back to **Последний визит** (Latest visit) for automatic selection.
- **Manage an optional profile.** Open **Профиль** (Profile) from the menu or the person icon on your phone. You can save or clear your name, birth date, email and phone. Entering contact details has no effect on sign-in or password recovery.

<p align="center">
  <a href="docs/images/record.png"><img src="docs/images/record.png" width="31%" alt="Recording a dose with linked quantity and volume fields"></a>
  &nbsp;
  <a href="docs/images/inventory.png"><img src="docs/images/inventory.png" width="31%" alt="Checking inventory against the plan and trying a different interval"></a>
  &nbsp;
  <a href="docs/images/results.png"><img src="docs/images/results.png" width="31%" alt="Following a lab result over time against its reference range"></a>
</p>

Use **Ctrl+K** or **⌘ K** to find a medication by name or alias, open a lab indicator, or jump to a date such as `15.04.2026`. On phones, tap the search icon. The controls beside **Обзор** (Overview) let you put lab results first, choose how many upcoming days to show and hide the latest diary entry. These layout preferences stay in your browser.

The optional total testosterone card follows the current time on your device. It uses the same experimental calculation as **Аналитика** (Analytics). The model range and mean absolute error from historical checks describe different sources of uncertainty. Actual measurements can fall outside the range. Open the card for details or hide it in the overview settings. Do not use estimates to choose medication, change a dose, or schedule treatment.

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

## Data and reports

Enter lab results manually, review a text-based PDF import or connect an INVITRO account. The diary supports notes, blood pressure, pulse and weight. Filter a report by date, print it or export it as a CSV file. See [Data and integrations](docs/data-and-integrations.md) for spreadsheet layouts, optional services and backup formats.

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

Golos Text is bundled under the [SIL Open Font License](public/fonts/OFL.txt).
