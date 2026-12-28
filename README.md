# MedLog

A self-hosted medication journal with separate accounts and a PostgreSQL database. Open today's schedule, record a dose and see what remains in each package. Lab results and daily notes share the same calendar.

[Quick start](#quick-start) · [First entry](#first-entry) · [Imports and backups](docs/data-and-integrations.md) · [Deployment](docs/deployment.md) · [Security](SECURITY.md)

[![MedLog on desktop and a seven-day calendar on a phone](docs/images/medlog.png)](docs/images/medlog.png)

Anyone can register. Deployments can require [email verification with Resend](docs/deployment.md#email-verification-and-password-resets). Every new member starts with an empty journal. All examples shown here use fictional data. The interface and spreadsheet labels are in Russian. Documentation is in English.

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

The optional total testosterone card follows the time zone configured for the journal with TZ. It uses the same experimental calculation as **Аналитика** (Analytics). The model range and mean absolute error from historical checks describe different sources of uncertainty. Actual measurements can fall outside the range. Open the card for details or hide it in the overview settings. Do not use estimates to choose medication, change a dose, or schedule treatment.

See [architecture and maintenance](docs/architecture.md) for module boundaries, upgrade checks and per-installation configuration.

## Quick start

Use Docker Compose with a recent Docker Engine or Docker Desktop. On Linux, create `data/store`, `data/access` and `data/bridge` first. The app runs as UID 1000 and needs read access to the first directory and write access to the other two. Keep all three private. The default time zone is UTC. Set `TZ` before starting if needed.

```sh
docker compose up --build -d --wait
```

Open [MedLog on this computer](http://127.0.0.1:4318/). PostgreSQL runs in its own container with a persistent Docker volume. The web service binds to loopback. Use `docker compose stop` to stop both services. Keep the volumes when updating.

### First sign-in

- **Owner** — On a fresh installation, open [Set a password](http://127.0.0.1:4318/auth/recover). Enter `owner`, the one-time code from `data/access/owner-code.txt` and a new password. After sign-in, save a new recovery code in the profile. A migrated owner may have a different login. See [migration details](docs/data-and-integrations.md).
- **Members** — Select **Регистрация** (Register). Choose a username or email address and a password of 15 to 128 characters. On an installation with email verification, enter your address first. Use the eight-digit code in the same form, then set a password. Without that option, an email address serves only as a login.
- **Recovery** — In **Профиль** (Profile), generate a single-use recovery code and keep it in your password manager. If the site supports email, existing users can also link a verified address under **Почта для входа** and use **Забыли пароль?** for email recovery. Resetting or changing the password revokes all sessions and invalidates the previous backup code.

On Windows, `start.bat` starts the same stack and launches the optional desktop helper when Node.js and npm are installed. For a public installation use the [HTTPS deployment guide](docs/deployment.md).

## First entry

1. Open **Справочник** (Catalog) and add a medication. Choose its unit and add a package if you want to track supplies.
2. In **Запасы** (Inventory), enter the number of unopened packages and any usable amount left in an open package.
3. Pick a date in **Календарь** (Calendar). Enter a quantity or select a previous entry. Review the date, quantity, and stock deduction before confirming.
4. Use **Данные** (Data) to download a backup before a bulk import. Backups contain readable health information. Keep them outside version control.

## Data and reports

Everyone can enter lab results manually or review a text-based PDF import. Only the installation owner can connect the optional INVITRO account. The diary supports notes, blood pressure, pulse and weight. Filter a report by date, print it or export it as a CSV file. See [Data and integrations](docs/data-and-integrations.md) for spreadsheet layouts, optional services and backup formats.

## Development

```sh
npm ci
npm run build
npm run check:architecture
npm test
npm run test:ui
npm run test:postgres
npm run test:mail
```

Use Node.js 22 and npm for development. The browser suite uses an isolated test journal and synthetic records. It expects Edge on Windows. On Linux or macOS, install Chromium with `npx playwright install chromium` first. The test service uses port 45491. The PostgreSQL test builds a disposable Compose stack on port 45493, checks two member journals and the owner, verifies row policies and restores a database dump. It removes its own test containers and volumes when finished. The mail suite uses a second disposable stack on port 45494 and a mail relay with networking disabled. No provider account is needed for tests.

| Directory | Contents |
| --- | --- |
| [src](src/) | React views, forms, charts, and responsive layouts |
| [shared](shared/) | Data validation, inventory accounting, scheduling, and analysis |
| [server](server/) | Node.js API, PostgreSQL, authentication, and import workers |
| [test](test/) | Unit tests and Playwright workflows |
| [deploy](deploy/) | Hosted configuration and backup checks |

Golos Text is bundled under the [SIL Open Font License](public/fonts/OFL.txt).
