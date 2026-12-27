# Hosted deployment

The [hosted Compose template](../compose.host.yaml) runs the app and PostgreSQL on Linux. Both containers use private Unix sockets with networking disabled. A trusted reverse proxy terminates HTTPS. Public registration is enabled at startup. Review [security and privacy](../SECURITY.md) before publishing.

## Host preparation

Use a dedicated non-root system account named `medication-journal`. Keep the release and state directories separate.

| Location | Purpose |
| --- | --- |
| `/opt/medication-journal/app` | Reviewed source and Compose files, owned by the operator |
| `/var/lib/medication-journal/records` | Read-only legacy journal and historical backups |
| `/var/lib/medication-journal/access` | Protected owner activation file or existing password verifier |
| `/var/lib/medication-journal/bridge` | Private request queue for the optional browser |
| `/var/lib/medication-journal/profile` | Optional browser state, accessible only to the browser worker |
| `/run/medication-journal` | Shared socket directory for the proxy and application |

Create all state and socket directories with mode `0700` and ownership assigned to the service account. Store these variables in the root-owned file `/etc/medication-journal.env` with mode `0600`. Set the numeric IDs to the output of `id -u medication-journal` and `id -g medication-journal`. Change the example origin to the exact HTTPS origin without a trailing slash. Choose the time zone used for journal dates.

```dotenv
MEDLOG_ORIGIN=https://medication.example.org
JOURNAL_UID=1000
JOURNAL_GID=1000
TZ=UTC
```

## Initial setup or file migration

For an upgrade, stop the old journal and independently back up and verify its records and access directories first. Keep the existing `journal.json`, optional settings files and historical `backups` directory in `records`. Put the previous scrypt verifier in `access/password.scrypt` with mode `0600`. Add `REQUIRE_LEGACY=yes` and `OWNER_VERIFIER_FILE=/bootstrap/password.scrypt` to the environment file for this migration. These settings make the initial import fail if the required source files are missing.

Run the following from the release directory as the deployment operator. Keep public traffic disabled through verification.

```sh
dc() {
  docker compose --env-file /etc/medication-journal.env -f compose.host.yaml "$@"
}
dc config --quiet
dc build journal
dc up -d --wait db
dc run --rm --no-deps migrate
dc run --rm --no-deps migrate node build/server/migrate.js --verify
dc up -d --no-build --wait journal
dc ps
```

The migration checks the owner, verifier or activation code, journal, profile, overview and historical snapshots. The verification command compares against the original state and is intended for use before the first sign-in or edit. Repeating the regular migration preserves existing users and documents.

Use the login from a valid profile email or the reserved fallback `owner`. An upgraded installation retains its password. A fresh installation uses the one-time code in `access/owner-code.txt` to set the owner password at `/auth/recover`. Lock down the file and remove it after activation. Save a recovery code from the profile.

## HTTPS and startup

Adapt [the Nginx template](../deploy/medication.conf) for your certificate and hostname. The proxy must be able to connect to the mode `0600` socket `/run/medication-journal/medication.sock`. A dedicated proxy worker may run with that UID. Keep the directory private. Forward the fixed host, overwrite `X-Real-IP` with the actual client address and preserve the browser Origin. Disable request and response logging for private data. Check HTTPS, proxy access controls, upload limits, disk usage and backup recovery before enabling traffic.

The optional [systemd unit](../deploy/medication-journal.service) reads the same environment file and starts the two containers on boot. Install it under `/etc/systemd/system`, reload systemd and enable it after initial provisioning. Check that unauthenticated visitors see the login and registration pages and receive HTTP 401 at `/api/data`, `/api/profile` and `/api/account`.

## Backup and recovery

The persistent volumes contain database files and separate randomly generated database credentials. Protect them as a set. A personal JSON download covers only one journal. A database dump covers all accounts and requires the same care as the original data.

Stop writes before making the following verified backup. Have sufficient free space for a second copy of the database. The script creates and removes a temporary database, compares the restored tables and leaves a private archive in the database container. Run the remaining commands only if the previous step succeeded. Choose a new protected destination on every run.

```sh
umask 077
dc stop journal
dc exec -T db sh -s < deploy/verify-backup.sh
dc cp db:/tmp/journal-verified.dump /protected/new-journal.dump
dc exec -T db sha256sum /tmp/journal-verified.dump
sha256sum /protected/new-journal.dump
dc start journal
```

