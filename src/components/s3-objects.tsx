"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import Toggle from "@cloudscape-design/components/toggle";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, usePageChrome } from "@/components/PageChrome";
import { PresignModal } from "@/components/s3-object";
import { storeSelection, useVersioning } from "@/components/s3";
import { api } from "@/lib/api";
import { baseName, fileType, formatBytes, formatDate } from "@/lib/format";
import { folderHref, objectHref, objectUrl, s3Uri, storageClassLabel } from "@/lib/s3";

interface ObjectRow {
  key: string;
  size: number;
  lastModified?: string;
  storageClass?: string;
  versionId?: string;
  isLatest?: boolean;
  deleteMarker?: boolean;
}

interface Listing {
  folders: string[];
  objects: ObjectRow[];
  nextToken?: string;
}

type Row = { kind: "folder"; id: string; key: string } | ({ kind: "object"; id: string } & ObjectRow);

export function downloadHref(port: number | null | undefined, region: string, bucket: string, key: string, opts: { versionId?: string; inline?: boolean } = {}) {
  if (!port) return undefined;
  return `/api/s3/buckets/${bucket}/download?key=${encodeURIComponent(key)}&port=${port}&region=${region}${
    opts.versionId ? `&versionId=${encodeURIComponent(opts.versionId)}` : ""
  }${opts.inline ? "&inline=1" : ""}`;
}

