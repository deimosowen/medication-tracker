# Security and privacy

Open registration creates a private journal for each account. Only the installation owner can use the shared laboratory connection and the optional desktop helper. The owner has no cross-account viewing function. Administrators with Docker or database access can read stored data and backups.

## Access controls

- The API derives account identity from the server session. Database row policies restrict documents and snapshots. Separate non-admin roles handle sign-in and document operations. The migration process alone receives the database administrator key.
- Passwords are stored as salted scrypt verifiers. Sessions use opaque HttpOnly, SameSite cookies and expire after 12 hours or one hour of inactivity. Hosted mode requires HTTPS and Secure cookies. Logins, registration, API requests and large imports have rate limits.
- Generate a recovery code in the profile. A new code invalidates its predecessor. Store it separately. Enable the [email overlay](docs/deployment.md#email-verification-and-password-resets) to require verified addresses for new accounts. Existing accounts must link an address using their current password and an emailed code. Profile contact fields have no effect on recovery.
- Email codes expire in ten minutes, have a five-attempt limit and can only be used with the original form. The database stores a digest of the random form token and a digest combining that token, the purpose and the code. Codes and credentials stay out of request URLs. Access to the outgoing mailbox or the delivery provider may expose email content. Limit provider access and message retention.
- Use the loopback binding on a trusted machine. For a [hosted installation](docs/deployment.md), configure a trusted HTTPS proxy, a fixed origin and the real client address. Restrict resource use and monitor disk usage before opening registration to the internet.
- Protect Docker volumes, original records, activation codes, backups, logs, reports and browser profiles. Use encrypted storage and restricted operating system permissions. Database contents and exported files are readable by anyone who has the necessary file or database access.
- Keep production configuration and personal records outside the repository. The build context includes an explicit list of application sources. Never put private material inside those source directories.

## Reporting a concern

Contact the repository owner privately. Include the affected version, what you expected and a description using synthetic data. Remove credentials, logins, medical records, cookies and identifying screenshots before sharing anything.
