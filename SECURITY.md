# Security policy

## Supported versions

Kyberware is in its release-candidate phase. Security fixes go into the newest release: the latest
`1.0.0-rc.*` until 1.0.0 ships, and the latest 1.x after that. Older release candidates are not patched;
upgrade instead.

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a security problem.**

Report it privately through GitHub's private vulnerability reporting:
<https://github.com/MAGORS-organisation/Kyberware/security/advisories/new>

Please include:

- the affected component (edge, control plane, admin console, Helm chart or Compose file, or one of
  the SDKs) and the version or commit;
- the configuration needed to reproduce it, if it differs from the shipped defaults;
- steps to reproduce, or a proof of concept, and the impact you expect;
- whether you want to be credited, and under which name.

We confirm receipt, keep you informed while we investigate, and agree a disclosure date with you
before anything is published. Fixes are released as a new version and described in a GitHub security
advisory and in [CHANGELOG.md](CHANGELOG.md).

## Scope

In scope: the code in this repository, the container images and the Helm chart built from it, and
the SDKs in `sdk/`.

Out of scope:

- findings that require a deployment to ignore the documented setup, for example running with
  `KYBERWARE_TLS=internal` on the internet, or publishing the database, Valkey or the metrics endpoint
  without authentication;
- denial of service by volume alone;
- vulnerabilities in third-party dependencies that do not affect Kyberware's use of them. Report those
  upstream.

## Good faith

We will not pursue anyone who acts in good faith under this policy:

- test only against your own installation;
- do not access, change or delete other people's data;
- give us reasonable time to fix the problem before you disclose it.
