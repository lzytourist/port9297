# CloudLab Console

A local web console for [AWS Emulator](https://github.com/aws/aws-emulator) that looks and works like the AWS Management Console. It is meant for people learning AWS: practice for free, with no AWS account.

> Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.

Status: phase 0 (project setup). See [docs/PLAN.md](docs/PLAN.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- Node.js 22
- [AWS Emulator](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html) installed (`aws-emulator -v`)
- AWS CLI v2 (used by the generic API console, phase 2)

## Run

```bash
npm install
npm run dev     # http://127.0.0.1:3000 (bound to this machine only)
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server on 127.0.0.1:3000 |
| `npm run build` / `npm start` | Production build and server (also on 127.0.0.1) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run test:integration` | Tests against a real emulator the test starts (phase 1) |

## Credits

UI built with the [Cloudscape Design System](https://cloudscape.design/) (Apache 2.0).
