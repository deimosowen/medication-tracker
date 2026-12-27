# Security and privacy

MedLog is designed for a single owner. Treat the journal, profile, overview settings, exported reports, browser profiles, and backups as sensitive. Anyone signed into the same installation can see and edit the same profile. The optional email and phone fields are stored locally by the application and are never used to send messages or reset a password.

- Local mode trusts the computer and has no password prompt. Keep the published Docker port bound to `127.0.0.1`. Anyone with access to the same machine may be able to use it.
- Restrict the data directory to the account running the application. Journal files and exports contain readable data. Store backups separately, encrypt them, and test recovery using a disposable copy.
- Use [hosted mode](docs/deployment.md) for access over a network. Keep the reverse proxy and browser worker isolated. Hosted mode uses a single password. Consider an additional identity check before allowing remote access.
- Signing out of MedLog ends the current journal session. The optional lab browser retains its own session for later updates. Revoke that session with the provider before retiring an installation.
- Never commit exports, session files, private keys, password verifiers, production settings, or screenshots of personal records. Check the staged file list before every push.

## Reporting a concern

Contact the repository owner privately. Include the affected version, what you expected, and a description using synthetic data. Omit health records, account identifiers, passwords, cookies, recovery codes, and access tokens.
