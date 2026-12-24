"use client";

import Alert from "@cloudscape-design/components/alert";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeBlock from "@/components/CodeBlock";
import { configHref, CorsFields, FunctionEditPage, NO_CORS } from "@/components/lambda";
import type { Cors } from "@/lib/lambda";

interface UrlForm {
  exists: boolean;
  authType: "AWS_IAM" | "NONE";
  invokeMode: "BUFFERED" | "RESPONSE_STREAM";
  corsEnabled: boolean;
  cors: Cors;
}

export default function FunctionUrlPage() {
  return (
    <FunctionEditPage<UrlForm>
      title="Configure Function URL"
      setting="url"
      back={(n) => configHref(n, "url")}
      initial={({ settings }) => ({
        exists: Boolean(settings.url),
        authType: settings.url?.authType ?? "AWS_IAM",
        invokeMode: settings.url?.invokeMode ?? "BUFFERED",
        corsEnabled: Boolean(settings.url?.cors),
        cors: settings.url?.cors ?? NO_CORS,
      })}
      render={(v, set, { details: { config } }) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="Use function URLs to assign HTTP(S) endpoints to your Lambda function.">Function URL</Header>}>
            <SpaceBetween size="l">
              <FormField label="Auth type" description="Choose the auth type for your function URL.">
                <RadioGroup
                  value={v.authType}
                  onChange={({ detail }) => set({ ...v, authType: detail.value as UrlForm["authType"] })}
                  items={[
                    { value: "AWS_IAM", label: "AWS_IAM", description: "Only authenticated IAM users and roles can make requests to your function URL." },
                    { value: "NONE", label: "NONE", description: "Lambda won't perform IAM authentication on requests to your function URL. The URL endpoint will be public unless you implement your own authorization logic in your function." },
                  ]}
                />
              </FormField>
              {v.authType === "NONE" && (
                <SpaceBetween size="s">
                  <Alert type="info">
                    When you choose auth type NONE, Lambda adds these statements to the function&apos;s resource-based policy, so
                    anyone with the URL can invoke the function.
                  </Alert>
                  <CodeBlock
                    label="Policy statements"
                    code={JSON.stringify(
                      [
                        { Sid: "FunctionURLAllowPublicAccess", Effect: "Allow", Principal: "*", Action: "lambda:InvokeFunctionUrl", Resource: config.arn, Condition: { StringEquals: { "lambda:FunctionUrlAuthType": "NONE" } } },
                        { Sid: "FunctionURLInvokeAllowPublicAccess", Effect: "Allow", Principal: "*", Action: "lambda:InvokeFunction", Resource: config.arn, Condition: { Bool: { "lambda:InvokedViaFunctionUrl": "true" } } },
                      ],
                      null,
                      2,
                    )}
                  />
                </SpaceBetween>
              )}
            </SpaceBetween>
          </Container>
          <Container>
            <ExpandableSection headerText="Additional settings">
              <SpaceBetween size="l">
                <FormField label="Invoke mode">
                  <RadioGroup
                    value={v.invokeMode}
                    onChange={({ detail }) => set({ ...v, invokeMode: detail.value as UrlForm["invokeMode"] })}
                    items={[
                      { value: "BUFFERED", label: "BUFFERED (default)", description: "Lambda invokes your function using the Invoke API. Invocation results are available when the payload is complete." },
                      { value: "RESPONSE_STREAM", label: "RESPONSE_STREAM", description: "Your function streams payload results as they become available." },
                    ]}
                  />
                </FormField>
                <Checkbox checked={v.corsEnabled} onChange={({ detail }) => set({ ...v, corsEnabled: detail.checked })} description="Use CORS to allow access to your function URL from any domain.">
                  Configure cross-origin resource sharing (CORS)
                </Checkbox>
                {v.corsEnabled && <CorsFields cors={v.cors} onChange={(cors) => set({ ...v, cors })} />}
              </SpaceBetween>
            </ExpandableSection>
          </Container>
        </SpaceBetween>
      )}
      value={(v) => ({ exists: v.exists, authType: v.authType, invokeMode: v.invokeMode, cors: v.corsEnabled ? v.cors : null })}
      success="Successfully saved the function URL."
    />
  );
}
