"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { runtimeLabel } from "@/lib/lambda";

interface Layer {
  name: string;
  arn: string;
  latestVersion: number;
  description: string;
  compatibleRuntimes: string[];
  compatibleArchitectures: string[];
  createdDate?: string;
}

export default function LayersPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Layers", href: "/lambda/layers" },
  ]);
  const router = useRouter();
  const { data, error, isLoading, mutate } = useApi<{ layers: Layer[] }>("/api/lambda/layers");
  return (
    <Table
      variant="full-page"
      loading={isLoading}
      loadingText="Loading layers"
      items={data?.layers ?? []}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.layers.length})` : undefined}
          description="A layer is a .zip file archive that contains libraries, a custom runtime, or other dependencies that functions can share."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/lambda/layers/create")}>
                Create layer
              </Button>
            </SpaceBetween>
          }
        >
          Layers
        </Header>
      }
      columnDefinitions={[
        { id: "name", header: "Name", cell: (l) => <ConsoleLink href={`/lambda/layers/${l.name}`}>{l.name}</ConsoleLink> },
        { id: "version", header: "Version", cell: (l) => l.latestVersion },
        { id: "description", header: "Description", cell: (l) => l.description || "-" },
        { id: "runtimes", header: "Compatible runtimes", cell: (l) => l.compatibleRuntimes.map(runtimeLabel).join(", ") || "-" },
        { id: "arch", header: "Compatible architectures", cell: (l) => l.compatibleArchitectures.join(", ") || "-" },
        { id: "created", header: "Created", cell: (l) => formatDate(l.createdDate) },
      ]}
      empty={
        error ? (
          <Box textAlign="center" color="text-status-error">
            {error.message}
          </Box>
        ) : (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No layers</b>
              <Box color="inherit">You don&apos;t have any layers.</Box>
              <Button onClick={() => router.push("/lambda/layers/create")}>Create layer</Button>
            </SpaceBetween>
          </Box>
        )
      }
    />
  );
}