Verify both hashes, secure an encrypted copy on separate storage, then clear the temporary duplicate with `dc exec -T db unlink /tmp/journal-verified.dump`. Keep originals and browser profiles separately. For recovery, provision a separate offline cluster with the same PostgreSQL version and roles, restore the dump into an empty database with `pg_restore --exit-on-error --single-transaction`, and invalidate restored sessions. Verify data, ownership and row policies before changing the active installation. Preserve the previous cluster until verification succeeds.

For updates, retain the project name and volumes. Back up first, build the new image, run the migration and start the application. After users have written new records, a stale legacy file cannot replace the live database without losing edits.

## Email verification and password resets

The optional [mail overlay](../compose.mail.yaml) uses the [Resend email API](https://resend.com/docs/api-reference/emails/send-email). Verify a sending subdomain in your provider account with the DNS records shown for that domain. Create a [sending-only key](https://resend.com/docs/dashboard/api-keys/introduction) restricted to that subdomain. Disable tracking and review retention settings. Do not copy the key into the repository, a command line, an environment variable or an image.

Keep the key in a private directory as `resend.key`, readable only by the mailer UID. The dedicated mailer uses a separate outbound network, has no published ports and receives no journal, PostgreSQL, lab profile or database credential mounts. The application uses a private Unix socket for delivery. A bounded in-memory queue retries transient failures. An interrupted or failed delivery can require a new code.

**Hosted setup** — Add the settings below to the protected deployment environment file. Replace the example sender and choose two different private directories, each owned by the service account with mode `0700`. Keep the provider key in the first directory. Only the socket goes in the second.

```dotenv
JOURNAL_MAIL_IMAGE=medlog-host-journal:pg1
JOURNAL_SENDER=no-reply@notify.example.org
JOURNAL_MAIL_DIR=/var/lib/medication-journal/mail-provider
JOURNAL_MAIL_RUN=/var/lib/medication-journal/mail-run
```

Append `-f compose.mail.yaml` after `-f compose.host.yaml` in the deployment command and systemd unit. Add `mailer` to the list of services to start and stop. Back up the database, stop writes and build the application. Start the mailer and verify its health and domain configuration before requiring confirmation. Run the migration and start the application with the same overlay.

```sh
mail_dc() {
  docker compose --env-file /etc/medication-journal.env -f compose.host.yaml -f compose.mail.yaml "$@"
}
mail_dc build journal
mail_dc up -d --wait db mailer
mail_dc run --rm --no-deps migrate
mail_dc up -d --no-build --wait db mailer journal
```

**Local setup** — For a separate local deployment, set `JOURNAL_SENDER` to a verified sender, keep an independent key in `data/mail/resend.key` and use `docker compose -f compose.yaml -f compose.mail.yaml up --build -d --wait`. The Windows launcher detects the local key file. By default the local mailer uses UID 1000 and a named volume for its socket.

**Important** — The migration persists the verification requirement. Use the same overlay on future starts. Removing the overlay from an enabled installation prevents startup so a configuration error cannot silently reopen unverified signup. Existing users retain their original login and may bind a recovery address in the profile. A personal backup code still works when delivery is unavailable. Test with an address you control, verify delivery and then check that a used code cannot be replayed.

## Optional INVITRO worker

Only the original owner can start imports or open the shared browser. Other users have manual entry and text-based PDF import. If the integration is unused, remove the bridge environment variable and mount. Keep the browser profile and tokens off the web container.

For this worker, prepare `build/` and production dependencies in a clean release with Node.js 22, `npm ci`, `npm run build` and `npm prune --omit=dev`. The worker mounts that directory read-only. Exclude secrets, environment files, private records and backup files. Install `browser.sh`, `display.sh` and `policy.json` from `deploy/` under `/opt/medication-journal/browser/`. Mark both scripts executable. Build the image with `docker build -f deploy/Dockerfile.invitro -t medication-invitro:1 .` and review the [worker unit](../deploy/medication-invitro.service). The browser uses its own container and network. Review [Playwright's Docker security guidance](https://playwright.dev/docs/docker) before enabling the integration.
