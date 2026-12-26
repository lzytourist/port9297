# Port9297

**Port9297** is a local web console for [AWS Emulator](https://github.com/aws/aws-emulator) — named after the emulator's default endpoint (`https://127.0.0.1:9297`).

Built with the [Cloudscape Design System](https://cloudscape.design/), it mirrors real cloud console workflows so developers and students can build, inspect, and learn locally for free — with **no cloud account, no credentials setup, no internet connection, and zero cloud costs**.

> **Disclaimer:** Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.

---

## Highlights

- **13 Curated Service Consoles** — Create, browse, test, and manage resources through familiar list views, detail tabs, and creation wizards.
- **Live API Call Log & Code Generator** — Every action in the UI records the underlying SDK calls in a bottom/side split panel and generates ready-to-run **AWS CLI**, **JavaScript (AWS SDK v3)**, and **Python (`boto3`)** snippets alongside redacted request/response JSON.
- **Built-in Emulator Manager** — Automatically discovers running `aws-emulator` instances in `~/.aws/emulator/<port>/`, lets you switch between isolated instances in one click, or starts and stops managed instances (`--telemetry off`) directly from the browser.
- **Zero Browser Credential Exposure** — `aws-emulator` regenerates a self-signed CA (`ca.pem`) and SigV4 keys on every run. Port9297 keeps certificates and keys strictly on the local Next.js server (`127.0.0.1`) and never sends them to the browser.
- **Light & Dark Mode** — Full Cloudscape light and dark theme support.
- **Transparent Emulator Feedback** — Operations that return HTTP `501 NotImplemented` from `aws-emulator` are surfaced clearly as unsupported rather than generic failures.

---

## Supported Services

| Category | Service | What You Can Do |
|---|---|---|
| **Storage** | **S3** | Create/delete buckets, browse objects and folder prefixes, upload/download/copy/delete objects, inspect object properties and versions |
| **Compute** | **Lambda** | Manage functions and layers, author/edit code or upload ZIP packages, configure runtime/env/settings, run test invocations with saved events, manage versions |
| **Database** | **DynamoDB** | Create/configure tables, scan & query items, create/edit/delete items, run PartiQL queries, manage backups, and run S3 imports/exports |
| **Security, Identity & Compliance** | **IAM** | Manage user groups, users, access keys/credentials, roles, and policies *(with clear notices that the emulator does not enforce IAM policies)* |
| | **KMS** | Browse AWS managed keys, create and manage customer managed keys, aliases, key rotation, and policies |
| | **Secrets Manager** | Create, inspect, rotate/update, delete, and restore secrets |
| **Application Integration** | **API Gateway** | Create and configure HTTP APIs (v2), routes, integrations, stages, and deployments |
| | **Step Functions** | Create state machines, inspect definitions, start executions, and review execution history |
| | **SNS** | Create topics, manage subscriptions, and publish messages |
| | **SQS** | Create standard/FIFO queues, configure dead-letter queues, send, poll, and purge messages |
| | **EventBridge** | Manage event buses, rules, targets, event archives, and replays |
| **Management & Governance** | **CloudWatch Logs** | Browse log groups, log streams, and events; run Logs Insights queries and stream events with Live Tail |
| | **SSM Parameter Store** | Create, filter, inspect, update, and delete `String`, `StringList`, and `SecureString` parameters |

---

## Quick Start

### Prerequisites

1. **Node.js 22+** (`node -v`)
2. **[AWS Emulator](https://github.com/aws/aws-emulator)** installed and available on your `PATH` (`aws-emulator -v`)

### Install & Run

```bash
git clone https://github.com/<your-username>/port9297.git
cd port9297
npm install
npm run dev
```

Open **[http://127.0.0.1:3000](http://127.0.0.1:3000)** in your browser:

- If you already started `aws-emulator` in a terminal (default port `9297`), **Port9297** discovers and connects to it automatically.
- Otherwise, open **Manage emulators** from the top navigation bar (or warning banner) and click **Start emulator**.

---

## Configuration

Port9297 works out of the box with default `aws-emulator` paths. You can customize discovery and execution with environment variables:

| Variable | Default | Description |
|---|---|---|
| `EMULATOR_HOME` | `~/.aws/emulator` | Directory where `aws-emulator` writes per-port credentials and `ca.pem` |
| `AWS_EMULATOR_BIN` | `aws-emulator` | Path or binary name used when starting an emulator from the UI |

### NPM Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server bound to `127.0.0.1:3000` |
| `npm run build` | Create an optimized production build |
| `npm start` | Run the production server bound to `127.0.0.1:3000` |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Generate Next.js route types and run TypeScript (`tsc --noEmit`) |
| `npm test` | Run unit tests (Vitest) |
| `npm run test:integration` | Run integration tests against an isolated `aws-emulator` process |

---

## How It Works & Security

```text
Browser (Cloudscape UI + Call Log Split Panel)
   │  Same-origin JSON / streams over http://127.0.0.1:3000
   ▼
Next.js App Router Route Handlers (bound to 127.0.0.1 only)
   │  AWS SDK v3 + Call Recorder Middleware
   │  HTTPS + SigV4 using ~/.aws/emulator/<port>/{ca.pem, emulator_credentials}
   ▼
aws-emulator process(es) (https://127.0.0.1:9297, ...)
```

- **Local-only binding:** Both `npm run dev` and `npm start` bind strictly to `127.0.0.1`. Port9297 is a single-user local development tool and must not be exposed on untrusted networks.
- **Cross-origin protection:** All API routes verify `Sec-Fetch-Site` and `Origin`/`Host` headers so external websites cannot drive your local console.
- **Safe process spawning:** Managed emulator processes are spawned with `child_process` argument arrays (no shell interpolation) and `--telemetry off`, and only instances started by Port9297 can be stopped from the UI.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PLAN.md](docs/PLAN.md) for deeper design notes and roadmap details.

---

## Known AWS Emulator Behavior

Because Port9297 talks directly to `aws-emulator`, its behavior reflects how the emulator works:

- **Ephemeral in-memory state:** Stopping or restarting an emulator instance wipes all resources in that instance.
- **Cosmetic regions:** The emulator accepts any region name, but resources are shared across regions within an instance.
- **No IAM enforcement:** You can create and attach IAM users, roles, and policies to practice workflows, but `aws-emulator` does not evaluate them for `AccessDenied`.
- **Control-plane focus:** Unimplemented operations return HTTP `501 NotImplemented`.

---

## License & Credits

Licensed under the **Apache License, Version 2.0** — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

- UI built with [Cloudscape Design System](https://cloudscape.design/) (Apache-2.0).
- Designed for [AWS Emulator](https://github.com/aws/aws-emulator) (CC0-1.0).
