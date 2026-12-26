"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import Link from "@cloudscape-design/components/link";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { alarmHref, AlarmStateIndicator, cwCrumbs, dashboardHref } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { TYPE_LABELS } from "@/lib/cloudwatch";
import type { AlarmSummary } from "@/server/services/cloudwatch";

interface Overview {
  alarm: number;
  ok: number;
  insufficient: number;
  total: number;
  recent: AlarmSummary[];
  dashboards: { name: string; updated?: string }[];
  streams: number;
}

export default function CloudWatchOverview() {
  useBreadcrumbs(cwCrumbs(undefined, { text: "Overview", href: "/cloudwatch" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<Overview>("/api/cloudwatch/overview", { refreshInterval: 30000 });
  const count = (n: number | undefined, href: string, label: string) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <Link variant="awsui-value-large" href={href} onFollow={(e) => { e.preventDefault(); router.push(href); }}>
        {n ?? "-"}
      </Link>
    </div>
  );
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Monitor metrics, alarms, logs and dashboards for the resources in the emulator."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button onClick={() => router.push("/cloudwatch/dashboards")}>Dashboards</Button>
              <Button variant="primary" onClick={() => router.push("/cloudwatch/alarms/create")}>
                Create alarm
              </Button>
            </SpaceBetween>
          }
        >
          CloudWatch
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Alarms summary</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            {count(data?.alarm, "/cloudwatch/alarms?state=ALARM", "In alarm")}
            {count(data?.insufficient, "/cloudwatch/alarms?state=INSUFFICIENT_DATA", "Insufficient data")}
            {count(data?.ok, "/cloudwatch/alarms?state=OK", "OK")}
            {count(data?.total, "/cloudwatch/alarms", "All alarms")}
          </ColumnLayout>
        </Container>
        <Table
          loading={isLoading}
          items={data?.recent ?? []}
          header={<Header variant="h2" description="Alarms with the most recent state changes." actions={<Button onClick={() => router.push("/cloudwatch/alarms")}>View all alarms</Button>}>Recent alarms</Header>}
          columnDefinitions={[
            { id: "name", header: "Name", cell: (a) => <ConsoleLink href={alarmHref(a.name)}>{a.name}</ConsoleLink> },
            { id: "state", header: "State", cell: (a) => <AlarmStateIndicator state={a.state} /> },
            { id: "updated", header: "Last state update", cell: (a) => (a.stateUpdated ? formatDate(a.stateUpdated) : "-") },
            { id: "type", header: "Type", cell: (a) => TYPE_LABELS[a.type] },
            { id: "conditions", header: "Conditions", cell: (a) => a.conditions },
          ]}
          empty={<Box textAlign="center" color="inherit">No alarms yet.</Box>}
        />
        <ColumnLayout columns={2}>
          <Container header={<Header variant="h2" actions={<Button onClick={() => router.push("/cloudwatch/dashboards")}>View all</Button>}>Dashboards</Header>}>
            {data?.dashboards.length ? (
              <SpaceBetween size="xs">
                {data.dashboards.map((d) => (
                  <Box key={d.name}>
                    <ConsoleLink href={dashboardHref(d.name)}>{d.name}</ConsoleLink>
                    {d.updated && <Box variant="span" color="text-body-secondary" fontSize="body-s"> · updated {formatDate(d.updated)}</Box>}
                  </Box>
                ))}
              </SpaceBetween>
            ) : (
              <Box color="text-body-secondary">No dashboards.</Box>
            )}
          </Container>
          <Container header={<Header variant="h2">Explore</Header>}>
            <SpaceBetween size="xs">
              <ConsoleLink href="/cloudwatch/metrics">All metrics: browse, graph, math and Metrics Insights queries</ConsoleLink>
              <ConsoleLink href="/logs/groups">Log groups</ConsoleLink>
              <ConsoleLink href="/logs/insights">Logs Insights</ConsoleLink>
              <ConsoleLink href="/logs/contributor-insights">Contributor Insights</ConsoleLink>
              <ConsoleLink href="/cloudwatch/alarms/mute-rules">Alarm mute rules</ConsoleLink>
              <ConsoleLink href="/cloudwatch/metrics/streams">Metric streams ({data?.streams ?? 0})</ConsoleLink>
            </SpaceBetween>
          </Container>
        </ColumnLayout>
      </SpaceBetween>
    </ContentLayout>
  );
}
