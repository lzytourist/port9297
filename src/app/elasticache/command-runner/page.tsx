"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { ecacheCrumbs, endpointText, RespCommandPanel } from "@/components/elasticache";
import type { ElasticacheResourceItem } from "@/lib/elasticache";

export default function CommandRunnerPage() {
  return (
    <Suspense>
      <CommandRunnerView />
    </Suspense>
  );
}

function CommandRunnerView() {
  useBreadcrumbs(ecacheCrumbs({ text: "Command Runner", href: "/elasticache/command-runner" }));
  const router = useRouter();
  const params = useSearchParams();
  const initialKey = params.get("kind") && params.get("id") ? `${params.get("kind")}:${params.get("id")}` : "";

  const { data: caches = [], isLoading, mutate } = useApi<ElasticacheResourceItem[]>("/api/elasticache/caches");
  const respCaches = caches.filter((c) => c.engine.toLowerCase() !== "memcached");

  const [selectedKeyDraft, setSelectedKeyDraft] = useState<string | null>(null);
  const selectedKey =
    selectedKeyDraft ?? (initialKey || (respCaches[0] ? `${respCaches[0].kind}:${respCaches[0].id}` : ""));
  const selectedCache = respCaches.find((c) => `${c.kind}:${c.id}` === selectedKey) ?? respCaches[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Run live RESP2 commands directly against any local Valkey or Redis OSS cache (Primary or Reader Replica) in aws-emulator."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button variant="primary" onClick={() => router.push("/elasticache/caches/create")}>
              Create cache
            </Button>
          </SpaceBetween>
        }
      >
        Command Runner
      </Header>

      <Container header={<Header variant="h2">Select cache</Header>}>
        {respCaches.length === 0 && !isLoading ? (
          <Alert
            type="info"
            header="No Valkey or Redis caches found"
            action={
              <Button variant="primary" onClick={() => router.push("/elasticache/caches/create")}>
                Create Valkey / Redis cache
              </Button>
            }
          >
            Create a Valkey or Redis replication group or serverless cache to execute live RESP2 commands here.
          </Alert>
        ) : (
          <FormField label="Target cache">
            <Select
              selectedOption={
                selectedCache
                  ? {
                      label: `${selectedCache.id} (${selectedCache.engine} · ${selectedCache.kind})`,
                      value: `${selectedCache.kind}:${selectedCache.id}`,
                    }
                  : null
              }
              onChange={({ detail }) => setSelectedKeyDraft(detail.selectedOption.value ?? "")}
              options={respCaches.map((c) => ({
                label: `${c.id} (${c.engine} · ${c.kind})`,
                value: `${c.kind}:${c.id}`,
                description: `Primary: ${endpointText(c.primaryEndpoint)} · Reader: ${endpointText(c.readerEndpoint)}`,
              }))}
              placeholder="Select a Valkey or Redis cache"
            />
          </FormField>
        )}
      </Container>

      {selectedCache && <RespCommandPanel key={`${selectedCache.kind}:${selectedCache.id}`} cache={selectedCache} />}
    </SpaceBetween>
  );
}
