"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { cacheHref, CacheStatusBadge, ecacheCrumbs, endpointText } from "@/components/elasticache";
import type { ElasticacheEventItem, ElasticacheResourceItem } from "@/lib/elasticache";
import { formatDate } from "@/lib/format";

interface DashboardPayload {
  counts: {
    totalCaches: number;
    valkeyRedis: number;
    serverless: number;
    memcached: number;
    snapshots: number;
    subnetGroups: number;
    parameterGroups: number;
  };
  caches: ElasticacheResourceItem[];
  events: ElasticacheEventItem[];
}

export default function ElastiCacheDashboardPage() {
  useBreadcrumbs(ecacheCrumbs({ text: "Dashboard", href: "/elasticache" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<DashboardPayload>("/api/elasticache/dashboard");
  const c = data?.counts;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Deploy Valkey, Redis OSS, Serverless, and Memcached caches with real local RESP TCP endpoints, primary-replica replication, and an interactive Command Runner."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => router.push("/elasticache/command-runner")}>Open Command Runner</Button>
            <Button variant="primary" onClick={() => router.push("/elasticache/caches/create")}>
              Create cache
            </Button>
          </SpaceBetween>
        }
      >
        ElastiCache dashboard
      </Header>

      <ColumnLayout columns={4}>
        <Container header={<Header variant="h2">Valkey &amp; Redis</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.valkeyRedis ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">{c?.serverless ?? 0} serverless</Box>
            <ConsoleLink href="/elasticache/caches">View caches</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Memcached</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.memcached ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">Node-based clusters</Box>
            <ConsoleLink href="/elasticache/caches">View caches</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Snapshots</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.snapshots ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">Manual &amp; serverless backups</Box>
            <ConsoleLink href="/elasticache/snapshots">View snapshots</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Subnet groups</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.subnetGroups ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">{c?.parameterGroups ?? 0} parameter groups</Box>
            <ConsoleLink href="/elasticache/subnet-groups">View subnet groups</ConsoleLink>
          </SpaceBetween>
        </Container>
      </ColumnLayout>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${data?.caches.length ?? 0})`}
            actions={<ConsoleLink href="/elasticache/caches">View all caches</ConsoleLink>}
          >
            Caches
          </Header>
        }
      >
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.caches ?? []}
          columnDefinitions={[
            { id: "id", header: "Name", cell: (x) => <ConsoleLink href={cacheHref(x.kind, x.id)}>{x.id}</ConsoleLink> },
            { id: "engine", header: "Engine", cell: (x) => x.engine },
            { id: "kind", header: "Deployment", cell: (x) => (x.kind === "serverless" ? "Serverless" : x.kind === "replication-group" ? "Replication group" : "Cluster") },
            { id: "status", header: "Status", cell: (x) => <CacheStatusBadge status={x.status} /> },
            { id: "primary", header: "Primary endpoint", cell: (x) => <Box variant="code">{endpointText(x.primaryEndpoint)}</Box> },
            { id: "reader", header: "Reader endpoint", cell: (x) => <Box variant="code">{endpointText(x.readerEndpoint)}</Box> },
          ]}
          empty="No caches yet. Create a Valkey or Redis cache to run live RESP commands."
        />
      </Container>

      <Container header={<Header variant="h2" counter={`(${data?.events.length ?? 0})`}>Recent events</Header>}>
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.events ?? []}
          columnDefinitions={[
            { id: "date", header: "Time", cell: (e) => (e.date ? formatDate(e.date) : "-") },
            { id: "source", header: "Source", cell: (e) => e.sourceId || "-" },
            { id: "type", header: "Type", cell: (e) => e.sourceType || "-" },
            { id: "message", header: "Message", cell: (e) => e.message },
          ]}
          empty="No recent ElastiCache events."
        />
      </Container>
    </SpaceBetween>
  );
}
