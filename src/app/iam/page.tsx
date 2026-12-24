"use client";

import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink, NotEnforcedNotice } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";

function Count({ label, href, count }: { label: string; href: string; count?: number }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <ConsoleLink href={href}>
        <Box variant="awsui-value-large" tagOverride="span">
          {count ?? "-"}
        </Box>
      </ConsoleLink>
    </div>
  );
}

export default function IamDashboard() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Dashboard", href: "/iam" },
  ]);
  const users = useApi<{ users: unknown[] }>("/api/iam/users");
  const roles = useApi<{ roles: unknown[] }>("/api/iam/roles");
  const policies = useApi<{ policies: unknown[] }>("/api/iam/policies");

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Identity and Access Management controls who can do what with your resources.">
          IAM dashboard
        </Header>
      }
    >
      <SpaceBetween size="l">
        <NotEnforcedNotice />
        <Container header={<Header variant="h2">IAM resources</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Count label="Users" href="/iam/users" count={users.data?.users.length} />
            <Count label="Roles" href="/iam/roles" count={roles.data?.roles.length} />
            <Count label="Customer managed policies" href="/iam/policies" count={policies.data?.policies.length} />
          </ColumnLayout>
        </Container>
        <Container header={<Header variant="h2">Concepts</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Box variant="p">
              <b>Users</b> are people or programs with long-term credentials: a password for the console, or access
              keys for the CLI and SDKs.
            </Box>
            <Box variant="p">
              <b>Roles</b> have no long-term credentials. A trusted service, like Lambda, assumes a role and receives
              temporary credentials.
            </Box>
            <Box variant="p">
              <b>Policies</b> are JSON documents that allow or deny actions on resources. Attach them to users and
              roles to grant permissions.
            </Box>
          </ColumnLayout>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
