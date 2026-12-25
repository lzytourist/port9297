"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import Toggle from "@cloudscape-design/components/toggle";
import { apigwCrumbs, apiPath, InvokeUrl, refreshApis } from "@/components/apigw";
import { AuthorizationTab, CorsTab, ExportTab, IntegrationsTab, ReimportTab, RoutesTab, StagesTab } from "@/components/apigw-api";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { apiNameError, tagsError, type ApiDetails } from "@/lib/apigw";
import { formatDate } from "@/lib/format";

export default function ApiPage() {
  return (
    <Suspense>
      <Api />
    </Suspense>
  );
}

function Api() {
  const params = useSearchParams();
  const router = useRouter();
  const run = useAction();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "routes");
  const [modal, setModal] = useState<"edit" | "tags" | "delete" | null>(null);
  const [settings, setSettings] = useState({ name: "", description: "", ipAddressType: "ipv4", disableDefaultEndpoint: false });
  const [tags, setTags] = useState<ApiDetails["tags"]>([]);
  const { data: a, error } = useApi<ApiDetails>(id ? apiPath(id) : null);
  useBreadcrumbs(apigwCrumbs({ text: a?.name ?? id, href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the API">{error.message}</Alert>;
  if (!a) return <StatusIndicator type="loading">Loading API</StatusIndicator>;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={`ID: ${a.id}`}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setModal("delete")}>Delete</Button>
            <Button
              onClick={() => {
                setSettings({ name: a.name, description: a.description, ipAddressType: a.ipAddressType, disableDefaultEndpoint: a.disableDefaultEndpoint });
                setModal("edit");
              }}
            >
              Edit
            </Button>
          </SpaceBetween>
        }
      >
        {a.name}
      </Header>
      <Container header={<Header variant="h2">API details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="API ID">{a.id}</Field>
          <Field label="Protocol">{a.protocol}</Field>
          <Field label="Created">{formatDate(a.createdAt)}</Field>
          <Field label="Description">{a.description || "-"}</Field>
          <Field label="IP address type">{a.ipAddressType === "dualstack" ? "Dualstack" : "IPv4"}</Field>
          <Field label="Default endpoint">{a.disableDefaultEndpoint ? "Inactive" : <InvokeUrl url={a.endpoint} />}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "routes", label: "Routes", content: <RoutesTab id={a.id} /> },
          { id: "authorization", label: "Authorization", content: <AuthorizationTab id={a.id} /> },
          { id: "integrations", label: "Integrations", content: <IntegrationsTab id={a.id} /> },
          { id: "cors", label: "CORS", content: <CorsTab a={a} /> },
          { id: "stages", label: "Stages", content: <StagesTab id={a.id} /> },
          { id: "export", label: "Export", content: <ExportTab id={a.id} /> },
          { id: "reimport", label: "Reimport", content: <ReimportTab id={a.id} /> },
          {
            id: "tags",
            label: "Tags",
            content: (
              <Table
                items={a.tags}
                header={
                  <Header
                    counter={`(${a.tags.length})`}
                    actions={
                      <Button
                        onClick={() => {
                          setTags(a.tags);
                          setModal("tags");
                        }}
                      >
                        Manage tags
                      </Button>
                    }
                  >
                    Tags
                  </Header>
                }
                empty={<Box textAlign="center">No tags</Box>}
                columnDefinitions={[
                  { id: "key", header: "Key", cell: (t) => t.key },
                  { id: "value", header: "Value", cell: (t) => t.value || "-" },
                ]}
              />
            ),
          },
        ]}
      />
      {modal === "edit" && (
        <FormModal
          title="Edit API details"
          submitLabel="Save"
          problem={apiNameError(settings.name)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(() => api(apiPath(a.id), { method: "PATCH", body: JSON.stringify(settings) }), "The API details were saved.", { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <SpaceBetween size="l">
            <FormField label="API name">
              <Input value={settings.name} onChange={({ detail }) => setSettings({ ...settings, name: detail.value })} />
            </FormField>
            <FormField label="Description - optional">
              <Textarea value={settings.description} onChange={({ detail }) => setSettings({ ...settings, description: detail.value })} />
            </FormField>
            <FormField label="IP address type">
              <RadioGroup
                value={settings.ipAddressType}
                onChange={({ detail }) => setSettings({ ...settings, ipAddressType: detail.value })}
                items={[
                  { value: "ipv4", label: "IPv4" },
                  { value: "dualstack", label: "Dualstack" },
                ]}
              />
            </FormField>
            <Toggle checked={!settings.disableDefaultEndpoint} onChange={({ detail }) => setSettings({ ...settings, disableDefaultEndpoint: !detail.checked })} description="Turn it off to accept requests only through a custom domain name.">
              Default endpoint
            </Toggle>
          </SpaceBetween>
        </FormModal>
      )}
      {modal === "tags" && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(tags)}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(() => api(apiPath(a.id, "/tags"), { method: "PUT", body: JSON.stringify({ tags }) }), "The tags were saved.", { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshApis();
              }
              return r;
            })
          }
        >
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
      {modal === "delete" && (
        <ConfirmModal
          visible
          title={`Delete ${a.name}`}
          confirmLabel="Delete"
          confirmPhrase="confirm"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(apiPath(a.id), { method: "DELETE" }), `Successfully deleted API ${a.name}.`, { successPath: "/apigateway" });
            if (x.ok) {
              await refreshApis();
              router.push("/apigateway");
            }
          }}
        >
          The API, its routes, integrations and stages are deleted, and its URL stops working.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
