"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { runtimeLabel } from "@/lib/lambda";

interface LayerVersion {
  version: number;
  arn: string;
  description: string;
  compatibleRuntimes: string[];
  compatibleArchitectures: string[];
  license?: string;
  createdDate?: string;
}

export default function LayerPage() {
  const { layer } = useParams<{ layer: string }>();
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Layers", href: "/lambda/layers" },
    { text: layer, href: `/lambda/layers/${layer}` },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ versions: LayerVersion[] }>(`/api/lambda/layers/${layer}`);
  const [selected, setSelected] = useState<LayerVersion[]>([]);
  const [deleting, setDeleting] = useState(false);
  const one = selected[0];
  return (
    <>
      <Table
        variant="full-page"
        loading={isLoading}
        items={data?.versions ?? []}
        trackBy="version"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.versions.length})` : undefined}
            description="Functions use a specific version of a layer. Deleting a version doesn't affect functions that already use it."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!one} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/lambda/layers/create")}>
                  Create version
                </Button>
              </SpaceBetween>
            }
          >
            {layer}
          </Header>
        }
        columnDefinitions={[
          { id: "version", header: "Version", cell: (v) => v.version },
          { id: "description", header: "Description", cell: (v) => v.description || "-" },
          { id: "runtimes", header: "Compatible runtimes", cell: (v) => v.compatibleRuntimes.map(runtimeLabel).join(", ") || "-" },
          { id: "arch", header: "Compatible architectures", cell: (v) => v.compatibleArchitectures.join(", ") || "-" },
          { id: "license", header: "License", cell: (v) => v.license || "-" },
          { id: "created", header: "Created", cell: (v) => formatDate(v.createdDate) },
          { id: "arn", header: "Version ARN", cell: (v) => v.arn },
        ]}
        empty={<Box textAlign="center" color="inherit">This layer has no versions.</Box>}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete version ${one?.version}`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/lambda/layers/${layer}?version=${one.version}`, { method: "DELETE" }),
            `Successfully deleted version ${one.version} of ${layer}.`,
          );
          if (done.ok) {
            setSelected([]);
            await invalidate("/api/lambda/layers");
            await mutate();
          }
        }}
      >
        <Box>Functions that already use this version keep working; it can&apos;t be added to more functions.</Box>
      </ConfirmModal>
    </>
  );
}
