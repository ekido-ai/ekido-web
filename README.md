<img src="https://raw.githubusercontent.com/ekido-ai/.github/main/profile/banner.svg" alt="Ekido: train on spare GPUs, pay only for what works" width="100%">

# ekido-web

**The Ekido website and app, with a personal-data remover that runs inside the browser.**

[![CI](https://github.com/ekido-ai/ekido-web/actions/workflows/ci.yml/badge.svg)](https://github.com/ekido-ai/ekido-web/actions/workflows/ci.yml)
![Licence](https://img.shields.io/badge/licence-all%20rights%20reserved-131E29)
![Language](https://img.shields.io/badge/language-TypeScript-FE5000)

Status: prototype. Payments run in Razorpay test mode and chain views read Base Sepolia (testnet). Contracts are unaudited.

## What it does

- Serves the public site, product docs, pricing, status, and policy pages for `https://ekido.xyz`.
- Provides customer flows for dataset preparation, training orders, job monitoring, recovery, quality checks, settlement, and verification.
- Provides provider onboarding (`/provide`, `/earnings`) and an in-browser personal-data remover built from Rust (`pii/`) into WebAssembly (`src/lib/pii/wasm/`).
- Displays `RECORDED` or `SAMPLE` badges on `/replay` data so simulated views are distinguished from live runs.

## How it fits in Ekido

```mermaid
flowchart LR
  web[ekido-web] --> platform[ekido-platform]
  platform --> coord[ekido-coordinator]
  workers[ekido-workers] <--> coord
  coord --> contracts[ekido-contracts]
  coord --> core[ekido-core]
  inference[ekido-inference] --> platform
  platform -.-> devices[ekido-devices]
  infra[ekido-infra] -.-> coord
  style web fill:#FE5000,stroke:#131E29,color:#FFFFFF
```

| Repository | Role |
| --- | --- |
| [ekido-core](https://github.com/ekido-ai/ekido-core) | Shared Python library, API specs, schemas, and experiment records |
| [ekido-platform](https://github.com/ekido-ai/ekido-platform) | Accounts, teams, API keys, quotes, and test-mode payments (Python) |
| [ekido-coordinator](https://github.com/ekido-ai/ekido-coordinator) | Job scheduling, recovery, checkpoints, and settlement (Python) |
| [ekido-workers](https://github.com/ekido-ai/ekido-workers) | Provider agent, training runtime, verifier, and provider kit (Python) |
| [ekido-contracts](https://github.com/ekido-ai/ekido-contracts) | Escrow, provider registry, and proof anchor contracts (Solidity) |
| [ekido-inference](https://github.com/ekido-ai/ekido-inference) | Model serving gateway (Rust) |
| [ekido-devices](https://github.com/ekido-ai/ekido-devices) | Small pieces of AI work on phones, and the Windows app; early stage (Rust, Kotlin) |
| [ekido-infra](https://github.com/ekido-ai/ekido-infra) | Deployment configs, end-to-end tests, and operations runbook |
| [.github](https://github.com/ekido-ai/.github) | Organisation profile |

## Quick start

Use Node.js 22. Copy `.env.example` to `.env.local` if you need custom `NEXT_PUBLIC_*` values (baked in at build time):

```bash
npm ci
npm run build
npx next start -p 3101
```

For local development with hot reload, run `npm run dev`. To run a local mock coordinator on `http://127.0.0.1:8787`, run `npm run mock`.

## Tests

Matches `.github/workflows/ci.yml`:

```bash
npx next typegen
npx tsc --noEmit
npm run lint
npx vitest run
npx next build
npm run e2e
```

For the Rust/WebAssembly PII remover (toolchain pinned in `pii/rust-toolchain.toml`, `wasm-bindgen-cli` `0.2.100`):

```bash
(cd pii && cargo test --locked)
sh pii/build.sh
```

CI verifies that `src/lib/pii/wasm/` matches a fresh build byte for byte.

## Layout

| Path | Contents |
| --- | --- |
| `src/app/` | Next.js App Router pages, fonts, and layouts |
| `src/components/` | Reusable UI components |
| `src/lib/` | API clients, chain helpers, event reducers, PII loader |
| `messages/` | Translation strings (`en.json`, `hi.json`) |
| `pii/` | Rust crate and build scripts for the in-browser PII remover |
| `e2e/` | Playwright browser tests |
| `replay/` | Mock coordinator and recorded/sample runs |
| `DESIGN.md` | Design system reference |

## Configuration

Client settings use `NEXT_PUBLIC_*` environment variables defined in `.env.example` and baked into the Next.js build. See [`pii/README.md`](pii/README.md) for PII detector details and [`qa/checklist.md`](qa/checklist.md) for manual checks.

## Contributing

Open a pull request using `.github/pull_request_template.md`. The Gate workflow checks pull request reports before merge.

Merging to `main` builds `ghcr.io/ekido-ai/ekido-web` and does not deploy to live. Promotions are managed in [ekido-infra](https://github.com/ekido-ai/ekido-infra).

## Licence

All rights reserved. See [`LICENSE`](LICENSE).
