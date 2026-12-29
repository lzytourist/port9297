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
import {
  healthCheckHref,
  HealthStatusIndicator,
  r53Crumbs,
  zoneHref,
} from "@/components/route53";
import {
  stripTrailingDot,
  type HealthCheckSummary,
  type HostedZoneSummary,
} from "@/lib/route53";

interface DashboardData {
  zones: HostedZoneSummary[];
  healthChecks: HealthCheckSummary[];
}

export default function Route53DashboardPage() {
  useBreadcrumbs(r53Crumbs());
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<DashboardData>("/api/route53/dashboard");

  const zones = data?.zones ?? [];
  const healthChecks = data?.healthChecks ?? [];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Manage public and private DNS hosted zones, routing policies, Alias records, TestDNSAnswer queries, and endpoint health checks."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => router.push("/route53/health-checks/create")}>Create health check</Button>
            <Button variant="primary" onClick={() => router.push("/route53/hosted-zones/create")}>
              Create hosted zone
            </Button>
          </SpaceBetween>
        }
      >
        Route 53 dashboard
      </Header>

      <Container header={<Header variant="h2">DNS management overview</Header>}>
        <ColumnLayout columns={2} variant="text-grid">
          <div>
            <Box variant="awsui-key-label">Hosted zones</Box>
            <div>
              <ConsoleLink href="/route53/hosted-zones">
                <Box variant="awsui-value-large" tagOverride="span">
                  {data ? zones.length : "…"}
                </Box>
              </ConsoleLink>
            </div>
            <Box variant="small" color="text-body-secondary">
              Public and VPC-associated private zones with Simple, Weighted, Latency, Failover, Multivalue, and Alias records.
            </Box>
          </div>
          <div>
            <Box variant="awsui-key-label">Health checks</Box>
            <div>
              <ConsoleLink href="/route53/health-checks">
                <Box variant="awsui-value-large" tagOverride="span">
                  {data ? healthChecks.length : "…"}
                </Box>
              </ConsoleLink>
            </div>
            <Box variant="small" color="text-body-secondary">
              Monitor HTTP, HTTPS, and TCP endpoints (including local ALB listeners) with regional checker observations and CloudWatch metrics.
            </Box>
          </div>
        </ColumnLayout>
      </Container>

      <Table
        items={zones.slice(0, 10)}
        loading={isLoading}
        trackBy="id"
        header={
          <Header
            variant="h2"
            counter={`(${zones.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => router.push("/route53/hosted-zones")}>View all</Button>
                <Button variant="primary" onClick={() => router.push("/route53/hosted-zones/create")}>
                  Create hosted zone
                </Button>
              </SpaceBetween>
            }
          >
            Hosted zones
          </Header>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Hosted zone name",
            cell: (z) => <ConsoleLink href={zoneHref(z.id)}>{stripTrailingDot(z.name)}</ConsoleLink>,
          },
          { id: "type", header: "Type", cell: (z) => (z.privateZone ? "Private" : "Public") },
          { id: "count", header: "Records", cell: (z) => String(z.recordCount) },
          { id: "comment", header: "Description", cell: (z) => z.comment || "-" },
          { id: "id", header: "Hosted zone ID", cell: (z) => z.id },
        ]}
        empty={
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <b>No hosted zones yet</b>
              <Button onClick={() => router.push("/route53/hosted-zones/create")}>Create hosted zone</Button>
            </SpaceBetween>
          </Box>
        }
      />

      <Table
        items={healthChecks.slice(0, 10)}
        loading={isLoading}
        trackBy="id"
        header={
          <Header
            variant="h2"
            counter={`(${healthChecks.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => router.push("/route53/health-checks")}>View all</Button>
                <Button variant="primary" onClick={() => router.push("/route53/health-checks/create")}>
                  Create health check
                </Button>
              </SpaceBetween>
            }
          >
            Health checks
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (h) => <ConsoleLink href={healthCheckHref(h.id)}>{h.name}</ConsoleLink> },
          {
            id: "status",
            header: "Status",
            cell: (h) => (
              <SpaceBetween direction="horizontal" size="xs">
                <HealthStatusIndicator status={h.overallStatus} />
                {h.totalCheckers > 0 && (
                  <Box variant="small" color="text-body-secondary">
                    ({h.healthyCheckers}/{h.totalCheckers})
                  </Box>
                )}
              </SpaceBetween>
            ),
          },
          { id: "type", header: "Protocol", cell: (h) => h.type },
          {
            id: "target",
            header: "Endpoint",
            cell: (h) => `${h.ipAddress || h.fqdn || "-"}:${h.port}${h.resourcePath || ""}`,
          },
          { id: "interval", header: "Interval", cell: (h) => `${h.requestInterval}s` },
        ]}
        empty={
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <b>No health checks yet</b>
              <Button onClick={() => router.push("/route53/health-checks/create")}>Create health check</Button>
            </SpaceBetween>
          </Box>
        }
      />
    </SpaceBetween>
  );
}
