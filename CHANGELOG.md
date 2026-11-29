# Changelog

All notable changes to Kyberware are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Release candidates (`-rc.N`) may still
change the API and the configuration.

## [Unreleased]

## [1.0.0-rc.2] - 2026-11-29

### Changed

- **Final releases of the PostgreSQL stack.** Kyberware now builds on
  Npgsql.EntityFrameworkCore.PostgreSQL 11.0.0 (was 11.0.0-rc.3), the Npgsql driver 11.0.0
  (was 10.0.3) and Entity Framework Core 11.0.0 (was 11.0.0-rc.3). No dependency is a pre-release
  any more.
  - The database schema is unchanged, so no new migration runs.
  - Npgsql 11 no longer supports multiplexing. A connection string that still sets `Multiplexing` or
    `Write Coalescing Buffer Threshold Bytes`, even to `false`, is now rejected. Remove both keywords
    from `ConnectionStrings:Postgres` and `ConnectionStrings:PostgresRead` if you added them.
- **Routing rules are checked against what the edge can match.** The control plane now refuses
  condition values the edge can never match. These are an unknown platform or channel, a malformed
  country, region, language or version, an impossible version range, and a non-default rule with an
  empty `when`, which would shadow every rule after it.
  - Creating or updating a link with such a value answers 400 `invalid-routing-rules`, with a
    pointer to the offending field.
  - In a bulk import, the row fails with the same problem type, and its `detail` names the
    offending fields.
  - API clients and link templates that send such values must fix them.
  - Links already stored are not changed. An API edit that leaves the rules out keeps working, and
    so does the quick edit on the links list. The console's link editor always sends the rules, so
    such a link needs its rules fixed there before it can be saved; the editor marks each offending
    value.
- **Links whose rules end in a default `block` no longer get social previews.** A blocked decision now
  applies to crawlers as well (see Security).
  - To keep previews on such a link, add a `channel: crawler` rule with action `web` ahead of the
    block, and give it a `url` that anyone may see, such as a public landing page.
  - Never point that rule at the target the block withholds. `channel: crawler` also matches the
    social fetchers (facebookexternalhit, Slack, X and others), which cannot be verified, so any
    client can claim to be one. Without a `url`, the preview links to the link's `target_url`.

### Fixed

- **Installed apps no longer open on Kyberware's own paths.** The default
  `apple-app-site-association` components now exclude every reserved path before the final `/*`,
  both the path itself and anything below it. That covers `/v1`, `/admin`, `/abuse-reports`,
  `/static`, `/_dl`, the probes, `/robots.txt` and the rest of the reserved slug list. They also
  exclude `/{slug}/qr`.
  - `assetlinks.json` now serves the same rules as Android 15+ `dynamic_app_link_components`.
  - Before, only `/.well-known/*`, `/api/*` and `/healthz` were excluded on iOS, and Android got no
    dynamic rules.
  - Devices pick up the new files as their cached copy expires, which can take up to a week.
- **The iOS claim code always belongs to the click that shows it.** When a drawn code collides with
  one that is still live, the edge draws another. It tries up to three codes in all, then shows
  none. The metric `kyberware.claim_code.collisions` counts each refused draw.
  - The code lifetime is now `Kyberware:Edge:ClaimCode:TtlMinutes` (default 60, 5–1440), and the page
    states it.
  - `Kyberware:Edge:ClaimCode:Enabled`, `Interstitial:ShowClaimCode` and `Interstitial:Enabled` stop
    codes from being created when they would not be shown.
  - A page that shows a code no longer redirects to the App Store on its own.
- **The `link.created` and `link.updated` webhooks are delivered.** They were advertised but never
  sent. They are now written to the outbox in the same transaction as the link, for single creates,
  bulk imports, edits and archiving. They carry `link_id`, `domain_id`, `slug` and `version`.
- **A link whose stored rules cannot be read answers a cached 404.** Before, it answered an uncached
  503 that reached the database on every request.
- **`app_version` is documented as it behaves.** It was described as if it applied to clicks, which
  it cannot. An `app_version` condition matches only a request the app itself makes:
  - a direct open that the SDK resolves through `POST /v1/resolve-link`, which sends the app
    version;
  - a request whose `User-Agent` carries `KyberwareSdk/<app version>`, for example from a webview
    the app controls.

  A click in a browser or an in-app browser never matches it. The docs, the rule schema and the
  console now say so. An app's `min_app_version` is documented as reference only.
- **The shipped SDKs' HTTP clients count as the `app` channel.** The edge now recognises the user
  agents of the iOS (`KyberwareSDK-iOS/`) and Android (`kyberware-android/`) SDK clients. This
  affects `channel` rules only. These user agents carry no app version.

### Security

- **A crawler user agent no longer bypasses a `block` rule.** Before, any crawler-looking user agent,
  including a forged `facebookexternalhit` that cannot be verified, got the Open Graph preview of a
  blocked link, which revealed its target URL. The edge now evaluates the rules first and serves a
  preview only when they would send the visitor somewhere. A blocked link answers crawlers with 410,
  like every other client.
  - Rule-based blocks (a geo-block or kill switch) now show a neutral "not available here" page
    instead of the abuse-quarantine page.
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

[Unreleased]: https://github.com/MAGORS-organisation/Kyberware/compare/v1.0.0-rc.2...HEAD
[1.0.0-rc.2]: https://github.com/MAGORS-organisation/Kyberware/compare/v1.0.0-rc.1...v1.0.0-rc.2
[1.0.0-rc.1]: https://github.com/MAGORS-organisation/Kyberware/releases/tag/v1.0.0-rc.1
