# Auto Praise Windows server deployment

This directory contains the self-contained server update. PostgreSQL must be installed and reachable on the destination server. The package never includes application secrets, server node_modules, or database backups. Server production dependencies are installed on the first start/update from package-lock.json; the server needs access to the configured npm registry unless runtime dependencies have been pre-provisioned.

## First installation

1. Install PowerShell 7 and make sure `pwsh.exe` is on PATH. Extract the entire archive to a stable path such as `C:\AutoPraise`.
2. Copy `.env.example` to `.env`, then set `DATABASE_URL`, a private `JWT_SECRET` (at least 32 characters), `APP_BASE_URL` (public HTTPS URL), `AI_API_KEY`, and set `BOOTSTRAP_ADMIN_USERNAME`/`BOOTSTRAP_ADMIN_PASSWORD` (username 3-64 chars, password 12-72 bytes) to create the first admin. The bootstrap step never overwrites an existing account.
3. Ensure the configured PostgreSQL user can connect to the `postgres` maintenance database and has the `CREATEDB` privilege (or equivalent administrative grant), so first startup can create the application database.
4. Run `check-env.bat`. It checks PostgreSQL service connectivity only; the application database does not need to exist yet.
5. Run `start.bat`. It installs server production dependencies with npm (first run/update), creates the database named in `DATABASE_URL` if missing, applies pending Prisma migrations incrementally, bootstraps the admin (if `BOOTSTRAP_ADMIN_*` is set), then launches the service in a hidden detached process. Existing application databases are not rebuilt or cleared.
6. Open `http://127.0.0.1:11177/health/ready`; configure the reverse proxy / HTTPS before QR codes are used on phones.

## Operations

- `check-env.bat`: verify Node runtime, configuration, PostgreSQL service connectivity, port, and package files. It does not require or create the application database.
- `start.bat`: verify the PostgreSQL service, install production dependencies if needed, create the `DATABASE_URL` database if missing, apply pending incremental migrations, bootstrap the admin (if configured), then start detached. It never rebuilds, resets, or drops existing data; the console can be closed after it reports success.
- `stop.bat`: stop the process owned by this installation after checking the executable, startup command and recorded process identity, then wait for shutdown.
- Start and stop return automatically on success. On failure the window displays the error and waits for a key. Use `--no-pause` in automation to receive the exit code immediately.
- `status.bat`: report process and readiness endpoint.
- `update.bat`: verify the service and ensure the database exists, stop the service, back up an existing database, apply forward migrations, then start and verify.

Reverse proxy / HTTPS: set `APP_BASE_URL` to the exact public origin (default `https://nfccard.hxd.red`). On upgrade, the old template value `https://mt.thinkhub.icu` is backed up and replaced with the new origin. Previously printed codes still encode their original domain. The proxy must forward the original `Host` header and set `X-Forwarded-Proto: https` (and keep `TRUST_PROXY=1`). Use a valid TLS certificate whose name matches the public origin; otherwise browsers block assets with `ERR_CERT_*`. Assets and APIs are same-origin under the site root, so no extra CORS is required.

Run scripts from an elevated PowerShell only if the selected installation directory requires administrator permissions. Forward the public HTTPS site to the backend on port 11177 through a trusted reverse proxy. Review links accept HTTP or HTTPS destinations or the supported shop-specific review editor link for the selected platform. New links become public after approval by a platform administrator.

No public-domain, DNS, firewall, TLS certificate, or physical phone verification is included. Those are deployment-environment tasks.
