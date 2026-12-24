"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import TokenGroup from "@cloudscape-design/components/token-group";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { functionHref, roleNameOf, type Cors, type FunctionDetails, type FunctionSettings } from "@/lib/lambda";

export function useFunction(name: string, qualifier?: string) {
  return useApi<FunctionDetails>(`/api/lambda/functions/${name}${qualifier ? `?qualifier=${encodeURIComponent(qualifier)}` : ""}`);
}

export function useSettings(name: string | null) {
  return useApi<FunctionSettings>(name ? `/api/lambda/functions/${name}/settings` : null);
}

/** Marks everything the function page shows as stale, after a change on another page. */
export async function refreshFunction(name: string) {
  await Promise.all([
    invalidate(`/api/lambda/functions/${name}`),
    invalidate(`/api/lambda/functions/${name}/settings`),
    invalidate(`/api/lambda/functions/${name}/versions`),
    invalidate(`/api/lambda/functions/${name}/aliases`),
    invalidate("/api/lambda/functions"),
  ]);
}

export function functionCrumbs(name: string, page?: { text: string; href: string }) {
  return [
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
    { text: name, href: functionHref(name) },
    ...(page ? [page] : []),
  ];
}

/** Where an edit page returns to: the Configuration tab section it was opened from. */
export const configHref = (name: string, section: string) => `/lambda/functions/${name}?tab=configuration&section=${section}`;

interface Loaded {
  details: FunctionDetails;
  settings: FunctionSettings;
}

/**
 * A function's "Edit ..." page: loads the function and its settings, shows a form, saves
 * one setting with PUT and returns to where it came from.
 */
export function FunctionEditPage<T>(props: {
  title: string;
  description?: string;
  /** The setting saved with PUT .../settings, unless `submit` saves the value another way. */
  setting?: string;
  submit?: (name: string, value: T, loaded: Loaded) => Promise<unknown>;
  back: (name: string) => string;
  initial: (loaded: Loaded) => T;
  render: (value: T, setValue: (v: T) => void, loaded: Loaded) => React.ReactNode;
  value?: (v: T, loaded: Loaded) => unknown;
  error?: (v: T, loaded: Loaded) => string | null;
  success: string;
  saveLabel?: string;
}) {
  const { name } = useParams<{ name: string }>();
  const { data: details, error } = useFunction(name);
  const { data: settings } = useSettings(name);
  useBreadcrumbs(functionCrumbs(name, { text: props.title, href: "#" }));
  if (!details || !settings) {
    return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading function"}</StatusIndicator>;
  }
  return <EditForm {...props} name={name} loaded={{ details, settings }} />;
}

