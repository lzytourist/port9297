"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { rdsCrumbs } from "@/components/rds";
import { regionName } from "@/lib/regions";

type Counts = Record<
  "runningInstances" | "instances" | "clusters" | "manualSnapshots" | "systemSnapshots" | "subnetGroups" | "parameterGroups",
  number | null
>;

export default function RdsDashboardPage() {
  useBreadcrumbs(rdsCrumbs());
  const router = useRouter();
  const { region } = useInstance();
  const { data, mutate } = useApi<Counts>("/api/rds/dashboard");

  const tile = (label: string, value: number | null | undefined, href?: string) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      {href && typeof value === "number" ? (
        <ConsoleLink href={href} fontSize="display-l">
          {String(value)}
        </ConsoleLink>
      ) : (
        <Box fontSize="display-l" fontWeight="light">
          {value === undefined ? "-" : value === null ? "?" : value}
        </Box>
      )}
    </div>
  );

  return (
    <SpaceBetween size="l">
      <Header variant="h1">Aurora and RDS Dashboard</Header>
      <Container
        header={
          <Header
            variant="h2"
            description={`Resources in the ${regionName(region)} Region:`}
            actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />}
          >
            Resources
          </Header>
        }
      >
        <ColumnLayout columns={4} variant="text-grid" minColumnWidth={160}>
          {tile("DB instances (available)", data?.runningInstances, "/rds/databases")}
          {tile("DB instances", data?.instances, "/rds/databases")}
          {tile("DB clusters", data?.clusters, "/rds/databases")}
          {tile("Manual snapshots", data?.manualSnapshots, "/rds/snapshots")}
          {tile("System snapshots", data?.systemSnapshots, "/rds/snapshots")}
          {tile("Subnet groups", data?.subnetGroups, "/rds/subnet-groups")}
          {tile("Parameter groups", data?.parameterGroups, "/rds/parameter-groups")}
        </ColumnLayout>
      </Container>

      <Container header={<Header variant="h2">Create database</Header>}>
        <SpaceBetween size="s">
          <Box>
            Launch an Amazon Aurora cluster (PostgreSQL or MySQL compatible) or a standalone RDS DB instance (PostgreSQL, MySQL, or MariaDB) with VPC networking, Secrets Manager credentials, snapshots, and parameter groups.
          </Box>
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="primary" onClick={() => router.push("/rds/databases/create")}>
              Create database
            </Button>
            <Button onClick={() => router.push("/rds/query-editor")}>Open Query Editor</Button>
          </SpaceBetween>
          <Box color="text-body-secondary" fontSize="body-s">
            Aurora clusters created with RDS Data API enabled can be queried directly from Query Editor. DB instances in AWS Emulator also expose a local SQL endpoint on 127.0.0.1.
          </Box>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}
