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
import { vpcCrumbs } from "@/components/vpc";
import { regionName } from "@/lib/regions";

type Counts = Record<"vpcs" | "subnets" | "routeTables" | "internetGateways" | "natGateways" | "elasticIps" | "securityGroups", number | null>;

export default function VpcDashboardPage() {
  useBreadcrumbs(vpcCrumbs());
  const router = useRouter();
  const { region } = useInstance();
  const { data, mutate } = useApi<Counts>("/api/vpc/dashboard");
  const tile = (label: string, value: number | null | undefined, href: string) => (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      {typeof value === "number" ? (
        <ConsoleLink href={href} fontSize="display-l">
          {String(value)}
        </ConsoleLink>
      ) : (
        <Box fontSize="display-l" fontWeight="light">
          {value === undefined ? "-" : "?"}
        </Box>
      )}
    </div>
  );
  return (
    <SpaceBetween size="l">
      <Header variant="h1">VPC dashboard</Header>
      <Container
        header={
          <Header
            variant="h2"
            description={`You are using the following resources in the ${regionName(region)} Region:`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button variant="primary" onClick={() => router.push("/vpc/vpcs/create")}>
                  Create VPC
                </Button>
              </SpaceBetween>
            }
          >
            Resources by Region
          </Header>
        }
      >
        <ColumnLayout columns={4} variant="text-grid" minColumnWidth={160}>
          {tile("VPCs", data?.vpcs, "/vpc/vpcs")}
          {tile("Subnets", data?.subnets, "/vpc/subnets")}
          {tile("Route tables", data?.routeTables, "/vpc/route-tables")}
          {tile("Internet gateways", data?.internetGateways, "/vpc/internet-gateways")}
          {tile("NAT gateways", data?.natGateways, "/vpc/nat-gateways")}
          {tile("Elastic IPs", data?.elasticIps, "/vpc/elastic-ips")}
          {tile("Security groups", data?.securityGroups, "/ec2/security-groups")}
        </ColumnLayout>
      </Container>
    </SpaceBetween>
  );
}
