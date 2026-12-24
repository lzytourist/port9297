"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field, SelectionTable, useSelection } from "@/components/s3";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { folderHref, pathCrumbs, s3Uri } from "@/lib/s3";

export default function CalculateSizePage() {
  const { bucket } = useParams<{ bucket: string }>();
  const router = useRouter();
  const run = useAction();
  const selection = useSelection(bucket);
  const [total, setTotal] = useState<{ objects: number; bytes: number } | null>(null);
  const prefix = selection?.prefix ?? "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: "Calculate total size", href: `/s3/buckets/${bucket}/calculate-size` }]);

  useEffect(() => {
    if (!selection) return;
    void run(() =>
      api<{ objects: number; bytes: number }>(`/api/s3/buckets/${bucket}/size`, {
        method: "POST",
        body: JSON.stringify({ keys: selection.keys, prefixes: selection.prefixes }),
      }),
    ).then((r) => r.ok && setTotal(r.value));
  }, [bucket, selection, run]);

  if (!selection) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  return (
    <ContentLayout header={<Header variant="h1">Calculate total size</Header>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Summary</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Source">{s3Uri(bucket, prefix)}</Field>
            <Field label="Total number of objects">{total ? total.objects : <StatusIndicator type="loading">Calculating</StatusIndicator>}</Field>
            <Field label="Total size">{total ? formatBytes(total.bytes) : <StatusIndicator type="loading">Calculating</StatusIndicator>}</Field>
          </ColumnLayout>
        </Container>
        <SelectionTable selection={selection} />
        <Box float="right">
          <Button variant="primary" onClick={() => router.push(folderHref(bucket, prefix))}>
            Close
          </Button>
        </Box>
      </SpaceBetween>
    </ContentLayout>
  );
}
