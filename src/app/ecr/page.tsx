"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  copyable,
  ecrCrumbs,
  ecrRepoHref,
  PushSampleImageModal,
  refreshContainers,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { EcrRepositorySummary } from "@/lib/containers";

export default function EcrRepositoriesPage() {
  useBreadcrumbs(ecrCrumbs({ text: "Private repositories", href: "/ecr" }));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ repositories: EcrRepositorySummary[] }>("/api/ecr/repositories");
  const [pushing, setPushing] = useState<EcrRepositorySummary | null>(null);
  const [deleting, setDeleting] = useState<EcrRepositorySummary | null>(null);

  const repos = data?.repositories ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(repos, {
    filtering: {
      filteringFunction: (r, text) => {
        const q = text.toLowerCase();
        return [r.name, r.uri, r.tagMutability, r.encryptionType].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No private repositories</b>
            <Box color="inherit">Create an Amazon ECR repository to store, tag, and deploy OCI container images.</Box>
            <Button onClick={() => router.push("/ecr/create")}>Create repository</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching repositories</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "name" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="name"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${repos.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setPushing(selected)}>
                  Push sample image
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/ecr/create")}>
                  Create repository
                </Button>
              </SpaceBetween>
            }
          >
            Private repositories
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find repositories" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Repository name", cell: (r) => <ConsoleLink href={ecrRepoHref(r.name)}>{r.name}</ConsoleLink> },
          { id: "uri", header: "URI", cell: (r) => copyable(r.uri) },
          { id: "mut", header: "Tag immutability", cell: (r) => (r.tagMutability === "IMMUTABLE" ? "Immutable" : "Mutable") },
          { id: "scan", header: "Scan on push", cell: (r) => (r.scanOnPush ? "Enabled" : "Disabled") },
          { id: "enc", header: "Encryption", cell: (r) => r.encryptionType },
          { id: "created", header: "Created", cell: (r) => formatDate(r.createdAt) },
        ]}
      />

      {pushing && (
        <PushSampleImageModal
          repositoryName={pushing.name}
          onDismiss={() => setPushing(null)}
          onDone={() => {
            setPushing(null);
            router.push(ecrRepoHref(pushing.name));
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete repository ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ecr/repository?name=${encodeURIComponent(deleting.name)}&force=true`, { method: "DELETE" }),
              `Repository ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshContainers();
            }
          }}
        >
          <Box>
            Force-delete repository <b>{deleting.name}</b> and all images stored in it?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
