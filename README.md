# Port9297

**Port9297** is a local web console for [AWS Emulator](https://github.com/aws/aws-emulator) — named after the emulator's default endpoint (`https://127.0.0.1:9297`).

Built with the [Cloudscape Design System](https://cloudscape.design/), it mirrors real cloud console workflows so developers and students can build, inspect, and learn locally for free — with **no cloud account, no credentials setup, no internet connection, and zero cloud costs**.

> **Disclaimer:** Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.

---

## Highlights

- **35 Curated Service Consoles** — Create, browse, test, and manage resources through familiar list views, detail tabs, and creation wizards.
- **Generic API Console & Support Matrix (`/api-console`)** — Browse 400+ AWS services from local botocore models, inspect operation docs & generated JSON skeletons, invoke operations live via AWS SDK v3 or AWS CLI v2 (`execFile`), and track `501 NotImplemented` responses.
- **State Snapshots & 1-Click Emulator Reset (`/snapshots`)** — Export and replay in-memory emulator state (IAM, S3 buckets/objects, DynamoDB tables/items, SSM, Secrets Manager, SQS, SNS, Lambda code ZIPs, EventBridge, Route 53) as portable JSON bundles, or reset a managed emulator in one click.
- **Guided Labs with Live Verification (`/labs`)** — Five hands-on AWS architecture labs with inline concept notes, CLI hints, and automatic live verification checks against your running emulator.
- **Live API Call Log & Code Generator** — Every action in the UI records the underlying SDK calls in a bottom/side split panel and generates ready-to-run **AWS CLI**, **JavaScript (AWS SDK v3)**, and **Python (`boto3`)** snippets alongside redacted request/response JSON.
- **Built-in Emulator Manager** — Automatically discovers running `aws-emulator` instances in `~/.aws/emulator/<port>/`, lets you switch between isolated instances in one click, or starts and stops managed instances (`--telemetry off`) directly from the browser.
- **Zero Browser Credential Exposure** — `aws-emulator` regenerates a self-signed CA (`ca.pem`) and SigV4 keys on every run. Port9297 keeps certificates and keys strictly on the local Next.js server (`127.0.0.1`) and never sends them to the browser.
- **Light & Dark Mode** — Full Cloudscape light and dark theme support.
- **Transparent Emulator Feedback** — Operations that return HTTP `501 NotImplemented` from `aws-emulator` are surfaced clearly as unsupported rather than generic failures.

---

## Screenshots

![CloudWatch dashboard with metric, text, pie and alarm status widgets](docs/screenshots/cloudwatch-dashboard.png)

| | |
|---|---|
| ![Console home with the connected emulator and resource counts](docs/screenshots/home.png) | ![Every action's SDK call, with ready-to-run AWS CLI, JavaScript and Python code](docs/screenshots/api-call-log.png) |
| **Console home** — the connected emulator and what's in it | **API calls panel** — every SDK call, with CLI, JavaScript and Python code |
| ![All metrics with graphed metrics and a math expression](docs/screenshots/cloudwatch-metrics.png) | ![A metric alarm in ALARM with its threshold line](docs/screenshots/cloudwatch-alarm.png) |
| **CloudWatch metrics** — browse, graph and add math expressions | **CloudWatch alarm** — alarms really evaluate in the emulator |
| ![The create alarm wizard](docs/screenshots/cloudwatch-alarm-wizard.png) | ![DynamoDB Explore items with scan results](docs/screenshots/dynamodb-items.png) |
| **Alarm wizard** — the console's four steps | **DynamoDB** — scan, query and edit items |
| ![EC2 instances list](docs/screenshots/ec2-instances.png) | ![Lambda function page with the code editor](docs/screenshots/lambda-function.png) |
| **EC2** — launch and manage instances | **Lambda** — edit code, test and configure functions |

![The same dashboard in dark mode](docs/screenshots/dark-mode.png)

---

## Supported Services

| Category | Service | What You Can Do |
|---|---|---|
| **Storage** | **S3** | Create/delete buckets, browse objects and folder prefixes, upload/download/copy/delete objects, inspect object properties and versions |
| **Compute** | **EC2** | Launch, start, stop, reboot, and terminate instances; manage launch templates and versions, AMIs, security groups and their rules, and key pairs |
| | **EC2 Auto Scaling** | Create Auto Scaling groups from launch templates, attach target groups, configure target tracking and simple scaling policies with live CloudWatch alarms, run instance refreshes, and monitor scaling activities and metrics |
| | **Lambda** | Manage functions and layers, author/edit code or upload ZIP packages, configure runtime/env/settings, run test invocations with saved events, manage versions |
| **Containers** | **Amazon ECR** | Create private repositories, view Docker push commands, push sample OCI images directly from the UI (via real layer upload & manifest APIs), inspect/delete tags and digests, configure tag mutability, scan-on-push, lifecycle policies, and repository policies |
| | **Amazon ECS** | Create Fargate clusters with Container Insights metrics, register versioned task definitions with automatic `ecsTaskExecutionRole` and CloudWatch Logs setup, deploy and update Fargate services attached to ALB IP target groups with live ENI task registration, run/stop standalone tasks, and inspect deployments & events |
| **Networking & Content Delivery** | **Elastic Load Balancing (ALB & NLB)** | Create Application and Network Load Balancers with real local HTTP listeners, configure path/host/method routing rules (forward, fixed response, redirect), register EC2/IP/Lambda targets with health checks, test live ALB HTTP endpoints directly from the UI, and view CloudWatch metrics |
| | **VPC** | Create VPCs (with the "VPC and more" option), subnets, route tables, internet and NAT gateways, and Elastic IPs |
| | **Route 53** | Create public and VPC-associated private hosted zones, manage DNS record sets (Simple, Weighted, Latency, Failover, Multivalue, and Alias records pointing to ALBs/NLBs/CloudFront/S3), run live `TestDNSAnswer` resolution checks, and monitor HTTP/HTTPS/TCP endpoints with regional Health Checks and `AWS/Route53` metrics |
| | **CloudFront** | Create CDN distributions fronting S3 buckets (with automatic SigV4 Origin Access Control & S3 bucket policies), ALBs, or custom HTTP origins; test live local HTTP edge endpoints (`127.0.0.1:<port>`) with `X-Cache` inspection; write, test, and publish `cloudfront-js-2.0` CloudFront Functions; configure custom SPA error responses, invalidations, ACM certificates, and `AWS/CloudFront` metrics |
| **Database** | **Aurora & RDS** | Create and manage Aurora PostgreSQL/MySQL clusters (Serverless v2 and provisioned) and standalone PostgreSQL/MySQL/MariaDB DB instances; run live SQL queries in Query Editor via RDS Data API; manage snapshots & restores, DB subnet groups, parameter groups, engine logs, events, and CloudWatch metrics |
| | **DynamoDB** | Create/configure tables, scan & query items, create/edit/delete items, run PartiQL queries, manage backups, and run S3 imports/exports |
| | **ElastiCache** | Create Valkey, Redis OSS, Serverless, and Memcached caches; execute live RESP2 commands directly against local Primary and Reader Replica TCP endpoints in the built-in Command Runner; manage snapshots, subnet groups, parameter groups, and events |
| **Analytics** | **Amazon Athena** | Run live interactive SQL queries (`SELECT`, `GROUP BY`, `JOIN`, `CREATE DATABASE`, `CREATE VIEW`) directly over S3 CSV & JSON datasets cataloged in AWS Glue; seed a demo data lake in one click; inspect query results & S3 `.csv` outputs; manage workgroups, saved queries, prepared statements, and query history |
| | **AWS Glue** | Manage Data Catalog databases, external S3 tables (CSV, TSV, JSON, Parquet presets), and table partitions; provision & run S3 Crawlers and Spark/Python ETL Jobs with automatic `glue.amazonaws.com` IAM role setup |
| | **Kinesis Data Streams** | Create on-demand or provisioned data streams, publish single or demo batch records, inspect shard records in Data Viewer (`TRIM_HORIZON`, `LATEST`, sequence, timestamp), reshard, adjust retention & KMS encryption, toggle enhanced shard metrics, register Enhanced Fan-Out consumers, and edit resource policies |
| | **Amazon Data Firehose** | Create Direct PUT or Kinesis-sourced delivery streams to Amazon S3 with optional live AWS Lambda record transformation, compression (`GZIP`/`ZIP`/`Snappy`), automatic IAM service role setup, demo record testing, live delivered S3 object browsing, and CloudWatch metrics |
| **Security, Identity & Compliance** | **IAM** | Manage user groups, users, access keys/credentials, roles, and policies *(with clear notices that the emulator does not enforce IAM policies)* |
| | **KMS** | Browse AWS managed keys, create and manage customer managed keys, aliases, key rotation, and policies |
| | **Secrets Manager** | Create, inspect, rotate/update, delete, and restore secrets |
| | **Certificate Manager (ACM)** | Request DNS-validated public TLS certificates with 1-click Route 53 CNAME validation (automatically issued by `aws-emulator`), import PEM certificates (or generate local self-signed RSA-2048 PEMs in one click), inspect certificate PEMs, and attach certificates to CloudFront |
| | **Cognito** | Create user pools with app clients, users, groups, resource servers and hosted UI domains; sign in live and inspect the real JWT claims `aws-emulator` issues (with API Gateway JWT authorizer values); create identity pools with auto-created IAM roles and fetch guest or authenticated AWS credentials |
| **Application Integration** | **API Gateway** | Create and configure HTTP APIs (v2), routes, integrations, stages, and deployments |
| | **Step Functions** | Create state machines, inspect definitions, start executions, and review execution history |
| | **SNS** | Create topics, manage subscriptions, and publish messages |
| | **SQS** | Create standard/FIFO queues, configure dead-letter queues, send, poll, and purge messages |
| | **EventBridge** | Manage event buses, rules, targets, event archives, and replays |
| | **EventBridge Scheduler** | Create schedule groups and one-time (`at()`), rate-based, and cron schedules with timezone support, flexible time windows, DLQs, and live payload delivery to SQS, SNS, Lambda, Step Functions, and EventBridge |
| | **EventBridge Pipes** | Build live point-to-point integrations from SQS queues, Kinesis streams, and DynamoDB streams to targets with event filtering, live AWS Lambda enrichment, Start/Stop lifecycle controls, and cross-console resource links |
| **Customer Engagement** | **Simple Email Service (SES)** | Exit the sandbox in one click, verify domains with 1-click Route 53 Easy DKIM CNAME publishing, create and live-render email templates (MIME output), configure configuration sets with SNS/EventBridge/Firehose event destinations, send formatted or templated test emails, and manage suppression lists and contact lists |
| **Management & Governance** | **CloudFormation** | Provision and update stacks from YAML/JSON templates (starter templates, inline editor, file upload, or S3 URL); inspect events, outputs, parameters, templates, and resources with direct cross-console links; preview and execute Change Sets; run property-level Drift Detection; manage stack policies, termination protection, and cross-stack Exports |
| | **CloudWatch** | Browse and graph metrics (math, Metrics Insights queries, anomaly detection bands); create metric, composite, and log alarms that really change state; mute rules; dashboards with drag-and-resize widgets; metric streams; Contributor Insights rules |
| | **CloudWatch Logs** | Browse log groups, log streams, and events; run Logs Insights queries and stream events with Live Tail |
| | **SSM Parameter Store** | Create, filter, inspect, update, and delete `String`, `StringList`, and `SecureString` parameters |
| | **CloudTrail** | Browse and filter live API management events via `LookupEvents` Event History, create trails with automatic S3 bucket policies, inspect and decompress delivered `.json.gz` trail logs from S3, and manage CloudTrail Lake event data stores |
| | **AWS Config** | Enable the Config recorder and delivery channel in one click, inspect live discovered resource inventory & JSON snapshots, evaluate AWS Managed (`S3_BUCKET_VERSIONING_ENABLED`, `S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED`, `REQUIRED_TAGS`) and custom Lambda compliance rules, and run live `SelectResourceConfig` SQL queries |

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
