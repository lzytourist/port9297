# Architecture

Working name: **CloudLab Console** (to be confirmed).
A local web console for [AWS Emulator](https://github.com/aws/aws-emulator) that looks and works like the AWS Management Console, so people learning AWS can practice for free, without an AWS account.

## 1. Constraints from AWS Emulator

These were checked against AWS Emulator v1.0.961 and its user guide. They decide most of the design.

| Fact | Consequence |
|---|---|
| HTTPS only, self-signed CA regenerated on every start (`~/.aws/emulator/<port>/ca.pem`) | Browsers can't call it directly; a server-side component must trust the per-run CA |
| SigV4 auth on by default; keys regenerated each start (`emulator_credentials`) | Keys must be re-read whenever the emulator restarts; they must never reach the browser |
| One port serves every service; default `127.0.0.1:9297`; only control route is `GET /__admin/health` | No "list all resources" or "reset" API: inventory = per-service List/Describe calls; reset = restart |
| State is in memory only and is lost on stop | Snapshot export/import is our job (phase 3) |
| Account `000000000000`; any region accepted but nothing isolated per region | Region selector is cosmetic; the UI must say so |
| IAM and resource policies are never evaluated | Learners never see `AccessDenied`; the IAM page must explain this |
| Unimplemented operations return HTTP 501 `NotImplemented` | The UI shows a clear "not supported by the emulator" state, not a generic error |
| Use `127.0.0.1`, not `localhost` (S3 virtual-host style breaks) | Endpoint is always `https://127.0.0.1:<port>`; S3 uses path-style |

## 2. High-level view

```
┌──────────────────────────── Browser ────────────────────────────┐
│  Next.js client pages built with Cloudscape components          │
│  (top nav, services menu, region picker, tables, wizards,       │
│   "Show CLI / SDK" panel, API call log split panel)             │
└───────────────▲──────────────────────────────┬──────────────────┘
                │ JSON over HTTP (same origin) │
┌───────────────┴──────────────────────────────▼──────────────────┐
│  Next.js server (App Router route handlers), bound 127.0.0.1    │
│                                                                 │
│  ┌──────────────┐  ┌───────────────┐  ┌───────────────────────┐ │
│  │ Instance     │  │ Service layer │  │ Generic API console   │ │
│  │ manager      │  │ (AWS SDK v3)  │  │ (botocore models +    │ │
│  │ discover /   │  │ S3, Lambda,   │  │  `aws` CLI via        │ │
│  │ start / stop │  │ DynamoDB, ... │  │  execFile)            │ │
│  └──────┬───────┘  └──────┬────────┘  └──────────┬────────────┘ │
│         │        ┌────────▼──────────┐           │              │
│         │        │ Call recorder     │◄──────────┘              │
│         │        │ (ring buffer, CLI │                          │
│         │        │  + SDK snippets)  │                          │
│         │        └───────────────────┘                          │
└─────────┼─────────────────┬─────────────────────────────────────┘
          │ spawn / kill    │ HTTPS + SigV4 (per-run CA and keys)
┌─────────▼─────────────────▼─────────────────────────────────────┐
│  aws-emulator process(es)  https://127.0.0.1:<port>             │
│  files: ~/.aws/emulator/<port>/{emulator_credentials,config,    │
│         ca.pem,truststore.p12}                                  │
└─────────────────────────────────────────────────────────────────┘
```

## 3. Components

### 3.1 Instance manager (`src/server/emulator/`)
- **Discovery:** scans `$EMULATOR_HOME` (default `~/.aws/emulator`) for numeric port folders that contain `emulator_credentials` and `ca.pem`, then checks each one with `GET /__admin/health`. Folders whose health check fails are listed as "stale" (left behind by a crash).
- **Start:** `execFile('aws-emulator', ['-p', port, '--telemetry', 'off'])`. Reads the JSON startup line `"emulator server information"` to confirm `endpoint_url`. Tracks the PID in memory.
- **Stop:** sends SIGTERM only to processes this app started. It never kills an instance it didn't start.
- **Active instance:** the browser picks one, and it is sent as the `x-emulator-port` header on each request. The server checks it against the discovered list.

### 3.2 Connection and clients (`src/server/aws/`)
- `getConnection(port)` returns `{ endpoint, region, credentials, httpsAgent }`, built from the files on disk and cached by **port + mtime of `emulator_credentials`**. When the emulator restarts, the files change, and new clients and a new agent are built.
- Every SDK v3 client gets `endpoint: https://127.0.0.1:<port>`, the emulator credentials, and `requestHandler: { httpsAgent: new https.Agent({ ca }) }`. S3 also gets `forcePathStyle: true`.
- Clients are created through one factory (`createClient(ServiceClient, port)`), so the recorder middleware is attached everywhere.

### 3.3 Service layer (`src/server/services/<service>.ts`)
- Small typed functions per service (for example `listBuckets`, `listObjects(bucket, prefix)`, `invokeFunction(name, payload)`).
- Route handlers under `src/app/api/<service>/...` call these functions and return JSON. Errors are mapped to `{ code, message, httpStatus, notImplemented }`.
- Binary data: S3 upload uses multipart `FormData` in route handlers; download streams the `GetObject` body to the response.

### 3.4 Call recorder (`src/server/recorder/`)
- SDK middleware (`finalizeRequest` + response step) records service, operation, input (secrets redacted), output summary, status, duration and request ID.
- Records are kept in an in-memory ring buffer (for example the last 500), exposed at `GET /api/calls` (polling, or SSE later).
- **Snippet generator:** turns `(service, operation, input)` into:
  - an AWS CLI command (`aws s3api put-object --bucket … --key …`), using botocore model names (`xform_name` port: `ListObjectsV2` → `list-objects-v2`), with `--cli-input-json` as the fallback for nested input;
  - an SDK v3 JavaScript snippet and a boto3 snippet.
- Each UI action shows its matching snippet in a "Show CLI / SDK" panel. This is the main teaching feature.

### 3.5 Generic API console (`src/server/catalog/`)
- **Model catalog:** finds `awscli/botocore/data` next to the installed `aws` binary (overridable with `BOTOCORE_DATA_DIR`) and loads `service-2.json` lazily. It exposes services, operations, docs and input shapes.
- **Form generation:** the client renders a form, or a JSON editor with a generated skeleton, from the input shape.
- **Execution:** `execFile('aws', [svc, op, '--cli-input-json', json, '--output', 'json', '--no-cli-pager'], { env })`. The env points `AWS_ENDPOINT_URL`, `AWS_SHARED_CREDENTIALS_FILE`, `AWS_CONFIG_FILE` and `AWS_CA_BUNDLE` at the active instance and unsets `AWS_PROFILE` and the key variables. Service and operation names must exist in the catalog; no shell is used. There is a 60 s timeout.

### 3.6 Frontend (`src/app/`, `src/components/`)
- Cloudscape `AppLayout` + `TopNavigation` + `SideNavigation` + `BreadcrumbGroup` + `SplitPanel` (API call log) + `Flashbar` (notifications).
- Pages follow the console's information architecture: **list page → detail page with tabs → create wizard**. The UI copies the console's structure and terms, but not its text or screenshots.
- Data fetching: `fetch` wrappers in `src/lib/api.ts` with SWR-style caching (`swr`), so lists refresh after changes.
- Global: active instance picker, region picker (cosmetic, with a notice), theme (light/dark), "Learning mode" toggle (shows explanations and snippets inline).

### 3.7 Labs and snapshots (phase 3)
- **Labs:** Markdown steps plus checker functions (for example "bucket `uploads` exists and has a notification to Lambda `resize`"), run on the server through the service layer.
- **Snapshots:** export supported resources (S3 buckets and objects, DynamoDB tables and items, SQS queues, SNS topics, SSM parameters, secrets, Lambda code) to a JSON or zip file, and replay it into a fresh emulator.

## 4. Directory layout (planned)

```
docs/                  PLAN.md, ARCHITECTURE.md
src/
  app/
    (console)/         layout.tsx (AppLayout shell)
      page.tsx         Console home (instances + resource overview)
      s3/ lambda/ dynamodb/ iam/ logs/ ...   service pages
      api-console/     generic API console
    api/
      instances/       discovery, start, stop
      s3/ lambda/ ...  service route handlers
      calls/           API call log
      catalog/ invoke/ generic console
  components/          shared Cloudscape-based building blocks
  lib/                 client fetch helpers, types
  server/
    emulator/          discovery, process manager
    aws/               connection + client factory
    services/          per-service functions
    recorder/          middleware, ring buffer, snippet generator
    catalog/           botocore model loader, CLI runner
tests/                 vitest unit + integration
```

## 5. Security

- The Next.js server binds to `127.0.0.1` only (`next dev -H 127.0.0.1`). It is a single-user local tool with no login.
- Emulator keys and certificate stay on the server and are never sent to the browser. Secret values are redacted in the call log unless the learner reveals them.
- Mutating routes check that `Origin`/`Host` are local, so other web pages can't drive the console (the same risk the emulator's SigV4 protects against).
- Child processes are started with `execFile` and argument arrays only. Names are checked against the catalog; ports are checked as integers.
- Telemetry is off (`--telemetry off`) for instances the app starts.

## 6. Branding and licensing

- UI components: Cloudscape Design System, Apache 2.0. Keep its LICENSE and NOTICE.
- No AWS logos, no "AWS"/"Amazon" in the product name, no AWS Architecture Icons (their stated use is diagrams), and no copied console text or screenshots.
- Service names (S3, Lambda, …) are used only to describe what the tool works with.
- Footer and README disclaimer: *"Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates."*

## 7. Testing

- **Unit (Vitest):** snippet generator (name conversion, quoting), model catalog parsing, error mapping, discovery parsing.
- **Integration:** the test setup starts `aws-emulator -p 0 --telemetry off`, reads the port from the startup log, and runs the service layer against it. The emulator is stopped afterwards.
- **E2E (later):** Playwright smoke test per service page.

## 8. Tech choices

| Area | Choice |
|---|---|
| Runtime | Node 22 |
| Framework | Next.js (App Router), TypeScript |
| UI | `@cloudscape-design/components`, `global-styles`, `collection-hooks` (listed in `transpilePackages`) |
| AWS access | AWS SDK for JavaScript v3 (one client package per curated service) |
| Generic console | Installed AWS CLI v2 + its bundled botocore models |
| Data fetching | SWR |
| Tests | Vitest, later Playwright |
