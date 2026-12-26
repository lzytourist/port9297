# Plan

Goal: a local console for AWS Emulator that looks and works like the AWS Management Console, so people learning AWS get familiar with it for free. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design.

## Decisions
- Product name: **Port9297** (`port9297`, after AWS Emulator's default port `127.0.0.1:9297`). Does not include "AWS" or "Amazon".
- License: **Apache-2.0** (matching Cloudscape Design System and AWS SDK for JavaScript v3).

## Phase 0: Setup
1. Remove the leftovers from the interrupted first attempt (`node_modules`, `package.json`, `package-lock.json`). Keep or redo `.git`.
2. Create the Next.js app (App Router, TypeScript, ESLint) in this folder. Add Cloudscape (`components`, `global-styles`, `collection-hooks`) to `transpilePackages`.
3. Add Vitest, a `.gitignore`, and a README with the disclaimer.
4. Scripts: `dev` (bound to 127.0.0.1), `build`, `start`, `test`, `test:integration`.

Done when: `npm run dev` shows an empty Cloudscape `AppLayout` page.

## Phase 1: Console shell and core services
1. **Connection layer:** discovery of `~/.aws/emulator/<port>/`, health checks, a client factory with the per-run CA and keys, rebuilt when the emulator restarts.
2. **Instance manager:** list, start (`--telemetry off`) and stop instances this app started. Instance picker in the top nav.
3. **Console shell:** top nav, services menu (grouped like the console), breadcrumbs, region picker with a "regions aren't isolated" notice, light/dark theme, flash notifications, footer disclaimer.
4. **Call recorder:** SDK middleware, ring buffer, `GET /api/calls`, and an API call log in a split panel.
5. **Snippet generator:** CLI, SDK v3 and boto3 snippets for every recorded call. "Show CLI / SDK" panel on every action.
6. **Service pages:**
   - **S3:** buckets list, create and delete bucket, object browser with folders, upload, download, delete, object properties.
   - **Lambda:** functions list, create from a zip upload or an inline Node/Python editor, test invoke with an event JSON, configuration view, delete.
   - **DynamoDB:** tables list, create table wizard (keys, billing mode), explore items (scan or query, paging), create, edit and delete items.
   - **IAM:** users, roles and policies (list, create, delete, attach), with a notice that the emulator never enforces policies.
   - **CloudWatch Logs:** log groups → log streams → events, with refresh. Shows Lambda logs if the emulator writes them.
7. **Console home:** instance health plus a count of resources per service.
8. **Error handling:** `NotImplemented` shown as "Not supported by the emulator yet"; validation errors shown inline.

Done when: a learner can create a bucket, upload a file, create and invoke a Lambda, store an item in DynamoDB and read logs, all from the UI, and see the CLI command for each step.

## Phase 2: More services and the generic console
1. SQS (queues, send, poll, purge, dead-letter settings), SNS (topics, subscriptions, publish), Secrets Manager, SSM Parameter Store, API Gateway (HTTP APIs), EventBridge, Step Functions (if they work well enough in the emulator; check first).
2. **Generic API console:** browse every service in the botocore models, read operation docs, fill a generated form or JSON skeleton, run it, and see the response and CLI equivalent.
3. **Support matrix page:** which services and operations the UI covers, and what the emulator returned `NotImplemented` for.

## Phase 3: Learning features
1. **Snapshots:** export and import the emulator's state (since it is lost on stop). "Reset" = restart the emulator and optionally reload a snapshot.
2. **Guided labs:** step-by-step exercises with automatic checks (for example "static website on S3", "serverless API: API Gateway → Lambda → DynamoDB", "fan-out with SNS and SQS").
3. **Learning mode:** short explanations next to key fields (what an ARN is, what billing mode means), linking to the official AWS docs.

## Quality, every phase
- Unit tests for pure logic; integration tests against an emulator started on a free port.
- No emulator keys in the browser; local-only binding; `execFile` only.
- Branding rules in ARCHITECTURE.md section 6.

## Risks
- Emulator gaps, especially data-plane features: check each feature against the emulator before building its UI.
- Emulator file layout or CLI flags may change between releases: keep them in the connection layer only.
- Cloudscape and the Next.js App Router: components need `"use client"`; layout shell is client-side.
