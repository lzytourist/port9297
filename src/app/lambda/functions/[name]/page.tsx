"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import { useInstance } from "@/components/InstanceProvider";
import { functionCrumbs, useFunction, useSettings } from "@/components/lambda";
import { CodeDetails, CodeSource } from "@/components/lambda-code";
import { ConfigurationTab, MonitorTab } from "@/components/lambda-config";
import { DeleteFunctionModal, FunctionOverview, PublishVersionModal, ThrottleModal } from "@/components/lambda-function";
import { ExecutionResult, InvokeFailure, TestEventForm } from "@/components/lambda-test";
import { AliasesTab, VersionsTab } from "@/components/lambda-versions";
import { useAction, useBreadcrumbs, usePageChrome, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { functionHref, type InvokeResult } from "@/lib/lambda";

export default function FunctionPage() {
  return (
    <Suspense>
      <FunctionView />
    </Suspense>
  );
}

const DEFAULT_EVENT = JSON.stringify({ key1: "value1", key2: "value2", key3: "value3" }, null, 2);

function FunctionView() {
  const { name } = useParams<{ name: string }>();
  const params = useSearchParams();
  const qualifier = params.get("qualifier") ?? undefined;
  const router = useRouter();
  const run = useAction();
  const { flash } = usePageChrome();
  const instance = useInstance();
  const [tab, setTab] = useState(params.get("tab") ?? "code");
  const [section, setSection] = useState(params.get("section") ?? "general");
  const { data, error, isLoading } = useFunction(name, qualifier);
  const { data: settings } = useSettings(qualifier ? null : name);
  const [eventJson, setEventJson] = useState(DEFAULT_EVENT);
  const [eventName, setEventName] = useState("");
  const [result, setResult] = useState<InvokeResult | ActionError | null>(null);
  const [testing, setTesting] = useState(false);
  const [modal, setModal] = useState<"delete" | "throttle" | "publish" | null>(null);
  useBreadcrumbs([
    ...functionCrumbs(name),
    ...(qualifier ? [{ text: qualifier, href: functionHref(name, undefined, qualifier) }] : []),
  ]);

  async function test() {
    setTesting(true);
    // Like the console, a failed Invoke call (a throttle, say) shows in the execution result, not as a flash.
    const done = await run(
      () => api<InvokeResult>(`/api/lambda/functions/${name}/invoke`, { method: "POST", body: JSON.stringify({ event: eventJson, qualifier }) }),
      undefined,
      { inlineError: true },
    );
    setTesting(false);
    setResult(done.ok ? done.value : done.error);
  }

  if (isLoading) return <StatusIndicator type="loading">Loading function</StatusIndicator>;
  if (error || !data) return <Alert type="error" header="Couldn't load the function">{error?.message}</Alert>;
  const config = data.config;
  const readOnly = Boolean(qualifier);
  const downloadHref = `/api/lambda/functions/${name}/code?port=${instance.port}&region=${instance.region}${
    qualifier ? `&qualifier=${encodeURIComponent(qualifier)}` : ""
  }`;

  const result_ = result && ("title" in result ? <InvokeFailure error={result} /> : <ExecutionResult result={result} config={config} />);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            {!readOnly && <Button onClick={() => setModal("throttle")}>Throttle</Button>}
            <Button
              iconName="copy"
              onClick={async () => {
                await navigator.clipboard.writeText(config.arn);
                flash({ type: "success", content: "Function ARN copied." });
              }}
            >
              Copy ARN
            </Button>
            <ButtonDropdown
              items={[
                { id: "publish", text: "Publish new version", disabled: readOnly },
                { id: "alias", text: "Create alias", disabled: readOnly },
                { id: "download", text: "Download function code .zip" },
                { id: "delete", text: readOnly ? "Delete version" : "Delete function", disabled: readOnly && !/^\d+$/.test(qualifier!) },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "publish") setModal("publish");
                else if (detail.id === "alias") router.push(`/lambda/functions/${name}/alias`);
                else if (detail.id === "download") {
                  // A file download, not a page: a temporary link lets the browser save it.
                  const a = document.createElement("a");
                  a.href = downloadHref;
                  a.click();
                }
                else if (readOnly) router.push(functionHref(name, "versions"));
                else setModal("delete");
              }}
            >
              Actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {qualifier ? `${name}:${qualifier}` : name}
      </Header>
      {settings?.reservedConcurrency === 0 && (
        <Alert type="warning" header="This function is throttled">
          Its reserved concurrency is 0, so every invocation fails with a throttling error. To run it again, edit the
          concurrency on the Configuration tab.
        </Alert>
      )}
      {config.state && config.state !== "Active" && (
        <StatusIndicator type={config.state === "Failed" ? "error" : "in-progress"}>{`State: ${config.state}${config.stateReason ? ` (${config.stateReason})` : ""}`}</StatusIndicator>
      )}
      <FunctionOverview config={config} settings={settings} qualifier={qualifier} />
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "code",
            label: "Code",
            content: (
              <SpaceBetween size="l">
                <CodeSource key={config.codeSha256} name={name} details={data} readOnly={readOnly} testing={testing} onTest={test} />
                {result_}
                <CodeDetails name={name} details={data} readOnly={readOnly} />
              </SpaceBetween>
            ),
          },
          {
            id: "test",
            label: "Test",
            content: (
              <SpaceBetween size="l">
                {result_}
                <TestEventForm
                  fn={name}
                  qualifier={qualifier}
                  state={{ json: eventJson, setJson: setEventJson, name: eventName }}
                  onName={setEventName}
                  testing={testing}
                  onTest={test}
                />
              </SpaceBetween>
            ),
          },
          { id: "monitor", label: "Monitor", content: <MonitorTab config={config} /> },
          {
            id: "configuration",
            label: "Configuration",
            content: <ConfigurationTab config={config} settings={settings} section={section} onSection={setSection} qualifier={qualifier} />,
          },
          ...(readOnly
            ? []
            : [
                { id: "aliases", label: "Aliases", content: <AliasesTab name={name} /> },
                { id: "versions", label: "Versions", content: <VersionsTab name={name} /> },
              ]),
        ]}
      />
      {modal === "delete" && <DeleteFunctionModal name={name} onDismiss={() => setModal(null)} onDeleted={() => router.push("/lambda")} />}
      {modal === "throttle" && <ThrottleModal name={name} onDismiss={() => setModal(null)} />}
      {modal === "publish" && <PublishVersionModal name={name} onDismiss={() => setModal(null)} />}
    </SpaceBetween>
  );
}
