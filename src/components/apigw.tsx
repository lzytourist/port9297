"use client";

import Box from "@cloudscape-design/components/box";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { METHODS, type AuthorizerForm, type CorsForm, type IntegrationForm } from "@/lib/apigw";

export function apigwCrumbs(...pages: { text: string; href: string }[]) {
  return [{ text: "API Gateway", href: "/apigateway" }, { text: "APIs", href: "/apigateway" }, ...pages];
}

export const apiPath = (id: string, part = "", query = "") => `/api/apigateway/api${part}?id=${encodeURIComponent(id)}${query}`;

/** Marks the API list and every part of an API as stale after a change. */
export async function refreshApis() {
  await Promise.all(
    ["/api/apigateway/apis", "/api/apigateway/api", "/api/apigateway/api/routes", "/api/apigateway/api/integrations", "/api/apigateway/api/authorizers", "/api/apigateway/api/stages", "/api/apigateway/api/deployments"].map((p) =>
      invalidate(p),
    ),
  );
}

export function FunctionSelect({ value, onChange, ariaLabel = "Lambda function" }: { value: string; onChange: (arn: string) => void; ariaLabel?: string }) {
  const { data, isLoading } = useApi<{ functions: { name: string; arn: string; runtime?: string }[] }>("/api/lambda/functions");
  const options = (data?.functions ?? []).map((f) => ({ value: f.arn, label: f.name, description: f.runtime }));
  return (
    <Select
      ariaLabel={ariaLabel}
      placeholder="Choose a Lambda function"
      filteringType="auto"
      statusType={isLoading ? "loading" : "finished"}
      empty="No functions in this Region"
      selectedOption={options.find((o) => o.value === value) ?? (value ? { value, label: value.split(":").pop() } : null)}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

export function LogGroupSelect({ value, onChange }: { value: string; onChange: (arn: string) => void }) {
  const { data, isLoading } = useApi<{ groups: { name: string; arn: string }[] }>("/api/logs/groups");
  const options = (data?.groups ?? []).map((g) => ({ value: g.arn.replace(/:\*$/, ""), label: g.name }));
  return (
    <Select
      ariaLabel="Log destination"
      placeholder="Choose a log group"
      filteringType="auto"
      statusType={isLoading ? "loading" : "finished"}
      empty="No log groups. Create one in CloudWatch Logs first."
      selectedOption={options.find((o) => o.value === value.replace(/:\*$/, "")) ?? null}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

const METHOD_OPTIONS = METHODS.map((m) => ({ value: m, label: m }));

export function MethodSelect({ value, onChange, ariaLabel = "Method" }: { value: string; onChange: (m: string) => void; ariaLabel?: string }) {
  return <Select ariaLabel={ariaLabel} selectedOption={{ value, label: value }} options={METHOD_OPTIONS} onChange={({ detail }) => onChange(detail.selectedOption.value!)} />;
}

export function IntegrationFields({ f, set, editing = false }: { f: IntegrationForm; set: (f: IntegrationForm) => void; editing?: boolean }) {
  return (
    <SpaceBetween size="l">
      <FormField label="Integration type">
        <Tiles
          value={f.kind}
          onChange={({ detail }) => set({ ...f, kind: detail.value as IntegrationForm["kind"] })}
          items={[
            { value: "lambda", label: "Lambda function", description: "API Gateway calls a Lambda function with the request.", disabled: editing },
            { value: "http", label: "HTTP URI", description: "API Gateway passes the request to a public HTTP endpoint.", disabled: editing },
          ]}
        />
      </FormField>
      {f.kind === "lambda" ? (
        <>
          <FormField label="Lambda function">
            <FunctionSelect value={f.functionArn} onChange={(functionArn) => set({ ...f, functionArn })} />
          </FormField>
          <FormField label="Version" description="The format of the event the function gets, and of the response it returns.">
            <RadioGroup
              value={f.payloadVersion}
              onChange={({ detail }) => set({ ...f, payloadVersion: detail.value as IntegrationForm["payloadVersion"] })}
              items={[
                { value: "2.0", label: "2.0 (recommended)" },
                { value: "1.0", label: "1.0" },
              ]}
            />
          </FormField>
          <Checkbox checked={f.grantPermission} onChange={({ detail }) => set({ ...f, grantPermission: detail.checked })} description="Adds a statement to the function's resource-based policy. Without it, requests fail with 500.">
            Grant API Gateway permission to invoke your Lambda function
          </Checkbox>
        </>
      ) : (
        <ColumnLayout columns={2}>
          <FormField label="Method">
            <MethodSelect value={f.method} onChange={(method) => set({ ...f, method })} />
          </FormField>
          <FormField label="URL" description="Such as https://api.example.com/{proxy}.">
            <Input value={f.url} placeholder="https://" onChange={({ detail }) => set({ ...f, url: detail.value })} />
          </FormField>
        </ColumnLayout>
      )}
      <ColumnLayout columns={2}>
        <FormField label="Timeout" constraintText="50 to 30,000 milliseconds.">
          <Input type="number" value={f.timeoutMs} onChange={({ detail }) => set({ ...f, timeoutMs: detail.value })} />
        </FormField>
        <FormField label="Description - optional">
          <Input value={f.description} onChange={({ detail }) => set({ ...f, description: detail.value })} />
        </FormField>
      </ColumnLayout>
    </SpaceBetween>
  );
}

export function AuthorizerFields({ f, set, editing = false }: { f: AuthorizerForm; set: (f: AuthorizerForm) => void; editing?: boolean }) {
  return (
    <SpaceBetween size="l">
      <FormField label="Authorizer type">
        <Tiles
          value={f.type}
          onChange={({ detail }) => set({ ...f, type: detail.value as AuthorizerForm["type"] })}
          items={[
            { value: "JWT", label: "JWT", description: "Checks a JSON Web Token from an identity provider, such as Amazon Cognito.", disabled: editing },
            { value: "REQUEST", label: "Lambda", description: "A Lambda function decides whether to allow each request.", disabled: editing },
          ]}
        />
      </FormField>
      <FormField label="Name">
        <Input value={f.name} onChange={({ detail }) => set({ ...f, name: detail.value })} />
      </FormField>
      {f.type === "JWT" ? (
        <>
          <FormField label="Identity source" description="Where the token is in the request.">
            <Input value={f.identitySource} onChange={({ detail }) => set({ ...f, identitySource: detail.value })} />
          </FormField>
          <FormField label="Issuer URL" description="Such as https://cognito-idp.us-east-1.amazonaws.com/{userPoolId}.">
            <Input value={f.issuer} placeholder="https://" onChange={({ detail }) => set({ ...f, issuer: detail.value })} />
          </FormField>
          <FormField label="Audience" description="The client IDs the token can be issued for." constraintText="Separate values with commas.">
            <Input value={f.audience} onChange={({ detail }) => set({ ...f, audience: detail.value })} />
          </FormField>
        </>
      ) : (
        <>
          <FormField label="Lambda function">
            <FunctionSelect value={f.functionArn} onChange={(functionArn) => set({ ...f, functionArn })} />
          </FormField>
          <FormField label="Payload format version">
            <RadioGroup
              value={f.payloadVersion}
              onChange={({ detail }) => set({ ...f, payloadVersion: detail.value as AuthorizerForm["payloadVersion"] })}
              items={[
                { value: "2.0", label: "2.0" },
                { value: "1.0", label: "1.0" },
              ]}
            />
          </FormField>
          {f.payloadVersion === "2.0" && (
            <FormField label="Response mode">
              <RadioGroup
                value={f.simpleResponses ? "simple" : "iam"}
                onChange={({ detail }) => set({ ...f, simpleResponses: detail.value === "simple" })}
                items={[
                  { value: "simple", label: "Simple", description: "The function returns { \"isAuthorized\": true } or false." },
                  { value: "iam", label: "IAM Policy", description: "The function returns an IAM policy." },
                ]}
              />
            </FormField>
          )}
          <FormField label="Identity sources" description="The request values the function gets, and the cache key." constraintText="Separate values with commas, such as $request.header.Authorization.">
            <Input value={f.identitySource} onChange={({ detail }) => set({ ...f, identitySource: detail.value })} />
          </FormField>
          <FormField label="Authorizer caching" description="How long API Gateway keeps the function's answer. 0 turns caching off." constraintText="0 to 3,600 seconds.">
            <Input type="number" value={f.ttlSeconds} onChange={({ detail }) => set({ ...f, ttlSeconds: detail.value })} />
          </FormField>
          <Checkbox checked={f.grantPermission} onChange={({ detail }) => set({ ...f, grantPermission: detail.checked })}>
            Automatically grant API Gateway permission to invoke your Lambda function
          </Checkbox>
        </>
      )}
    </SpaceBetween>
  );
}

export function CorsFields({ f, set }: { f: CorsForm; set: (f: CorsForm) => void }) {
  const methods = ["*", ...METHODS.filter((m) => m !== "ANY")];
  return (
    <SpaceBetween size="l">
      <FormField label="Access-Control-Allow-Origin" description="The origins that can call the API, such as https://www.example.com, or *." constraintText="Separate values with commas.">
        <Input value={f.allowOrigins} onChange={({ detail }) => set({ ...f, allowOrigins: detail.value })} />
      </FormField>
      <FormField label="Access-Control-Allow-Headers" description="Request headers the browser can send, such as authorization, or *." constraintText="Separate values with commas.">
        <Input value={f.allowHeaders} onChange={({ detail }) => set({ ...f, allowHeaders: detail.value })} />
      </FormField>
      <FormField label="Access-Control-Allow-Methods">
        <Multiselect
          ariaLabel="Access-Control-Allow-Methods"
          placeholder="Choose methods"
          selectedOptions={f.allowMethods.map((m) => ({ value: m, label: m }))}
          options={methods.map((m) => ({ value: m, label: m }))}
          onChange={({ detail }) => set({ ...f, allowMethods: detail.selectedOptions.map((o) => o.value!) })}
        />
      </FormField>
      <FormField label="Access-Control-Expose-Headers" description="Response headers the browser's code can read." constraintText="Separate values with commas.">
        <Input value={f.exposeHeaders} onChange={({ detail }) => set({ ...f, exposeHeaders: detail.value })} />
      </FormField>
      <FormField label="Access-Control-Max-Age" description="How long a browser can keep a preflight answer." constraintText="0 to 86,400 seconds.">
        <Input type="number" value={f.maxAge} onChange={({ detail }) => set({ ...f, maxAge: detail.value })} />
      </FormField>
      <Toggle checked={f.allowCredentials} onChange={({ detail }) => set({ ...f, allowCredentials: detail.checked })}>
        Access-Control-Allow-Credentials
      </Toggle>
    </SpaceBetween>
  );
}

/** The stage URL, with a curl command that trusts the emulator's certificate. */
export function InvokeUrl({ url }: { url: string }) {
  const { port } = useInstance();
  return (
    <SpaceBetween size="xxs">
      <CopyToClipboard variant="inline" textToCopy={url} copyButtonAriaLabel="Copy invoke URL" copySuccessText="Invoke URL copied" copyErrorText="Couldn't copy" />
      <Box variant="small" color="text-body-secondary">
        Try it: <Box variant="code">curl --cacert ~/.aws/emulator/{port}/ca.pem {url}</Box>
      </Box>
    </SpaceBetween>
  );
}
