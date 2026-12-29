"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cacheHref, ecacheCrumbs, refreshElastiCache } from "@/components/elasticache";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import type { SecurityGroup, Subnet } from "@/lib/ec2";
import {
  CACHE_NODE_TYPES,
  createCacheFormError,
  type CacheKind,
  type CacheParameterGroupItem,
  type CacheSubnetGroupItem,
  type ElastiCacheEngine,
  type TagPair,
} from "@/lib/elasticache";

interface OptionsPayload {
  subnets: Subnet[];
  securityGroups: SecurityGroup[];
  subnetGroups: CacheSubnetGroupItem[];
  parameterGroups: CacheParameterGroupItem[];
  engineVersions: { engine: string; version: string; family: string }[];
}

export default function CreateElastiCachePage() {
  useBreadcrumbs(
    ecacheCrumbs(
      { text: "Caches", href: "/elasticache/caches" },
      { text: "Create cache", href: "/elasticache/caches/create" },
    ),
  );
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: opts } = useApi<OptionsPayload>("/api/elasticache/caches?options=1");

  const [engine, setEngine] = useState<ElastiCacheEngine>("valkey");
  const [mode, setMode] = useState<"serverless" | "cluster">("cluster");
  const [id, setId] = useState("");
  const [description, setDescription] = useState("");
  const [nodeType, setNodeType] = useState<string>("cache.t3.micro");
  const [numNodes, setNumNodes] = useState("2");
  const [subnetGroupName, setSubnetGroupName] = useState("");
  const [subnetIds, setSubnetIds] = useState<string[]>([]);
  const [securityGroupIds, setSecurityGroupIds] = useState<string[]>([]);
  const [parameterGroupName, setParameterGroupName] = useState("");
  const [snapshotRetention, setSnapshotRetention] = useState("0");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [error, setError] = useState<string | null>(null);

  const effectiveMode: "serverless" | "cluster" = engine === "memcached" ? "cluster" : mode;

  const submit = async () => {
    const parsedNodes = Number(numNodes) || 1;
    const problem = createCacheFormError({ id, engine, mode: effectiveMode, numNodes: parsedNodes });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    const res = await run(
      () =>
        api<{ kind: CacheKind; id: string }>("/api/elasticache/caches", {
          method: "POST",
          body: JSON.stringify({
            id: id.trim(),
            engine,
            mode: effectiveMode,
            description: description.trim() || undefined,
            nodeType: effectiveMode === "cluster" ? nodeType : undefined,
            numNodes: effectiveMode === "cluster" ? parsedNodes : undefined,
            subnetGroupName: effectiveMode === "cluster" && subnetGroupName ? subnetGroupName : undefined,
            subnetIds: effectiveMode === "serverless" && subnetIds.length ? subnetIds : undefined,
            securityGroupIds: securityGroupIds.length ? securityGroupIds : undefined,
            parameterGroupName: effectiveMode === "cluster" && parameterGroupName ? parameterGroupName : undefined,
            snapshotRetentionLimit: Number(snapshotRetention) || 0,
            tags: tags.filter((t) => t.key.trim()),
          }),
        }),
      (c) => `Created ${engine} cache ${c.id}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshElastiCache();
      router.push(cacheHref(res.value.kind, res.value.id));
    }
  };

  return (
    <Form
      header={
        <Header
          variant="h1"
          description="Create a Valkey, Redis OSS, or Memcached cache. Valkey and Redis caches bind live local RESP2 TCP sockets (Primary and Reader Replica) that you can query in Command Runner."
        >
          Create cache
        </Header>
      }
      errorText={error}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/elasticache/caches")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Create
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Engine &amp; deployment option</Header>}>
          <SpaceBetween size="m">
            <FormField label="Engine">
              <RadioGroup
                value={engine}
                onChange={({ detail }) => setEngine(detail.value as ElastiCacheEngine)}
                items={[
                  { value: "valkey", label: "Valkey (recommended)", description: "Open-source Redis-compatible in-memory data store with live RESP2 sockets." },
                  { value: "redis", label: "Redis OSS", description: "Redis OSS replication group or serverless cache with live RESP2 sockets." },
                  { value: "memcached", label: "Memcached", description: "Multi-threaded node-based Memcached cluster." },
                ]}
              />
            </FormField>

            {engine !== "memcached" && (
              <FormField label="Deployment option">
                <RadioGroup
                  value={mode}
                  onChange={({ detail }) => setMode(detail.value as "serverless" | "cluster")}
                  items={[
                    { value: "cluster", label: "Design your own cache (Replication group)", description: "Choose node type and replica count; exposes Primary and Reader endpoints." },
                    { value: "serverless", label: "Serverless", description: "Auto-scaled serverless cache with Primary and Reader endpoints." },
                  ]}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Cluster settings</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Name" description="Lowercase letters, numbers, and hyphens (max 40 chars).">
                <Input value={id} onChange={({ detail }) => setId(detail.value)} placeholder="app-cache" />
              </FormField>
              <FormField label="Description - optional">
                <Input value={description} onChange={({ detail }) => setDescription(detail.value)} placeholder="Session and API cache" />
              </FormField>
            </ColumnLayout>

            {effectiveMode === "cluster" && (
              <ColumnLayout columns={3}>
                <FormField label="Node type">
                  <Select
                    selectedOption={{ label: nodeType, value: nodeType }}
                    onChange={({ detail }) => setNodeType(detail.selectedOption.value ?? "cache.t3.micro")}
                    options={CACHE_NODE_TYPES.map((t) => ({ label: t, value: t }))}
                  />
                </FormField>
                <FormField
                  label={engine === "memcached" ? "Number of nodes" : "Number of cache clusters (1 primary + replicas)"}
                  description={engine !== "memcached" ? "Set 2+ to get a live Reader replica endpoint." : undefined}
                >
                  <Input type="number" value={numNodes} onChange={({ detail }) => setNumNodes(detail.value)} />
                </FormField>
                <FormField label="Parameter group - optional">
                  <Select
                    selectedOption={parameterGroupName ? { label: parameterGroupName, value: parameterGroupName } : { label: "Default", value: "" }}
                    onChange={({ detail }) => setParameterGroupName(detail.selectedOption.value ?? "")}
                    options={[
                      { label: "Default", value: "" },
                      ...(opts?.parameterGroups ?? []).map((p) => ({ label: `${p.name} (${p.family})`, value: p.name })),
                    ]}
                  />
                </FormField>
              </ColumnLayout>
            )}

            <FormField label="Backup retention period (days)" description="0 disables automatic daily backups.">
              <Input type="number" value={snapshotRetention} onChange={({ detail }) => setSnapshotRetention(detail.value)} />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Connectivity</Header>}>
          <SpaceBetween size="m">
            {effectiveMode === "cluster" ? (
              <FormField label="Subnet group - optional">
                <Select
                  selectedOption={subnetGroupName ? { label: subnetGroupName, value: subnetGroupName } : { label: "Default VPC subnets", value: "" }}
                  onChange={({ detail }) => setSubnetGroupName(detail.selectedOption.value ?? "")}
                  options={[
                    { label: "Default VPC subnets", value: "" },
                    ...(opts?.subnetGroups ?? []).map((g) => ({ label: `${g.name} (${g.vpcId})`, value: g.name })),
                  ]}
                />
              </FormField>
            ) : (
              <FormField label="Subnets - optional">
                <Multiselect
                  selectedOptions={subnetIds.map((s) => ({ label: s, value: s }))}
                  onChange={({ detail }) => setSubnetIds(detail.selectedOptions.map((o) => o.value ?? ""))}
                  options={(opts?.subnets ?? []).map((s) => ({ label: `${s.id} (${s.az})`, value: s.id, description: s.cidr }))}
                  placeholder="Use default VPC subnets"
                />
              </FormField>
            )}

            <FormField label="Security groups - optional">
              <Multiselect
                selectedOptions={securityGroupIds.map((s) => ({ label: s, value: s }))}
                onChange={({ detail }) => setSecurityGroupIds(detail.selectedOptions.map((o) => o.value ?? ""))}
                options={(opts?.securityGroups ?? []).map((sg) => ({ label: `${sg.name} (${sg.id})`, value: sg.id }))}
                placeholder="Use default security group"
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
