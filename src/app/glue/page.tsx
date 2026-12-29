"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import {
  athenaEditorHref,
  glueCrumbs,
  GlueStateBadge,
  glueTableHref,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import type {
  GlueCrawlerItem,
  GlueDatabaseItem,
  GlueTableItem,
} from "@/lib/athena-glue";

interface GlueDashboardData {
  counts: {
    databases: number;
    tables: number;
    crawlers: number;
    jobs: number;
  };
  databases: GlueDatabaseItem[];
  tables: GlueTableItem[];
  crawlers: GlueCrawlerItem[];
}

export default function GlueDashboardPage() {
  useBreadcrumbs(glueCrumbs({ text: "Dashboard", href: "/glue" }));
  const router = useRouter();
  const run = useAction();
  const [seeding, setSeeding] = useState(false);

  const { data, isLoading, mutate } = useApi<GlueDashboardData>("/api/glue/dashboard");
  const counts = data?.counts;

  const seedDemo = async () => {
    setSeeding(true);
    const res = await run(
      () =>
        api<{ bucket: string; database: string; tables: string[] }>("/api/glue/dashboard", {
          method: "POST",
          body: JSON.stringify({ kind: "seed-demo" }),
        }),
      (r) => `Seeded S3 bucket ${r.bucket} and Glue database ${r.database} (${r.tables.join(", ")}).`,
    );
    setSeeding(false);
    if (res.ok) {
      refreshAthenaGlue();
      void mutate();
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Catalog S3 datasets as databases, tables, and partitions for Amazon Athena, and orchestrate crawlers and ETL jobs."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button loading={seeding} onClick={() => void seedDemo()}>
                Load sample data lake
              </Button>
              <Button onClick={() => router.push("/athena")}>Open Athena Query editor</Button>
              <Button variant="primary" onClick={() => router.push("/glue/tables")}>
                Add table
              </Button>
            </SpaceBetween>
          }
        >
          AWS Glue Data Catalog
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Resources summary</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            <Field label="Databases">
              <ConsoleLink href="/glue/databases">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.databases ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Tables">
              <ConsoleLink href="/glue/tables">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.tables ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="Crawlers">
              <ConsoleLink href="/glue/crawlers">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.crawlers ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
            <Field label="ETL jobs">
              <ConsoleLink href="/glue/jobs">
                <Box variant="awsui-value-large" tagOverride="span">
                  {counts?.jobs ?? "-"}
                </Box>
              </ConsoleLink>
            </Field>
          </ColumnLayout>
        </Container>

        <Table
          loading={isLoading}
          items={data?.tables ?? []}
          header={
            <Header
              variant="h2"
              counter={`(${counts?.tables ?? 0})`}
              actions={<Button onClick={() => router.push("/glue/tables")}>View all tables</Button>}
            >
              Data Catalog tables
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="l">
              <b>No tables cataloged</b>
              <Box variant="p" color="text-body-secondary">
                Load the sample data lake (CSV orders + JSON events) or create a custom S3 table.
              </Box>
              <Button loading={seeding} onClick={() => void seedDemo()}>
                Load sample data lake
              </Button>
            </Box>
          }
          columnDefinitions={[
            {
              id: "name",
              header: "Table",
              cell: (t) => <ConsoleLink href={glueTableHref(t.databaseName, t.name)}>{t.name}</ConsoleLink>,
            },
            { id: "db", header: "Database", cell: (t) => t.databaseName },
            { id: "format", header: "Classification", cell: (t) => t.classification.toUpperCase() },
            { id: "cols", header: "Columns", cell: (t) => t.columns.length },
            {
              id: "athena",
              header: "Query",
              cell: (t) => (
                <ConsoleLink href={athenaEditorHref({ database: t.databaseName, table: t.name })}>
                  Query in Athena
                </ConsoleLink>
              ),
            },
          ]}
        />

        <Table
          loading={isLoading}
          items={data?.crawlers ?? []}
          header={
            <Header
              variant="h2"
              counter={`(${counts?.crawlers ?? 0})`}
              actions={<Button onClick={() => router.push("/glue/crawlers")}>Manage crawlers</Button>}
            >
              Crawlers
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="m">
              No crawlers configured yet.
            </Box>
          }
          columnDefinitions={[
            { id: "name", header: "Crawler", cell: (c) => <b>{c.name}</b> },
            { id: "db", header: "Target database", cell: (c) => c.databaseName },
            { id: "state", header: "State", cell: (c) => <GlueStateBadge state={c.state} /> },
            { id: "last", header: "Last crawl", cell: (c) => c.lastCrawlStatus || "-" },
          ]}
        />
      </SpaceBetween>
    </ContentLayout>
  );
}
