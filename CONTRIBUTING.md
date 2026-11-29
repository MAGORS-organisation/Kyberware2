# Contributing to Kyberware

Thank you for helping. This page says how changes reach the project and what they must pass.

## Before you start

- **Bugs and features:** open an issue first for anything larger than a small fix, so that the
  approach can be agreed before you spend time on it.
- **Security problems:** report them privately as [SECURITY.md](SECURITY.md) describes, never in an
  issue or pull request.

## Branches and pull requests

The project uses git-flow:

- `develop` is the default branch, and every change reaches it.
- `master` holds released code only; every commit on it is a tagged release (`v1.0.0-rc.1`, `v1.0.0`).
- Work happens on a `feature/<topic>` branch made from `develop`. Use this prefix for every change,
  fixes included.
- A pull request targets `develop` and is squash-merged once its required checks pass.
- `release/<version>` and `hotfix/<version>` branches are created and finished by the maintainers.

Write the pull request title as the commit message you want on `develop`, in the conventional style
the history uses: `fix: …`, `feat: …`, `refactor: …`, `docs: …`, `chore: …`.

## What a change must pass

CI runs the same checks on every pull request; the workflows in [.github/workflows](.github/workflows)
are the reference. Run the relevant ones locally before you push:

```sh
dotnet build Kyberware.sln -c Release            # warnings are errors
dotnet format Kyberware.sln --verify-no-changes
dotnet run --project tests/Kyberware.UnitTests -c Release
dotnet run --project tests/Kyberware.ContractTests -c Release
dotnet run --project tests/Kyberware.SecurityTests -c Release
dotnet run --project tests/Kyberware.IntegrationTests -c Release   # needs Docker
```

- **NuGet lock files:** every .NET project has a `packages.lock.json`, and CI restores with
  `--locked-mode`. A change to `Directory.Packages.props`, to a `PackageReference` or to a
  `ProjectReference` commits the lock files that change with it: a plain
  `dotnet restore Kyberware.sln` rewrites the ones that no longer match (run it with `CI`,
  `GITHUB_ACTIONS` and `TF_BUILD` unset, because those turn locked mode on). Check them the way CI
  does with `dotnet restore Kyberware.sln --locked-mode`.
- **Admin console** (`src/Kyberware.Admin.Web`): `npm ci`, `npm run lint`, `npm run typecheck`,
  `npm run build`.
- **Web SDK** (`sdk/web`): `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`,
  `npm run size`.
- **Android and iOS SDKs:** see their READMEs. Their workflows build and test them on GitHub's
  runners.

Two thresholds apply to coverage:
- `Kyberware.Domain` and `Kyberware.Crypto` keep at least 90 % line coverage.
- The product as a whole keeps at least 70 %, measured over all four test suites.

A change in behaviour comes with a test that fails without it.

## Contracts

The HTTP API is a public contract, so a deliberate change to it shows up in review:
- `tests/Kyberware.ContractTests` compares the running API with the baseline
  `tests/Kyberware.ContractTests/Contracts/openapi-v1.contract.json`.
- If you change the API on purpose, regenerate that baseline in the same pull request. The run that
  rewrites it reports a failure on purpose; read the diff afterwards.

  ```sh
  KYBERWARE_UPDATE_CONTRACT_BASELINE=1 dotnet run --project tests/Kyberware.ContractTests -c Release
  ```

- Regenerate the readable copy `src/Kyberware.Control/openapi/kyberware-control.json` as well, with
  `dotnet build src/Kyberware.Control -p:KyberwareGenerateOpenApi=true`. The host starts during that
  build, so it needs a connection string and `Kyberware__Crypto__MasterSecret` in the environment.

Problem `type` identifiers (`src/Kyberware.Domain/Contracts/ProblemCodes.cs`) may be added, never
changed or removed.

## Licence of contributions

By contributing you agree that your contribution is licensed under the licence of the part of the
repository it changes:
- the GNU AGPL v3.0 only for the engine;
- the MIT licence for the SDKs in `sdk/` and the root `Package.swift`.
