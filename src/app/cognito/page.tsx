"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { cognitoCrumbs, identityPoolHref, userPoolHref } from "@/components/cognito";
import type { IdentityPoolSummary, UserPoolSummary } from "@/lib/cognito";

export default function CognitoDashboardPage() {
  useBreadcrumbs(cognitoCrumbs({ text: "Dashboard", href: "/cognito" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ userPools: UserPoolSummary[]; identityPools: IdentityPoolSummary[] }>(
    "/api/cognito/dashboard",
  );
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Authenticate users with user pools (real JWTs) and exchange identities for AWS credentials with identity pools."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => router.push("/cognito/identity-pools")}>Identity pools</Button>
            <Button variant="primary" onClick={() => router.push("/cognito/user-pools")}>
              User pools
            </Button>
          </SpaceBetween>
        }
      >
        Cognito dashboard
      </Header>
      <ColumnLayout columns={2}>
        <Container header={<Header variant="h2">User pools</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{data?.userPools.length ?? (isLoading ? "…" : 0)}</Box>
            {(data?.userPools ?? []).slice(0, 5).map((p) => (
              <ConsoleLink key={p.id} href={userPoolHref(p.id)}>
                {p.name}
              </ConsoleLink>
            ))}
            <ConsoleLink href="/cognito/user-pools">View user pools</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Identity pools</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{data?.identityPools.length ?? (isLoading ? "…" : 0)}</Box>
            {(data?.identityPools ?? []).slice(0, 5).map((p) => (
              <ConsoleLink key={p.id} href={identityPoolHref(p.id)}>
                {p.name}
              </ConsoleLink>
            ))}
            <ConsoleLink href="/cognito/identity-pools">View identity pools</ConsoleLink>
          </SpaceBetween>
        </Container>
      </ColumnLayout>
    </SpaceBetween>
  );
}
