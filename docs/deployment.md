# Hosted deployment

The [deployment templates](../deploy/) describe a single-user Linux installation using systemd, Node.js, and Nginx. The hostname `medication.example.org` is a placeholder. Replace it consistently in the service, proxy, and certificate paths. Use your own certificate and renewal mechanism.

## Layout

| Path | Purpose |
| --- | --- |
| `/opt/medication-journal/app` | Read-only application bundle with `build/`, `dist/`, package manifests, and production dependencies |
| `/var/lib/medication-journal/records` | Journal and snapshots |
| `/var/lib/medication-journal/access` | Password verifier |
| `/run/medication-journal` | Runtime socket directory |
| `/var/lib/medication-journal/profile` | Separate lab browser profile |
| `/var/lib/medication-journal/bridge` | Temporary messages for the optional lab worker |

1. Build with `npm ci` and `npm run build`. Install runtime dependencies with `npm ci --omit=dev` in the release directory on the target platform. Keep mutable state outside the release.
2. Create an unprivileged `medication-journal` service account. Give it ownership of the state directories with mode `0700`. The profile directory must exist because the journal service explicitly denies access to it.
3. Create a password verifier as the service account. Use a hidden prompt or a secret manager to pass a new password to `createVerifier` from `build/server/auth.js`. Write only the returned string to `access/password.scrypt` with mode `0600`. The password must be 15 to 128 characters long. Avoid command-line arguments and shell history for passwords.
4. Adapt [the systemd unit](../deploy/medication-journal.service) and [Nginx configuration](../deploy/medication.conf). Use the same HTTPS origin and socket path in both. The origin has no trailing slash. Set the application's time zone for the intended user.
5. The process creates a private Unix socket with mode `0600` on each start. Arrange explicit access for the reverse proxy worker, for example with a service startup hook that applies a socket ACL and grants directory traversal only. A proxy in a container also needs the socket directory mounted at the configured path. Keep application data and password files out of the proxy.
6. Validate Nginx configuration before reloading. Check the login page over HTTPS and confirm that requests for journal data without a session return HTTP 401. Test sign-in, sign-out, and recovery with a disposable journal before adding personal data.

## Optional browser worker

The journal runs without the lab worker. To disable the integration, omit `INVITRO_BRIDGE` from the journal service. To enable it, review [the worker unit](../deploy/medication-invitro.service), [container launcher](../deploy/browser.sh), and [browser policy](../deploy/policy.json).

Build the image from the repository root with `docker build -f deploy/Dockerfile.invitro -t medication-invitro:1 .`. Install `browser.sh`, `display.sh`, and `policy.json` under `/opt/medication-journal/browser/`. Make `browser.sh` executable. The worker needs access to its profile and the bridge. Do not mount the journal or password directory into it. Keep all browser ports private.

The example relies on container isolation. Playwright's Chromium sandbox is disabled by default. Review [Playwright's container guidance](https://playwright.dev/docs/docker) and the hosting environment before enabling interactive access. Use a disposable profile for the first check.

## Updates

Back up the journal and verify recovery first. Replace only the application bundle and explicitly reviewed configuration. Preserve the journal, access directory, and optional browser profile. A service restart invalidates in-memory journal sessions.
