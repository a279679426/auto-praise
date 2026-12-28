# NFC and QR Storefront Toolkit

[简体中文](README.md) · **English** · [Project details](https://a279679426.github.io/en/auto-praise.html)

## How do I verify that each NFC tag and QR code points to the right store?

Give each location a QR or NFC entry point. Administrators manage merchants and stores while staff verify tag destinations and activation status.

```mermaid
flowchart LR
  A["Merchant"] --> B["Store"] --> C["Entry URL"] --> D["QR or NFC"] --> E["Landing page"]
```

## Quick start

Use Node.js 24.12+ and npm. Build the admin preview first to inspect pages and navigation.

```sh
npm run test:engineering
npm run setup
npm run check
npm run build
npm run preview:admin
```

Open the URL printed by the preview server. Locate merchants, stores and codes, then inspect the Android writer in `apps/nfc-writer-android`.

## Usage notes

Five static preview tests passed and the admin client built. The build warned about a missing dianping.jpg asset. Live stores, QR scans and NFC tags remain untested.

Real authentication and scans require NestJS, PostgreSQL and a local `.env`. A phone also needs a reachable `APP_BASE_URL`. Use an isolated database and test tags.

## Files and resources

[apps/admin](apps/admin) · [apps/server](apps/server) · [apps/nfc-writer-android](apps/nfc-writer-android) · [.env.example](.env.example) · [Detailed guide (Chinese)](GUIDE.zh-CN.md)