function EditForm<T>(props: Parameters<typeof FunctionEditPage<T>>[0] & { name: string; loaded: Loaded }) {
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(() => props.initial(props.loaded));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = props.back(props.name);
  const problem = props.error?.(value, props.loaded) ?? null;
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () =>
                    props.submit
                      ? props.submit(props.name, value, props.loaded)
                      : api(`/api/lambda/functions/${props.name}/settings`, {
                          method: "PUT",
                          body: JSON.stringify({ setting: props.setting, value: props.value ? props.value(value, props.loaded) : value }),
                        }),
                  props.success,
                  { successPath: `/lambda/functions/${props.name}`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshFunction(props.name);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              {props.saveLabel ?? "Save"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.render(value, setValue, props.loaded)}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

interface Role {
  name: string;
  arn: string;
  trustedEntities: string[];
}

/** "Existing role": roles Lambda can assume, as the console lists them. */
export function RolePicker(props: { value: string | null; onChange: (arn: string) => void; invalid?: boolean }) {
  const { data, isLoading } = useApi<{ roles: Role[] }>("/api/iam/roles");
  const roles = (data?.roles ?? []).filter((r) => r.trustedEntities.includes("AWS Service: lambda"));
  return (
    <FormField
      label="Existing role"
      description="Choose an existing role that you've created to be used with this Lambda function. The role must have permission to upload logs to Amazon CloudWatch Logs."
      errorText={props.invalid ? "Choose a role." : undefined}
      secondaryControl={
        props.value ? (
          <Link href={`/iam/roles/details/${roleNameOf(props.value)}`} external>
            View the {roleNameOf(props.value)} role on the IAM console
          </Link>
        ) : undefined
      }
    >
      <Select
        statusType={isLoading ? "loading" : "finished"}
        loadingText="Loading roles"
        empty="No roles that Lambda can assume. Create one in IAM with the AWS service use case Lambda."
        placeholder="Choose an existing role"
        filteringType="auto"
        selectedOption={props.value ? { value: props.value, label: roleNameOf(props.value) } : null}
        options={roles.map((r) => ({ value: r.arn, label: r.name }))}
        onChange={({ detail }) => props.onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export const NO_CORS: Cors = { allowOrigins: ["*"], allowMethods: ["*"], allowHeaders: [], exposeHeaders: [], allowCredentials: false, maxAge: 0 };

/** A list of strings entered one at a time, shown as tokens. */
function ListField(props: { label: string; description: string; values: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (v && !props.values.includes(v)) props.onChange([...props.values, v]);
    setText("");
  };
  return (
    <FormField label={props.label} description={props.description}>
      <SpaceBetween size="xs">
        <SpaceBetween direction="horizontal" size="xs">
          <Input value={text} placeholder={props.placeholder} onChange={({ detail }) => setText(detail.value)} onKeyDown={({ detail }) => detail.key === "Enter" && add()} />
          <Button onClick={add}>Add</Button>
        </SpaceBetween>
        <TokenGroup
          items={props.values.map((v) => ({ label: v }))}
          onDismiss={({ detail }) => props.onChange(props.values.filter((_, i) => i !== detail.itemIndex))}
        />
      </SpaceBetween>
    </FormField>
  );
}

/** "Configure cross-origin resource sharing (CORS)" for a function URL. */
export function CorsFields({ cors, onChange }: { cors: Cors; onChange: (c: Cors) => void }) {
  const methods = ["*", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
  return (
    <SpaceBetween size="m">
      <ListField label="Allow origin" description="The origins that can access your function URL." placeholder="https://www.example.com" values={cors.allowOrigins} onChange={(allowOrigins) => onChange({ ...cors, allowOrigins })} />
      <ListField label="Expose headers" description="The headers in your function response that you want to expose to origins." placeholder="Header name" values={cors.exposeHeaders} onChange={(exposeHeaders) => onChange({ ...cors, exposeHeaders })} />
      <ListField label="Allow headers" description="The headers that origins can include in requests to your function URL." placeholder="Header name" values={cors.allowHeaders} onChange={(allowHeaders) => onChange({ ...cors, allowHeaders })} />
      <FormField label="Allow methods" description="The HTTP methods that are allowed when calling your function URL.">
        <SpaceBetween direction="horizontal" size="m">
          {methods.map((m) => (
            <Checkbox
              key={m}
              checked={cors.allowMethods.includes(m)}
              onChange={({ detail }) => onChange({ ...cors, allowMethods: detail.checked ? [...cors.allowMethods, m] : cors.allowMethods.filter((x) => x !== m) })}
            >
              {m}
            </Checkbox>
          ))}
        </SpaceBetween>
      </FormField>
      <FormField label="Max age" description="The maximum amount of time, in seconds, that browsers can cache results of a preflight request." constraintText="0 to 86400 seconds">
        <Input type="number" value={String(cors.maxAge ?? 0)} onChange={({ detail }) => onChange({ ...cors, maxAge: Number(detail.value) })} />
      </FormField>
      <Checkbox checked={cors.allowCredentials} onChange={({ detail }) => onChange({ ...cors, allowCredentials: detail.checked })}>
        Allow credentials
      </Checkbox>
    </SpaceBetween>
  );
}
