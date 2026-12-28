"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs } from "@/components/ec2";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { regionName } from "@/lib/regions";

type Counts = Record<
  "running" | "instances" | "launchTemplates" | "keyPairs" | "securityGroups" | "volumes" | "snapshots" | "images" | "loadBalancers" | "targetGroups" | "autoScalingGroups",
  number | null
>;

export default function Ec2DashboardPage() {
  useBreadcrumbs(ec2Crumbs());
  const router = useRouter();
  const { region } = useInstance();
  const { data, mutate } = useApi<Counts>("/api/ec2/dashboard");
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
      <Header variant="h1">EC2 Dashboard</Header>
      <Container
        header={
          <Header variant="h2" description={`You are using the following EC2 resources in the ${regionName(region)} Region:`} actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />}>
            Resources
          </Header>
        }
      >
        <ColumnLayout columns={4} variant="text-grid" minColumnWidth={160}>
          {tile("Instances (running)", data?.running, "/ec2/instances")}
          {tile("Instances", data?.instances, "/ec2/instances")}
          {tile("Launch templates", data?.launchTemplates, "/ec2/launch-templates")}
          {tile("AMIs", data?.images, "/ec2/images")}
          {tile("Key pairs", data?.keyPairs, "/ec2/key-pairs")}
          {tile("Security groups", data?.securityGroups, "/ec2/security-groups")}
          {tile("Load balancers", data?.loadBalancers, "/ec2/load-balancers")}
          {tile("Target groups", data?.targetGroups, "/ec2/target-groups")}
          {tile("Auto Scaling groups", data?.autoScalingGroups, "/ec2/auto-scaling")}
          {tile("Volumes", data?.volumes)}
          {tile("Snapshots", data?.snapshots)}
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Launch instance</Header>}>
        <SpaceBetween size="s">
          <Box>Launch a virtual server: choose an AMI and an instance type, a key pair to log in with, and the security group that controls its traffic.</Box>
          <Box>
            <Button variant="primary" onClick={() => router.push("/ec2/instances/launch")}>
              Launch instance
            </Button>
          </Box>
          <Box color="text-body-secondary" fontSize="body-s">
            Instances in the emulator are simulated: they move through states, get IP addresses and boot logs, but don&apos;t run an operating system you can log in to.
          </Box>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}