export function ObjectsTab({ bucket, prefix }: { bucket: string; prefix: string }) {
  const router = useRouter();
  const run = useAction();
  const { flash } = usePageChrome();
  const { port, region } = useInstance();
  const { versioning } = useVersioning(bucket);
  const [showVersions, setShowVersions] = useState(false);
  const [extraPages, setExtraPages] = useState<Listing[]>([]);
  const [selected, setSelected] = useState<Row[]>([]);
  const [filter, setFilter] = useState("");
  const [presigning, setPresigning] = useState<Row | null>(null);

  const versions = showVersions && versioning !== undefined && versioning !== "Unversioned";
  const path = `/api/s3/buckets/${bucket}/objects?prefix=${encodeURIComponent(prefix)}${versions ? "&versions=1" : ""}`;
  const { data, isLoading, mutate, error } = useApi<Listing>(path);

  const rows: Row[] = useMemo(() => {
    const pages = data ? [data, ...extraPages] : [];
    const all: Row[] = [
      ...pages.flatMap((p) => p.folders.map((key) => ({ kind: "folder" as const, id: key, key }))),
      ...pages.flatMap((p) => p.objects.map((o) => ({ kind: "object" as const, id: `${o.key}@${o.versionId ?? ""}`, ...o }))),
    ];
    // Like the console, the filter matches names that start with the text.
    const needle = filter.toLowerCase();
    return needle ? all.filter((r) => baseName(r.key).toLowerCase().startsWith(needle)) : all;
  }, [data, extraPages, filter]);
  const nextToken = (extraPages.at(-1) ?? data)?.nextToken;

  const refresh = async () => {
    setExtraPages([]);
    setSelected([]);
    await mutate();
  };

  const one = selected.length === 1 ? selected[0] : null;
  const oneObject = one?.kind === "object" && !one.deleteMarker ? one : null;
  const objectPage = (r: Row & { kind: "object" }) => objectHref(bucket, r.key, versions ? r.versionId : undefined);

  /** Hands the selection to an action page. */
  const goWith = (page: string) => {
    storeSelection({
      bucket,
      prefix,
      keys: versions ? [] : selected.filter((r) => r.kind === "object").map((r) => r.key),
      prefixes: selected.filter((r) => r.kind === "folder").map((r) => r.key),
      versions: versions
        ? selected.flatMap((r) => (r.kind === "object" && r.versionId ? [{ key: r.key, versionId: r.versionId }] : []))
        : [],
    });
    router.push(`/s3/buckets/${bucket}/${page}`);
  };

  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    flash({ type: "success", content: `Copied ${what}.` });
  };

  return (
    <>
      <Table
        loading={isLoading}
        loadingText="Loading objects"
        items={rows}
        trackBy="id"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${rows.length}${nextToken ? "+" : ""})` : undefined}
            description="Objects are the fundamental entities stored in Amazon S3. You can use Amazon S3 inventory to get a list of all objects in your bucket. For others to access your objects, you'll need to explicitly grant them permissions."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
                <Button iconName="copy" disabled={!one} onClick={() => copy(s3Uri(bucket, one!.key), "S3 URI")}>
                  Copy S3 URI
                </Button>
                <Button iconName="copy" disabled={!oneObject} onClick={() => copy(objectUrl(port, bucket, oneObject!.key), "URL")}>
                  Copy URL
                </Button>
                <Button
                  iconName="download"
                  disabled={!oneObject}
                  href={oneObject ? downloadHref(port, region, bucket, oneObject.key, { versionId: oneObject.versionId }) : undefined}
                >
                  Download
                </Button>
                <Button
                  iconName="external"
                  disabled={!oneObject}
                  target="_blank"
                  href={oneObject ? downloadHref(port, region, bucket, oneObject.key, { versionId: oneObject.versionId, inline: true }) : undefined}
                >
                  Open
                </Button>
                <Button disabled={selected.length === 0} onClick={() => goWith("delete-objects")}>
                  Delete
                </Button>
                <ButtonDropdown
                  disabled={selected.length === 0}
                  items={[
                    { id: "copy", text: "Copy", disabled: versions },
                    { id: "move", text: "Move", disabled: versions },
                    { id: "rename", text: "Rename object", disabled: !oneObject || versions },
                    { id: "size", text: "Calculate total size", disabled: versions },
                    { id: "storage", text: "Edit storage class", disabled: !oneObject || versions },
                    { id: "encryption", text: "Edit server-side encryption", disabled: !oneObject || versions },
                    { id: "metadata", text: "Edit metadata", disabled: !oneObject || versions },
                    { id: "tags", text: "Edit tags", disabled: !oneObject },
                    { id: "presign", text: "Share with a presigned URL", disabled: !oneObject },
                  ]}
                  onItemClick={({ detail }) => {
                    const id = detail.id;
                    if (id === "presign") setPresigning(oneObject);
                    else if (id === "copy" || id === "move") goWith(`copy?mode=${id}`);
                    else if (id === "rename") goWith("rename");
                    else if (id === "size") goWith("calculate-size");
                    else if (oneObject) {
                      const page = { storage: "edit-storage-class", encryption: "edit-encryption", metadata: "edit-metadata", tags: "edit-tags" }[id];
                      router.push(`/s3/buckets/${bucket}/object/${page}?key=${encodeURIComponent(oneObject.key)}${oneObject.versionId && versions ? `&versionId=${encodeURIComponent(oneObject.versionId)}` : ""}`);
                    }
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button onClick={() => router.push(`/s3/buckets/${bucket}/create-folder?prefix=${encodeURIComponent(prefix)}`)}>
                  Create folder
                </Button>
                <Button variant="primary" iconName="upload" onClick={() => router.push(`/s3/buckets/${bucket}/upload?prefix=${encodeURIComponent(prefix)}`)}>
                  Upload
                </Button>
              </SpaceBetween>
            }
          >
            Objects
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="l" alignItems="center">
            <TextFilter
              filteringText={filter}
              onChange={({ detail }) => setFilter(detail.filteringText)}
              filteringPlaceholder="Find objects by prefix"
            />
            {versioning !== undefined && versioning !== "Unversioned" && (
              <Toggle
                checked={showVersions}
                onChange={({ detail }) => {
                  setShowVersions(detail.checked);
                  setSelected([]);
                  setExtraPages([]);
                }}
              >
                Show versions
              </Toggle>
            )}
          </SpaceBetween>
        }
        footer={
          nextToken ? (
            <Box textAlign="center">
              <Button
                onClick={async () => {
                  const page = await run(() => api<Listing>(`${path}&token=${encodeURIComponent(nextToken)}`));
                  if (page.ok) setExtraPages((p) => [...p, page.value]);
                }}
              >
                Load more
              </Button>
            </Box>
          ) : undefined
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Name",
            cell: (r) =>
              r.kind === "folder" ? (
                <ConsoleLink href={folderHref(bucket, r.key)}>{baseName(r.key)}</ConsoleLink>
              ) : r.deleteMarker ? (
                baseName(r.key)
              ) : (
                <ConsoleLink href={objectPage(r)}>{baseName(r.key)}</ConsoleLink>
              ),
          },
          {
            id: "type",
            header: "Type",
            cell: (r) => (r.kind === "folder" ? "Folder" : r.deleteMarker ? "Delete marker" : fileType(r.key)),
          },
          ...(versions
            ? [
                {
                  id: "version",
                  header: "Version ID",
                  cell: (r: Row) =>
                    r.kind === "object" ? `${r.versionId ?? "null"}${r.isLatest ? " (Current version)" : ""}` : "-",
                },
              ]
            : []),
          { id: "modified", header: "Last modified", cell: (r) => (r.kind === "object" ? formatDate(r.lastModified) : "-") },
          { id: "size", header: "Size", cell: (r) => (r.kind === "object" && !r.deleteMarker ? formatBytes(r.size) : "-") },
          {
            id: "class",
            header: "Storage class",
            cell: (r) => (r.kind === "object" && !r.deleteMarker ? storageClassLabel(r.storageClass) : "-"),
          },
        ]}
        empty={
          error ? (
            <Box textAlign="center" color="text-status-error">
              {error.message}
            </Box>
          ) : (
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xs">
                <b>No objects</b>
                <Box variant="p" color="inherit">
                  You don&apos;t have any objects in this {prefix ? "folder" : "bucket"}.
                </Box>
                <Button onClick={() => router.push(`/s3/buckets/${bucket}/upload?prefix=${encodeURIComponent(prefix)}`)}>Upload</Button>
              </SpaceBetween>
            </Box>
          )
        }
      />
      {presigning?.kind === "object" && (
        <PresignModal
          bucket={bucket}
          objectKey={presigning.key}
          versionId={versions ? presigning.versionId : undefined}
          onDismiss={() => setPresigning(null)}
        />
      )}
    </>
  );
}
