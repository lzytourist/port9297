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
import { cfCrumbs, CfStatusBadge, distHref, fnHref } from "@/components/cloudfront";
import type { CloudFrontFunctionItem, DistributionSummaryItem } from "@/lib/cloudfront";

interface DashboardData {
  counts: {
    distributions: number;
    enabledDistributions: number;
    functions: number;
    originAccessControls: number;
    issuedCertificates: number;
  };
  distributions: DistributionSummaryItem[];
  functions: CloudFrontFunctionItem[];
}

export default function CloudFrontDashboardPage() {
  useBreadcrumbs(cfCrumbs({ text: "Dashboard", href: "/cloudfront" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<DashboardData>("/api/cloudfront/dashboard");

  const counts = data?.counts;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Deliver S3 buckets, Application Load Balancers, and custom origins through a live local CloudFront HTTP edge with Origin Access Control, CloudFront Functions, and ACM certificates."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => router.push("/acm")}>Manage ACM certificates</Button>
            <Button variant="primary" onClick={() => router.push("/cloudfront/distributions/create")}>
              Create distribution
            </Button>
          </SpaceBetween>
        }
      >
        CloudFront dashboard
      </Header>

      <ColumnLayout columns={4} variant="default">
        <Container header={<Header variant="h2">Distributions</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{counts?.distributions ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">{counts?.enabledDistributions ?? 0} enabled</Box>
            <ConsoleLink href="/cloudfront/distributions">View distributions</ConsoleLink>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">CloudFront Functions</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{counts?.functions ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">cloudfront-js-2.0 edge functions</Box>
            <ConsoleLink href="/cloudfront/functions">View functions</ConsoleLink>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Origin access</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{counts?.originAccessControls ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">SigV4 Origin Access Controls</Box>
            <ConsoleLink href="/cloudfront/origin-access-controls">View OACs</ConsoleLink>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Issued ACM certs</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{counts?.issuedCertificates ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">Ready for custom HTTPS domains</Box>
            <ConsoleLink href="/acm">Open Certificate Manager</ConsoleLink>
          </SpaceBetween>
        </Container>
      </ColumnLayout>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${data?.distributions.length ?? 0})`}
            actions={<ConsoleLink href="/cloudfront/distributions">View all distributions</ConsoleLink>}
          >
            Recent distributions
          </Header>
        }
      >
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.distributions ?? []}
          columnDefinitions={[
            { id: "id", header: "ID", cell: (d) => <ConsoleLink href={distHref(d.id)}>{d.id}</ConsoleLink> },
            { id: "domain", header: "Local edge endpoint", cell: (d) => <Box variant="code">{d.domainName}</Box> },
            { id: "origin", header: "Primary origin", cell: (d) => d.primaryOriginDomain || "-" },
            { id: "aliases", header: "Alternate domains", cell: (d) => (d.aliases.length ? d.aliases.join(", ") : "-") },
            { id: "status", header: "Status", cell: (d) => <CfStatusBadge status={d.status} enabled={d.enabled} /> },
          ]}
          empty="No distributions yet. Create one to front an S3 bucket or ALB."
        />
      </Container>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${data?.functions.length ?? 0})`}
            actions={<ConsoleLink href="/cloudfront/functions">View all functions</ConsoleLink>}
          >
            CloudFront Functions
          </Header>
        }
      >
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.functions ?? []}
          columnDefinitions={[
            { id: "name", header: "Name", cell: (f) => <ConsoleLink href={fnHref(f.name)}>{f.name}</ConsoleLink> },
            { id: "stage", header: "Stage", cell: (f) => f.stage },
            { id: "runtime", header: "Runtime", cell: (f) => f.runtime },
            { id: "comment", header: "Description", cell: (f) => f.comment || "-" },
          ]}
          empty="No CloudFront Functions yet."
        />
      </Container>
    </SpaceBetween>
  );
}
