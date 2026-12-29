import "server-only";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { snippetsFor, xformName, type Snippets } from "@/lib/snippets";
import { getClient, NoEmulatorError } from "@/server/aws/clients";
import {
  BOTOCORE_TO_SERVICE_ID,
  cliServiceNameFor,
  findAwsCliBinary,
  getCatalogOperation,
  SDK_CLIENT_LOADERS,
} from "@/server/catalog/catalog";
import { endpointFor, instanceDir } from "@/server/emulator/config";
import { readInstanceFiles } from "@/server/emulator/files";
import { HttpError } from "@/server/http";
import { recordCall, sanitize } from "@/server/recorder/recorder";

const execFileAsync = promisify(execFile);

type Target = { port: number; region: string };

export interface CatalogInvokeResult {
  ok: boolean;
  engine: "sdk-v3" | "aws-cli";
  notImplemented: boolean;
  httpStatus?: number;
  durationMs: number;
  output?: unknown;
  errorCode?: string;
  errorMessage?: string;
  snippets: Snippets;
}

export async function invokeCatalogOperation(
  t: Target,
  input: { service: string; operation: string; payload: Record<string, unknown> },
): Promise<CatalogInvokeResult> {
  const service = input.service.trim().toLowerCase();
  const operation = input.operation.trim();
  const payload = input.payload ?? {};

  // Strictly validate service & operation against catalog before any execution.
  await getCatalogOperation(service, operation);

  const snippetService = service === "stepfunctions" ? "states" : service === "config" ? "configservice" : service;
  const snippets = snippetsFor(snippetService, operation, payload);

  // Path A: In-process AWS SDK v3 for the 37 installed service clients (fast, native call recorder)
  const serviceId = BOTOCORE_TO_SERVICE_ID[service];
  if (serviceId) {
    const mod = await SDK_CLIENT_LOADERS[serviceId]();
    const CommandCtor = mod[`${operation}Command`] as (new (arg: Record<string, unknown>) => unknown) | undefined;
    if (typeof CommandCtor === "function") {
      const client = (await getClient(serviceId, t.port, t.region)) as unknown as {
        send: (cmd: unknown) => Promise<unknown>;
      };
      const started = performance.now();
      try {
        const res = await client.send(new CommandCtor(payload));
        const meta = (res as { $metadata?: { httpStatusCode?: number } })?.$metadata;
        return {
          ok: true,
          engine: "sdk-v3",
          notImplemented: false,
          httpStatus: meta?.httpStatusCode ?? 200,
          durationMs: Math.round(performance.now() - started),
          output: sanitize(res),
          snippets,
        };
      } catch (err) {
        const e = err as {
          name?: string;
          message?: string;
          $metadata?: { httpStatusCode?: number };
        };
        const httpStatus = e.$metadata?.httpStatusCode;
        const code = e.name ?? "Error";
        const notImplemented = httpStatus === 501 || /NotImplemented/i.test(code) || /not implemented/i.test(e.message ?? "");
        return {
          ok: false,
          engine: "sdk-v3",
          notImplemented,
          httpStatus,
          durationMs: Math.round(performance.now() - started),
          errorCode: code,
          errorMessage: e.message ?? "Operation failed.",
          snippets,
        };
      }
    }
  }

  // Path B: Safe AWS CLI v2 `execFile` for the remaining 375+ botocore services (no shell!)
  const awsBin = findAwsCliBinary();
  if (!awsBin) {
    throw new HttpError(
      400,
      "AwsCliNotInstalled",
      `Service "${service}" is not one of the bundled SDK v3 clients and the "aws" CLI binary was not found on PATH.`,
    );
  }
  const files = await readInstanceFiles(t.port);
  if (!files) throw new NoEmulatorError(`No emulator is running on port ${t.port}.`);

  const dir = instanceDir(t.port);
  const cliService = cliServiceNameFor(service);
  const cliOp = xformName(operation);
  const args = [cliService, cliOp];
  if (Object.keys(payload).length > 0) {
    args.push("--cli-input-json", JSON.stringify(payload));
  }
  args.push("--region", t.region, "--output", "json", "--no-cli-pager");

  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    AWS_ENDPOINT_URL: endpointFor(t.port),
    AWS_CA_BUNDLE: path.join(dir, "ca.pem"),
    AWS_SHARED_CREDENTIALS_FILE: path.join(dir, "emulator_credentials"),
    AWS_CONFIG_FILE: path.join(dir, "config"),
    AWS_EC2_METADATA_DISABLED: "true",
  };

  const started = performance.now();
  try {
    const { stdout } = await execFileAsync(awsBin, args, {
      env,
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    const durationMs = Math.round(performance.now() - started);
    let parsed: unknown = stdout.trim() ? stdout.trim() : {};
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // leave plain text
      }
    }
    recordCall({
      port: t.port,
      region: t.region,
      service: snippetService,
      operation,
      input: payload,
      output: parsed,
      ok: true,
      httpStatus: 200,
      durationMs,
    });
    return {
      ok: true,
      engine: "aws-cli",
      notImplemented: false,
      httpStatus: 200,
      durationMs,
      output: sanitize(parsed),
      snippets,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    const e = err as { stderr?: string; message?: string };
    const stderr = (e.stderr ?? e.message ?? "AWS CLI command failed.").trim();
    const notImplemented = /NotImplemented|501|not implemented/i.test(stderr);
    const errorCode = notImplemented ? "NotImplemented" : "AwsCliError";
    recordCall({
      port: t.port,
      region: t.region,
      service: snippetService,
      operation,
      input: payload,
      ok: false,
      httpStatus: notImplemented ? 501 : 400,
      errorCode,
      errorMessage: stderr,
      durationMs,
    });
    return {
      ok: false,
      engine: "aws-cli",
      notImplemented,
      httpStatus: notImplemented ? 501 : 400,
      durationMs,
      errorCode,
      errorMessage: stderr,
      snippets,
    };
  }
}
