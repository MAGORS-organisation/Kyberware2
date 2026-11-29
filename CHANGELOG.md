# Changelog

All notable changes to Kyberware are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Release candidates (`-rc.N`) may still
change the API and the configuration.

## [Unreleased]

### Changed

- **Final releases of the PostgreSQL stack.** Kyberware now builds on
  Npgsql.EntityFrameworkCore.PostgreSQL 11.0.0 (was 11.0.0-rc.3), the Npgsql driver 11.0.0
  (was 10.0.3) and Entity Framework Core 11.0.0 (was 11.0.0-rc.3). No dependency is a pre-release
  any more.
  - The database schema is unchanged, so no new migration runs.
  - Npgsql 11 no longer supports multiplexing. A connection string that still sets `Multiplexing` or
    `Write Coalescing Buffer Threshold Bytes`, even to `false`, is now rejected. Remove both keywords
    from `ConnectionStrings:Postgres` and `ConnectionStrings:PostgresRead` if you added them.

### Security

- **Container images restore NuGet packages from the reviewed lock files.** The NuGet restore in
  `deploy/docker/Dockerfile.edge` and `deploy/docker/Dockerfile.control` now runs in locked mode,
  like CI's, so an image build fails when a `packages.lock.json` no longer matches the projects.
  Before, the image restore ignored the lock files.
  - The lock files of `Kyberware.Edge` and `Kyberware.Control` now also cover `linux-x64` and
    `linux-arm64`, the two platforms the release images are built for.
  - Images for any other platform, such as `linux/arm/v7`, no longer build.

## [1.0.0-rc.1] - 2026-11-29

The first public release candidate.

### Added

- **Edge service.**
  - Resolves short links on your own domains and routes each visitor by platform: redirect,
    app-or-store interstitial, store, or block.
  - Supports A/B variants, validity windows and UTM parameters.
  - Serves Open Graph previews for social crawlers and QR codes in SVG and PNG.
  - Generates `apple-app-site-association` and `assetlinks.json` from the registered apps.
- **Control plane.** The management API for tenants, API keys and their roles and scopes, domains
  and their verification, apps, SDK keys, links, link templates, routing simulation, webhooks, abuse
  reports, tenant export and per-install erasure.
- **Deferred deep linking.**
  - Matching through the Google Play install referrer, iOS claim codes, login hints and, optionally,
    probabilistic signals, with replay protection on every deterministic method.
  - It needs consent mode `full` and the visitor's attribution consent.
- **Analytics.**
  - Clicks, installs, conversions, attribution quality and breakdowns, stored in PostgreSQL.
  - An experimental, query-only ClickHouse provider.
- **Admin console** at `/admin/`, in English and Slovak, with API-key or OIDC sign-in.
- **SDKs.** Web (`@kyberware/web`), Android (`net.kyberware:kyberware-sdk`) and iOS (`KyberwareSDK`),
  all MIT-licensed.
- **Deployment.**
  - A Docker Compose stack behind Caddy, with automatic TLS.
  - A Helm chart with external or bundled PostgreSQL and Valkey.
  - Signed container images with SBOM and provenance attestations.

### Security

- **Credential secrets and retries.** The secret of a new API key or SDK key is shown once and
  stored nowhere in plain text, the idempotency store included.
  - The store keeps only the issued key's `id` and `prefix`.
  - A retry with the same `Idempotency-Key` is answered with `409` (`idempotency-conflict`,
    `reason: one_time_secret`) naming the issued key, instead of returning the secret a second time.
- **Per-network limits on the SDK endpoints.** `POST /v1/resolve` and `POST /v1/events` are limited
  per installation, and also per tenant and caller network (`/24` or `/48`). The network limit stops
  a client that sends a new `install_id` with every call.
  - Settings: `Kyberware:RateLimits:ResolvePerNetworkPerMinute` (default 600) and
    `Kyberware:RateLimits:EventsPerNetworkPerMinute` (default 6000); `0` switches a limit off.
  - The network limits apply only to public client addresses, so the control plane must see them
    through the proxy's forwarded headers, as the shipped Compose file and chart configure.
  - A backend that relays SDK calls from one address shares one budget across all its users. Such a
    setup has to raise or switch off these limits.

[Unreleased]: https://github.com/MAGORS-organisation/Kyberware/compare/v1.0.0-rc.1...HEAD
[1.0.0-rc.1]: https://github.com/MAGORS-organisation/Kyberware/releases/tag/v1.0.0-rc.1
