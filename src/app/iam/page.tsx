"use client";

import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink, Field, NotEnforcedNotice } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { ACCOUNT_ID } from "@/lib/iam";

interface Summary {
  groups: number;
  users: number;
  roles: number;
  policies: number;
  providers: number;
}

function Count({ label, href, count }: { label: string; href?: string; count?: number }) {
  const value = (
    <Box variant="awsui-value-large" tagOverride="span">
      {count ?? "-"}
    </Box>
  );
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{href ? <ConsoleLink href={href}>{value}</ConsoleLink> : value}</div>
    </div>
  );
}

export default function IamDashboard() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Dashboard", href: "/iam" },
  ]);
  const { data } = useApi<Summary>("/api/iam/summary");
  return (
    <ContentLayout header={<Header variant="h1">IAM Dashboard</Header>}>
      <SpaceBetween size="l">
        <NotEnforcedNotice />
        <Container header={<Header variant="h2" description="Resources in this AWS account">IAM resources</Header>}>
          <ColumnLayout columns={5} variant="text-grid">
            <Count label="User groups" href="/iam/groups" count={data?.groups} />
            <Count label="Users" href="/iam/users" count={data?.users} />
            <Count label="Roles" href="/iam/roles" count={data?.roles} />
            <Count label="Policies" href="/iam/policies" count={data?.policies} />
            <Count label="Identity providers" count={data?.providers} />
          </ColumnLayout>
        </Container>
        <Container header={<Header variant="h2">AWS Account</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Account ID">{ACCOUNT_ID}</Field>
          </ColumnLayout>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
