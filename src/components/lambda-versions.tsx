"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { refreshFunction } from "@/components/lambda";
import { PublishVersionModal } from "@/components/lambda-function";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { functionHref, type Alias, type Version } from "@/lib/lambda";

export function VersionsTab({ name }: { name: string }) {
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ versions: Version[] }>(`/api/lambda/functions/${name}/versions`);
  const { data: aliases } = useApi<{ aliases: Alias[] }>(`/api/lambda/functions/${name}/aliases`);
  const [selected, setSelected] = useState<Version[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const aliasesOf = (v: string) =>
    (aliases?.aliases ?? []).filter((a) => a.version === v || a.additional?.version === v).map((a) => a.name).join(", ") || "-";
  const one = selected[0];
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.versions ?? []}
        trackBy="version"
        selectionType="single"
        isItemDisabled={(v) => v.version === "$LATEST"}
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${data.versions.length})` : undefined}
            description="A version is a snapshot of your function's code and configuration. $LATEST is the version you edit."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!one} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => setPublishing(true)}>
                  Publish new version
                </Button>
              </SpaceBetween>
            }
          >
            Versions
          </Header>
        }
        columnDefinitions={[
          {
            id: "version",
            header: "Version",
            cell: (v) => (v.version === "$LATEST" ? "$LATEST" : <ConsoleLink href={functionHref(name, undefined, v.version)}>{v.version}</ConsoleLink>),
          },
          { id: "aliases", header: "Aliases", cell: (v) => aliasesOf(v.version) },
          { id: "description", header: "Description", cell: (v) => v.description || "-" },
          { id: "modified", header: "Last modified", cell: (v) => formatDate(v.lastModified) },
        ]}
        empty={<Box textAlign="center" color="inherit">No versions</Box>}
      />
      {publishing && <PublishVersionModal name={name} onDismiss={() => setPublishing(false)} />}
      <ConfirmModal
        visible={deleting}
        title={`Delete version ${one?.version}`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/lambda/functions/${name}?qualifier=${one.version}`, { method: "DELETE" }),
            `Successfully deleted version ${one.version}.`,
          );
          if (done.ok) {
            setSelected([]);
            await refreshFunction(name);
          }
        }}
      >
        <Box>Deleting a version can&apos;t be undone. Aliases that point at it must be changed first.</Box>
      </ConfirmModal>
    </>
  );
}

const pct = (w: number) => `${Math.round(w * 1000) / 10}%`;

export function AliasesTab({ name }: { name: string }) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ aliases: Alias[] }>(`/api/lambda/functions/${name}/aliases`);
  const [selected, setSelected] = useState<Alias[]>([]);
  const [deleting, setDeleting] = useState(false);
  const one = selected[0];
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.aliases ?? []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${data.aliases.length})` : undefined}
            description="An alias is a pointer to one or two versions. Invoke the alias's ARN to run the version it points to."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!one} onClick={() => router.push(`/lambda/functions/${name}/alias?name=${encodeURIComponent(one.name)}`)}>
                  Edit
                </Button>
                <Button disabled={!one} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push(`/lambda/functions/${name}/alias`)}>
                  Create alias
                </Button>
              </SpaceBetween>
            }
          >
            Aliases
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (a) => <ConsoleLink href={functionHref(name, undefined, a.name)}>{a.name}</ConsoleLink> },
          {
            id: "versions",
            header: "Versions",
            cell: (a) =>
              a.additional
                ? `${a.version} (${pct(1 - a.additional.weight)}), ${a.additional.version} (${pct(a.additional.weight)})`
                : a.version,
          },
          { id: "description", header: "Description", cell: (a) => a.description || "-" },
          { id: "arn", header: "Alias ARN", cell: (a) => a.arn },
        ]}
        empty={<Box textAlign="center" color="inherit">No aliases</Box>}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete alias ${one?.name}`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/lambda/functions/${name}/aliases?alias=${encodeURIComponent(one.name)}`, { method: "DELETE" }),
            `Successfully deleted alias ${one.name}.`,
          );
          if (done.ok) {
            setSelected([]);
            await refreshFunction(name);
          }
        }}
      >
        <Box>Anything that invokes the alias&apos;s ARN stops working when it&apos;s deleted.</Box>
      </ConfirmModal>
    </>
  );
}
