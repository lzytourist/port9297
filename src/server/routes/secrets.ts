import "server-only";
import {
  createSecretError,
  defaultCreateSecretForm,
  defaultDatabaseForm,
  defaultRotationForm,
  ENGINES,
  policyError,
  replicasError,
  rotationError,
  secretNameError,
  tagsError,
  valueError,
  type CreateSecretForm,
  type ReplicaInput,
  type RotationForm,
  type ValueForm,
} from "@/lib/secrets";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "InvalidParameterException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const bool = (v: unknown) => v === true;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const check = <T>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

/** The secret's name, from `?name=`. Only the characters a name can have are accepted. */
export function nameParam(request: Request): string {
  const name = new URL(request.url).searchParams.get("name") ?? "";
  if (!name || name.length > 512 || !/^[A-Za-z0-9/_+=.@-]+$/.test(name)) throw bad("Choose a secret.");
  return name;
}

function valueForm(v: unknown): ValueForm {
  const x = obj(v);
  return {
    mode: oneOf(x.mode, ["kv", "plaintext"] as const, "kv"),
    pairs: Array.isArray(x.pairs) ? x.pairs.map((p) => ({ key: str(obj(p).key), value: str(obj(p).value) })) : [],
    text: str(x.text),
  };
}

export const valueParam = (v: unknown) => {
  const f = valueForm(v);
  return check(f, valueError(f));
};

function rotationForm(v: unknown): RotationForm {
  const x = obj(v);
  const d = defaultRotationForm();
  return {
    enabled: bool(x.enabled),
    mode: oneOf(x.mode, ["builder", "expression"] as const, "builder"),
    unit: oneOf(x.unit, ["hours", "days", "weeks", "months"] as const, "days"),
    every: str(x.every) || d.every,
    expression: str(x.expression),
    window: str(x.window),
    rotateImmediately: bool(x.rotateImmediately),
    functionArn: str(x.functionArn),
  };
}

export const rotationParam = (v: unknown) => {
  const f = rotationForm(v);
  return check(f, rotationError(f));
};

export const tagsParam = (v: unknown) => {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  return check(tags, tagsError(tags));
};

export const policyParam = (v: unknown) => check(str(v), policyError(str(v)));

export function replicasParam(v: unknown, region: string): ReplicaInput[] {
  const replicas = Array.isArray(v) ? v.map((x) => ({ region: str(obj(x).region), kmsKeyId: str(obj(x).kmsKeyId) })) : [];
  if (!replicas.length) throw bad("Choose at least one Region.");
  return check(replicas, replicasError(replicas, region));
}

export function createParam(v: unknown, region: string): CreateSecretForm {
  const x = obj(v);
  const d = defaultCreateSecretForm();
  const db = obj(x.database);
  const dd = defaultDatabaseForm();
  const f: CreateSecretForm = {
    type: oneOf(x.type, ["other", "database"] as const, "other"),
    value: valueForm(x.value),
    database: {
      username: str(db.username),
      password: str(db.password),
      engine: oneOf(db.engine, ENGINES.map((e) => e.value), dd.engine),
      host: str(db.host),
      dbname: str(db.dbname),
      port: str(db.port) || dd.port,
    },
    kmsKeyId: str(x.kmsKeyId) || d.kmsKeyId,
    name: str(x.name),
    description: str(x.description),
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
    policy: str(x.policy),
    replicas: Array.isArray(x.replicas) ? x.replicas.map((r) => ({ region: str(obj(r).region), kmsKeyId: str(obj(r).kmsKeyId) })) : [],
    rotation: rotationForm(x.rotation),
  };
  return check(f, createSecretError(f, region));
}

export const descriptionParam = (v: unknown) => check(str(v), str(v).length > 2048 ? "A description can have up to 2,048 characters." : null);

export { secretNameError };
