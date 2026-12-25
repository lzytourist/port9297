"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FileUpload from "@cloudscape-design/components/file-upload";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { apigwCrumbs, refreshApis } from "@/components/apigw";
import CodeEditor from "@/components/CodeEditor";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { apiHref, definitionError } from "@/lib/apigw";

const EXAMPLE = `openapi: 3.0.1
info:
  title: pets
  version: "1.0"
paths:
  /pets:
    get:
      x-amazon-apigateway-integration:
        type: HTTP_PROXY
        httpMethod: GET
        uri: https://example.com/pets
        payloadFormatVersion: "1.0"
`;

export default function ImportApiPage() {
  useBreadcrumbs(apigwCrumbs({ text: "Create API", href: "/apigateway/create" }, { text: "Import", href: "/apigateway/import" }));
  const router = useRouter();
  const run = useAction();
  const [body, setBody] = useState(EXAMPLE);
  const [failOnWarnings, setFailOnWarnings] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = definitionError(body);
  return (
    <ContentLayout header={<Header variant="h1" description="Create an HTTP API from an OpenAPI 3 definition.">Import HTTP API</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/apigateway/create")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api<{ id: string }>("/api/apigateway/import", { method: "POST", body: JSON.stringify({ body, failOnWarnings }) }), "Successfully imported the API.", { successPath: "/apigateway/api", inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshApis();
                  router.push(apiHref(done.value.id));
                } else setError(done.error);
              }}
            >
              Create
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">API definition</Header>}>
            <SpaceBetween size="l">
              <FormField label="Upload a file" description="A JSON or YAML file, up to 6 MB.">
                <FileUpload
                  value={[]}
                  accept=".json,.yaml,.yml"
                  i18nStrings={{ uploadButtonText: () => "Choose file", dropzoneText: () => "Drop a file to upload", removeFileAriaLabel: () => "Remove file", errorIconAriaLabel: "Error" }}
                  onChange={async ({ detail }) => {
                    const file = detail.value[0];
                    if (file) setBody(await file.text());
                  }}
                />
              </FormField>
              <FormField label="Definition">
                <CodeEditor ariaLabel="Definition" value={body} onChange={setBody} rows={20} />
              </FormField>
              <Checkbox checked={failOnWarnings} onChange={({ detail }) => setFailOnWarnings(detail.checked)}>
                Fail on warnings
              </Checkbox>
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
