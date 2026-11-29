# Kyberware

Kyberware is a self-hosted deep-linking and install-attribution service. It runs short links on your
own domain, sends each visitor to the right place (the app, the App Store or Google Play, or the web),
publishes the files iOS Universal Links and Android App Links need, and tells a freshly installed app
which link brought the user in (deferred deep linking).

It is meant for teams that want to own this infrastructure and their users' data: for example teams
that relied on Firebase Dynamic Links, which Google shut down in August 2025, or that do not want a
commercial attribution vendor in the path of every click.

> **Status: release candidate (`1.0.0-rc.2`).** The service builds, passes its test suites and runs
> end to end, but the API and configuration may still change before 1.0.0. Read
> [Known limitations](#known-limitations) before relying on it in production.

## What it does

- **Short links on your domain** with a generated or custom slug, per-platform routing rules
  (redirect to the web, open the app or go to the store, store only, block), A/B variants, validity
  windows, UTM parameters, Open Graph previews, QR codes (SVG and PNG) and a version history.
- **Platform routing.** Desktop browsers are redirected. iPhones and Android phones get an
  interstitial that opens the app or the right store. Social crawlers (Facebook, Slack and others)
  get a preview page. Search engines are kept out of the index.
- **App association files.** `/.well-known/apple-app-site-association` and
  `/.well-known/assetlinks.json` are generated from the apps you register.
- **Deferred deep linking.** After an install the app asks which link brought the user in:
  - **Android:** deterministic match through the Google Play install referrer.
  - **iOS:** deterministic match through a short claim code shown on the interstitial.
  - **Login:** a login hint the web SDK records before sign-up.
  - **Probabilistic:** an optional match on device signals, reported with its confidence and never
    as certain.

  Every one of these needs the tenant in consent mode `full` and the visitor's attribution consent
  (see [Privacy](#privacy)). With the default mode, `aggregate_only`, installs are counted but not
  matched to clicks.
- **Analytics.** Clicks, installs, conversions, attribution quality and breakdowns by country,
  platform, channel, campaign and more, stored in PostgreSQL. An experimental, query-only ClickHouse
  provider can read from a ClickHouse copy of the data that you keep in sync yourself.
- **Operations.**
  - Multi-tenancy, API keys with roles and scopes (stored as Argon2id hashes), OIDC sign-in for
    the console, and SDK keys that can only call the ingestion routes.
  - Signed webhooks, a public abuse-report form, tenant data export and per-install erasure.
- **Admin console** at `/admin/` (English and Slovak).
- **SDKs** for the web ([`sdk/web`](sdk/web)), Android ([`sdk/android`](sdk/android)) and iOS
  ([`sdk/ios`](sdk/ios)), MIT-licensed so that they can ship inside closed-source apps.

## Architecture

```
            internet
               │
            Caddy (TLS, HTTP/3)
           ┌───┴──────────────────┐
   kyberware-edge ×N         kyberware-control
   link resolution, redirects,   management API, admin console,
   previews, QR, .well-known     SDK ingestion (/v1/*), workers
           └───┬──────────────────┘
        PostgreSQL 16+  ·  Valkey (cache)  ·  ClickHouse (optional)
```

The edge is the hot path: it serves links from an in-process cache, then from Valkey, then from
PostgreSQL. It keeps serving cached links while the database is down. The control plane holds
everything else. Both are ASP.NET Core services on .NET 11. They run as a non-root user, and the
shipped Compose file and chart give them a read-only root filesystem.

## Quick start (local)

Requirements: Docker with Compose v2. The .NET SDK 11 is needed only to build from source without
Docker.

```sh
cd deploy
./setup-dev.sh --build          # Windows: .\setup-dev.ps1 -Build
```

The script:
- writes `deploy/.env` with generated secrets, `KYBERWARE_DOMAIN=localhost` and `KYBERWARE_TLS=internal`;
- builds the two images from source;
- starts the stack with the development overlay, which also publishes the services on `127.0.0.1`.

When it is up:

| What | Where |
|---|---|
| Admin console | <http://localhost:8081/admin/> |
| API reference (Development only) | <http://localhost:8081/scalar/v1> |
| Links and `.well-known` files | <http://localhost:8080/> (edge), or <https://localhost/> through Caddy |

**First sign-in.** On an empty database the control plane creates the tenant `default` with the
owner key that `deploy/.env` holds as `KYBERWARE_BOOTSTRAP_INITIAL_API_KEY`. It never prints or logs
that key.
1. Open the console's **Settings** page and connect with that key.
2. Create a named owner key there.
3. Revoke `root-bootstrap`.

Then:

1. **Domains:** add the host your links live on.
2. **Apps:** register your iOS app (Team ID and bundle ID) and Android app (package name and the
   SHA-256 fingerprint of the signing certificate), and issue an SDK key for each.
3. **Links:** create a link with a web target, a deep-link path and the store URLs, and open it.
4. **Deferred deep linking:** set the tenant's consent mode to `full` on the **Settings** page.
   `KYBERWARE_CONSENT_MODE=full` makes it the default for the bootstrap tenant.

## Running it for real

Apple and Google fetch the association files only over HTTPS with a publicly trusted certificate.
Universal Links and App Links therefore work only on a real domain, not with `KYBERWARE_TLS=internal`.

### Docker Compose (one server)

```sh
cd deploy
cp .env.example .env       # then fill in every value marked REQUIRED
docker compose up -d
```

- **Domain and TLS:** set `KYBERWARE_DOMAIN` to your link domain and `KYBERWARE_TLS` to an e-mail
  address, so that Caddy obtains a certificate through ACME.
- **Secrets:** `.env.example` explains every variable. Generate the secrets as it shows, and keep
  `KYBERWARE_MASTER_SECRET` with your database backups, because the slug permutation derives from it.
- **First owner key:** set `KYBERWARE_BOOTSTRAP_INITIAL_API_KEY` before the first start, generated
  with the command `.env.example` gives. Compose starts without it, but then the database gets no
  tenant and nobody can sign in. Sign in with it and rotate it as described under
  [Quick start](#quick-start-local).
- **Images:** they are published to `ghcr.io/magors-organisation/kyberware-{edge,control}` by the
  release workflow. Until the version you want is there, run `docker compose build` to build them from
  source.
- **PostgreSQL image:** the Compose file's `postgres` service needs PostgreSQL 18 or newer
  (`POSTGRES_IMAGE`). Kyberware itself runs on 16 and 17 too, but only as an external database: the
  Compose file mounts its data volume where 18 keeps its data, so a 16 or 17 image there loses its
  data on `docker compose down`.

### Kubernetes (Helm)

The chart is in [`deploy/helm/kyberware`](deploy/helm/kyberware); `values.yaml` documents every
setting. The release workflow publishes it as `oci://ghcr.io/magors-organisation/charts/kyberware`.

Put the connection strings in a values file rather than on the command line: Helm's `--set` splits
values at commas, and a Valkey connection string contains one.

```yaml
# my-values.yaml
ingress:
  host: go.example.com
externalPostgres:
  connectionString: "Host=pg.example.internal;Database=kyberware;Username=kyberware;Password=…"
externalValkey:
  connectionString: "valkey.example.internal:6379,password=…"
networkPolicy:
  # The chart's NetworkPolicies allow egress only to the data stores named here.
  postgres:
    cidrs: ["10.20.0.0/24"]
  valkey:
    cidrs: ["10.20.1.0/24"]
```

```sh
owner_key="kyberware_$(LC_ALL=C tr -dc A-Za-z0-9 </dev/urandom | head -c 8)_$(LC_ALL=C tr -dc A-Za-z0-9 </dev/urandom | head -c 43)"
helm install kyberware oci://ghcr.io/magors-organisation/charts/kyberware --version 1.0.0-rc.2 \
  -f my-values.yaml \
  --set secrets.masterSecret="$(openssl rand -base64 48)" \
  --set secrets.edgeSecret="$(openssl rand -base64 48)" \
  --set secrets.bootstrapOwnerKey="$owner_key"
```

- **Network policies:** they are on by default. Name your PostgreSQL and Valkey under
  `networkPolicy.postgres` and `networkPolicy.valkey` (as CIDRs, or with namespace and pod
  selectors). Otherwise the migration job and the services cannot reach them.
- **First owner key:** `secrets.bootstrapOwnerKey` is what you sign in to the console with, exactly as
  with Compose. The chart's install notes repeat the next steps.
- **Production profile:** `values-production.yaml` takes its secrets from an existing Secret.
- **Evaluation install:** `postgresql.enabled=true` and `valkey.enabled=true` bring bundled databases.

## Integrating the SDKs

| Platform | Package | Guide |
|---|---|---|
| Web | `@kyberware/web` (ESM, CJS and a script-tag build) | [sdk/web/README.md](sdk/web/README.md) |
| Android | `net.kyberware:kyberware-sdk` (Android 6.0+, API 23) | [sdk/android/README.md](sdk/android/README.md) |
| iOS | Swift package `KyberwareSDK` (iOS 15+) | [sdk/ios/README.md](sdk/ios/README.md) |

Every SDK sends its SDK key as a bearer token to the control plane's `/v1/*` routes. SDK keys are
publishable: they can only report installs, opens and events, never change configuration.

The SDK's `endpoint` is the host that routes `/v1/*` to the control plane. With the Compose file and
the chart's default values that is your link domain. With `values-production.yaml` it is
`ingress.controlHost`.

## API

The management API is described by the OpenAPI document
[`src/Kyberware.Control/openapi/kyberware-control.json`](src/Kyberware.Control/openapi/kyberware-control.json).
The control service also serves it at `/openapi/v1.json`, with a reference UI at `/scalar/v1`:
- **When:** in Development, or in production when `Kyberware:Control:ExposeApiDocs` is `true`.
- **Where:** the link host does not route these paths: the shipped Caddyfile's `@control` matcher and
  the chart's default `ingress.controlPaths` leave them out on purpose. A separate control host sends
  every path to the control service, so they are reachable there: `ingress.controlHost` (set in
  `values-production.yaml`) or the commented `admin.example.com` block in the Caddyfile. Otherwise
  reach the control service directly (port 8081), or add both `/scalar` and `/openapi` to the link
  host's control routes.

- **Authentication:** `Authorization: Bearer kyberware_…` with an API key.
- **Errors:** RFC 9457 problem documents whose `type` is a stable identifier under
  `https://kyberware.net/problems/`.
- **Retries:** the writes on links, link templates, domains, apps, tenants and keys accept an
  `Idempotency-Key` header. A retried request is then answered from the first attempt instead of
  running twice.
  - Requests that issue an API key or an SDK key are the exception: a retry gets a `409`
    (`reason: one_time_secret`) with the issued key's ID, because the secret is shown only once and is
    never stored.
  - Creating a webhook does not take an `Idempotency-Key`.

## Privacy

- **Consent mode per tenant:**
  - `off`: no per-click data is stored;
  - `aggregate_only` (the default): counts only, and no install is matched to a click;
  - `full`: clicks can be matched to installs, but only for a visitor who gave attribution consent.

  In `full` mode the interstitial asks the visitor for that consent. A consent tool can also pass
  the visitor's choice on the link as `dl_consent`.
- **IP addresses:** `KYBERWARE_IP_STORAGE` caps what may be derived from a client address (`none`,
  `hash_only` (the default), `prefix` or `full`).
- **What the SDKs send without consent:**
  - Every event other than `link_open` (first opens, sessions, conversions, custom events) is
    dropped until the user grants analytics consent. That is the default, and the mobile SDKs let
    you change it.
  - A resolve without attribution consent is answered without a match.
  - Device signals for probabilistic matching are sent only with attribution consent.
  - The Android and iOS SDKs report a `link_open` when the app is opened through one of your links,
    whatever the consent state. It is treated as a first-party measurement of your own link, and the
    server records it as a direct open.
- **Data subject requests:** the console and the API erase everything recorded for one
  `install_id`, and the API exports all of a tenant's data (`GET /api/v1/exports/tenant`).

The operator is the data controller; check these settings against your own legal basis.

## Known limitations

- **Release candidate:** a pre-release, so the API and the configuration may still change before
  1.0.0. It builds on the final releases of .NET 11, Entity Framework Core 11 and Npgsql 11, the
  PostgreSQL driver and its Entity Framework Core provider.
- **SDK distribution:** the SDKs are not yet on npm, Maven Central or CocoaPods. Build them from
  this repository as each guide describes; the iOS package resolves directly from it.
- **GeoIP:** country-based rules and breakdowns need a MaxMind GeoLite2 or GeoIP2 database that you
  provide (`KYBERWARE_GEOIP_PATH`). Without one, countries are unknown and geographic rules fall
  through to the default rule.
- **App version rules:** a routing rule's `app_version` condition matches only a request the app
  itself made: a direct open that the Android or iOS SDK resolves (`POST /v1/resolve-link`), or a
  request to the link whose `User-Agent` carries `KyberwareSdk/<app version>`, for example from a
  webview the app controls. A click in a browser or an in-app browser carries no app version, so such
  a rule never matches it and the click falls through to the next rule. The `min_app_version` of a
  registered app is stored and exported, but nothing acts on it.
- **Topology:** one region and one PostgreSQL primary. Both services scale horizontally. Replicas
  share their rate limits through Valkey; without it each replica counts on its own. Background jobs
  elect one leader through PostgreSQL.
- **iOS deferred deep linking:** deterministic only through a claim code, or a login hint the web SDK
  recorded. iOS offers no install referrer, and probabilistic matching is opt-in and requires consent.
- **ClickHouse:** the ClickHouse analytics provider is experimental and query-only. Clicks are always
  written to PostgreSQL, and copying them into ClickHouse is up to you.
- **SDK rate limits:** `/v1/resolve` and `/v1/events` are limited per `install_id` and also per tenant
  and caller network (`/24` or `/48`): by default 600 resolves and 6,000 events a minute.
  - The network limits apply only when the control plane sees the client's public address, so
    configure the proxy's forwarded headers as the shipped Compose file and chart do.
  - If your backend relays SDK calls instead of the apps calling Kyberware directly, all of them
    arrive from one address and share one budget. Raise or switch off
    `Kyberware:RateLimits:ResolvePerNetworkPerMinute` and `Kyberware:RateLimits:EventsPerNetworkPerMinute`
    (`0` = off), for example as `Kyberware__RateLimits__ResolvePerNetworkPerMinute` in the control
    plane's environment.

## Building and testing from source

```sh
dotnet build Kyberware.sln -c Release
dotnet run --project tests/Kyberware.UnitTests -c Release
dotnet run --project tests/Kyberware.ContractTests -c Release
dotnet run --project tests/Kyberware.SecurityTests -c Release
dotnet run --project tests/Kyberware.IntegrationTests -c Release   # needs Docker (Testcontainers)
```

- **Admin console:** `src/Kyberware.Admin.Web` (`npm ci && npm run build`); the control image embeds
  its build.
- **CI:** the workflows in [`.github/workflows`](.github/workflows) are the reference for every other
  check.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately as described in
[SECURITY.md](SECURITY.md), not in public issues. Changes between versions are listed in
[CHANGELOG.md](CHANGELOG.md).

## Licence

- **The engine** (everything except the SDKs) is licensed under the
  [GNU Affero General Public License v3.0 only](LICENSE). If you run a modified version as a network
  service, you must offer its source to the service's users.
- **The SDKs** in `sdk/` and the root `Package.swift` are MIT-licensed, so they can be embedded in
  any application.

See [NOTICE](NOTICE).
