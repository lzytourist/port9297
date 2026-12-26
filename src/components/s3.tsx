"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import { useApi } from "@/components/InstanceProvider";
import { baseName } from "@/lib/format";
import {
  CHECKSUM_FUNCTIONS,
  CHECKSUM_LABELS,
  metadataError,
  s3TagsError,
  STORAGE_CLASSES,
  SYSTEM_METADATA,
  type ChecksumFunction,
  type CopySettingsMode,
  type MetadataEntry,
  type ObjectSettings,
  type TagPair,
  type VersioningStatus,
} from "@/lib/s3";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

// ---------- Selection handed to action pages ----------

export interface Selection {
  bucket: string;
  prefix: string;
  keys: string[];
  prefixes: string[];
  versions: { key: string; versionId: string }[];
}

const SELECTION_KEY = "port9297.s3.selection";

/** Keeps the selected objects for the next page (Delete, Copy, Move, ...), as the console does. */
export function storeSelection(selection: Selection) {
  sessionStorage.setItem(SELECTION_KEY, JSON.stringify(selection));
}

export function readSelection(bucket: string): Selection | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SELECTION_KEY) ?? "null") as Selection | null;
    return s && s.bucket === bucket ? s : null;
  } catch {
    return null;
  }
}

const noSubscribe = () => () => {};

/**
 * The selection stored for this bucket's action page: undefined while rendering on the server,
 * null when there is none (the page then returns to the bucket).
 */
export function useSelection(bucket: string): Selection | null | undefined {
  const router = useRouter();
  const raw = useSyncExternalStore(
    noSubscribe,
    () => sessionStorage.getItem(SELECTION_KEY) ?? "",
    () => undefined,
  );
  const selection = useMemo(() => (raw === undefined ? undefined : readSelection(bucket)), [raw, bucket]);
  useEffect(() => {
    if (selection === null) router.replace(`/s3/buckets/${bucket}`);
  }, [selection, bucket, router]);
  return selection;
}

/** Rows for a "Specified objects" table. */
export function selectionRows(s: Selection) {
  return [
    ...s.prefixes.map((p) => ({ id: p, name: baseName(p), type: "Folder", version: "" })),
    ...s.keys.map((k) => ({ id: k, name: baseName(k), type: "Object", version: "" })),
    ...s.versions.map((v) => ({ id: `${v.key}@${v.versionId}`, name: baseName(v.key), type: "Object version", version: v.versionId })),
  ];
}

export function SelectionTable({ selection, title = "Specified objects" }: { selection: Selection; title?: string }) {
  const rows = selectionRows(selection);
  const hasVersions = selection.versions.length > 0;
  return (
    <Table
      items={rows}
      header={<Header counter={`(${rows.length})`}>{title}</Header>}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (r) => r.name },
        { id: "type", header: "Type", cell: (r) => r.type },
        ...(hasVersions ? [{ id: "version", header: "Version ID", cell: (r: (typeof rows)[number]) => r.version || "-" }] : []),
        { id: "path", header: "Path", cell: (r) => `s3://${selection.bucket}/${r.id.split("@")[0]}` },
      ]}
    />
  );
}

// ---------- Settings pieces ----------

export function S3TagsEditor({ tags, onChange, max }: { tags: TagPair[]; onChange: (tags: TagPair[]) => void; max: number }) {
  const error = s3TagsError(tags, max);
  return (
    <SpaceBetween size="s">
      <AttributeEditor
        items={tags}
        onAddButtonClick={() => onChange([...tags, { key: "", value: "" }])}
        onRemoveButtonClick={({ detail }) => onChange(tags.filter((_, i) => i !== detail.itemIndex))}
        addButtonText="Add tag"
        removeButtonText="Remove"
        disableAddButton={tags.length >= max}
        empty="No tags associated with the resource."
        additionalInfo={`You can add ${max - tags.length} more tags.`}
        definition={[
          {
            label: "Key",
            control: (item, i) => (
              <Input
                value={item.key}
                placeholder="Enter key"
                onChange={({ detail }) => onChange(tags.map((t, j) => (j === i ? { ...t, key: detail.value } : t)))}
              />
            ),
          },
          {
            label: "Value - optional",
            control: (item, i) => (
              <Input
                value={item.value}
                placeholder="Enter value"
                onChange={({ detail }) => onChange(tags.map((t, j) => (j === i ? { ...t, value: detail.value } : t)))}
              />
            ),
          },
        ]}
      />
      {error && tags.length > 0 && <StatusIndicator type="error">{error}</StatusIndicator>}
    </SpaceBetween>
  );
}

const SYSTEM_KEYS = Object.keys(SYSTEM_METADATA).map((k) => ({ value: k, label: k }));

export function MetadataEditor({ entries, onChange }: { entries: MetadataEntry[]; onChange: (m: MetadataEntry[]) => void }) {
  const error = metadataError(entries);
  const set = (i: number, patch: Partial<MetadataEntry>) => onChange(entries.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  return (
    <SpaceBetween size="s">
      <AttributeEditor
        items={entries}
        onAddButtonClick={() => onChange([...entries, { type: "System defined", key: "", value: "" }])}
        onRemoveButtonClick={({ detail }) => onChange(entries.filter((_, i) => i !== detail.itemIndex))}
        addButtonText="Add metadata"
        removeButtonText="Remove"
        empty="No metadata."
        definition={[
          {
            label: "Type",
            control: (m, i) => (
              <Select
                selectedOption={{ value: m.type, label: m.type }}
                options={[
                  { value: "System defined", label: "System defined" },
                  { value: "User defined", label: "User defined" },
                ]}
                onChange={({ detail }) => set(i, { type: detail.selectedOption.value as MetadataEntry["type"], key: "" })}
              />
            ),
          },
          {
            label: "Key",
            control: (m, i) =>
              m.type === "System defined" ? (
                <Select
                  selectedOption={m.key ? { value: m.key, label: m.key } : null}
                  placeholder="Choose key"
                  options={SYSTEM_KEYS}
                  onChange={({ detail }) => set(i, { key: detail.selectedOption.value! })}
                />
              ) : (
                <Input value={m.key} placeholder="x-amz-meta-" onChange={({ detail }) => set(i, { key: detail.value })} />
              ),
          },
          {
            label: "Value",
            control: (m, i) => <Input value={m.value} placeholder="Enter value" onChange={({ detail }) => set(i, { value: detail.value })} />,
          },
        ]}
      />
      {error && entries.length > 0 && <StatusIndicator type="error">{error}</StatusIndicator>}
    </SpaceBetween>
  );
}

export function StorageClassPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Table
      variant="embedded"
      items={STORAGE_CLASSES}
      trackBy="value"
      selectionType="single"
      selectedItems={STORAGE_CLASSES.filter((c) => c.value === value)}
      onSelectionChange={({ detail }) => onChange(detail.selectedItems[0].value)}
      columnDefinitions={[
        { id: "label", header: "Storage class", cell: (c) => c.label },
        { id: "description", header: "Designed for", cell: (c) => c.description },
      ]}
      ariaLabels={{ itemSelectionLabel: (_, c) => c.label, selectionGroupLabel: "Storage class" }}
    />
  );
}

export type EncryptionChoice = { mode: "bucket" } | { mode: "override"; type: "AES256" | "aws:kms"; kmsKeyId: string };

export const encryptionSetting = (c: EncryptionChoice): ObjectSettings["encryption"] =>
  c.mode === "bucket" ? undefined : { type: c.type, kmsKeyId: c.kmsKeyId || undefined };

/** "Server-side encryption settings" for an upload, copy or folder. */
export function EncryptionPicker({ value, onChange }: { value: EncryptionChoice; onChange: (c: EncryptionChoice) => void }) {
  const override = value.mode === "override" ? value : null;
  return (
    <SpaceBetween size="m">
      <FormField label="Server-side encryption">
        <RadioGroup
          value={value.mode}
          onChange={({ detail }) =>
            onChange(detail.value === "bucket" ? { mode: "bucket" } : { mode: "override", type: "AES256", kmsKeyId: "" })
          }
          items={[
            { value: "bucket", label: "Use bucket settings for default encryption" },
            { value: "override", label: "Override bucket settings for default encryption" },
          ]}
        />
      </FormField>
      {override && (
        <FormField label="Encryption type">
          <RadioGroup
            value={override.type}
            onChange={({ detail }) => onChange({ ...override, type: detail.value as "AES256" | "aws:kms" })}
            items={[
              { value: "AES256", label: "Server-side encryption with Amazon S3 managed keys (SSE-S3)" },
              { value: "aws:kms", label: "Server-side encryption with AWS Key Management Service keys (SSE-KMS)" },
            ]}
          />
        </FormField>
      )}
      {override?.type === "aws:kms" && (
        <KmsKeyField value={override.kmsKeyId} onChange={(kmsKeyId) => onChange({ ...override, kmsKeyId })} />
      )}
    </SpaceBetween>
  );
}

/** "AWS KMS key": the AWS managed key (aws/s3), or a key ARN typed in. */
export function KmsKeyField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [mode, setMode] = useState<"choose" | "arn">(value && value !== "alias/aws/s3" ? "arn" : "choose");
  return (
    <FormField label="AWS KMS key">
      <SpaceBetween size="s">
        <RadioGroup
          value={mode}
          onChange={({ detail }) => {
            setMode(detail.value as "choose" | "arn");
            onChange("");
          }}
          items={[
            { value: "choose", label: "Choose from your AWS KMS keys" },
            { value: "arn", label: "Enter AWS KMS key ARN" },
          ]}
        />
        {mode === "choose" ? (
          <Select
            selectedOption={{ value: "", label: "aws/s3", description: "AWS managed key" }}
            options={[{ value: "", label: "aws/s3", description: "AWS managed key" }]}
            onChange={() => onChange("")}
          />
        ) : (
          <Input value={value} placeholder="arn:aws:kms:region:account:key/key-id" onChange={({ detail }) => onChange(detail.value)} />
        )}
      </SpaceBetween>
    </FormField>
  );
}

export function ChecksumPicker({ value, onChange }: { value: ChecksumFunction | null; onChange: (v: ChecksumFunction | null) => void }) {
  return (
    <SpaceBetween size="s">
      <Toggle checked={value !== null} onChange={({ detail }) => onChange(detail.checked ? "CRC64NVME" : null)}>
        {value !== null ? "On" : "Off"}
      </Toggle>
      {value !== null && (
        <FormField label="Checksum function">
          <RadioGroup
            value={value}
            onChange={({ detail }) => onChange(detail.value as ChecksumFunction)}
            items={CHECKSUM_FUNCTIONS.map((f) => ({ value: f, label: CHECKSUM_LABELS[f] }))}
          />
        </FormField>
      )}
    </SpaceBetween>
  );
}

// ---------- Copy settings and destination ----------

export function CopySettings(props: {
  mode: CopySettingsMode;
  onMode: (m: CopySettingsMode) => void;
  storageClass: string;
  onStorageClass: (v: string) => void;
  encryption: EncryptionChoice;
  onEncryption: (c: EncryptionChoice) => void;
  tags: TagPair[];
  onTags: (t: TagPair[]) => void;
  metadata: MetadataEntry[];
  onMetadata: (m: MetadataEntry[]) => void;
}) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Additional copy settings</Header>}>
        <Tiles
          value={props.mode}
          onChange={({ detail }) => props.onMode(detail.value as CopySettingsMode)}
          columns={3}
          items={[
            { value: "source", label: "Copy source settings", description: "Copy metadata and tags from the source objects." },
            { value: "none", label: "Don't specify settings", description: "Use the destination's default settings, with no metadata or tags." },
            { value: "specify", label: "Specify settings", description: "Specify storage class, encryption, tags and metadata." },
          ]}
        />
      </Container>
      {props.mode === "specify" && (
        <>
          <Container header={<Header variant="h2">Storage class</Header>}>
            <StorageClassPicker value={props.storageClass} onChange={props.onStorageClass} />
          </Container>
          <Container header={<Header variant="h2">Server-side encryption</Header>}>
            <EncryptionPicker value={props.encryption} onChange={props.onEncryption} />
          </Container>
          <Container header={<Header variant="h2" description="Replaces the tags of the copied objects.">Tags - optional</Header>}>
            <S3TagsEditor tags={props.tags} onChange={props.onTags} max={10} />
          </Container>
          <Container header={<Header variant="h2" description="Replaces all metadata of the copied objects.">Metadata - optional</Header>}>
            <MetadataEditor entries={props.metadata} onChange={props.onMetadata} />
          </Container>
        </>
      )}
    </SpaceBetween>
  );
}

/** "Browse S3": choose a bucket and folder. */
export function BrowseS3Modal({ onChoose, onDismiss }: { onChoose: (path: string) => void; onDismiss: () => void }) {
  const [bucket, setBucket] = useState<string | null>(null);
  const [prefix, setPrefix] = useState("");
  const { data: buckets } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const { data: listing } = useApi<{ folders: string[] }>(
    bucket ? `/api/s3/buckets/${bucket}/objects?prefix=${encodeURIComponent(prefix)}` : null,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const items = bucket ? (listing?.folders ?? []).map((f) => ({ id: f, name: baseName(f) })) : (buckets?.buckets ?? []).map((b) => ({ id: b.name, name: b.name }));
  const current = bucket ? `s3://${bucket}/${prefix}` : "s3://";
  return (
    <Modal
      visible
      size="large"
      header="Choose destination"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!bucket && !selected}
              onClick={() => onChoose(selected ? (bucket ? `s3://${bucket}/${selected}` : `s3://${selected}/`) : current)}
            >
              Choose destination
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="s">
        <Box>
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              variant="inline-link"
              disabled={!bucket}
              onClick={() => {
                if (prefix) setPrefix(prefix.split("/").filter(Boolean).slice(0, -1).map((p) => `${p}/`).join(""));
                else setBucket(null);
                setSelected(null);
              }}
            >
              Up
            </Button>
            <code>{current}</code>
          </SpaceBetween>
        </Box>
        <Table
          variant="embedded"
          items={items}
          trackBy="id"
          selectionType="single"
          selectedItems={items.filter((i) => i.id === selected)}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems[0]?.id ?? null)}
          columnDefinitions={[
            {
              id: "name",
              header: bucket ? "Folder" : "Bucket",
              cell: (i) => (
                <Button
                  variant="inline-link"
                  onClick={() => {
                    if (bucket) setPrefix(i.id);
                    else setBucket(i.id);
                    setSelected(null);
                  }}
                >
                  {i.name}
                </Button>
              ),
            },
          ]}
          empty={<Box textAlign="center" color="inherit">{bucket ? "No folders" : "No buckets"}</Box>}
        />
      </SpaceBetween>
    </Modal>
  );
}

/** Parses "s3://bucket/folder/" into its parts. */
export function parseS3Path(path: string): { bucket: string; prefix: string } | null {
  const m = path.trim().match(/^s3:\/\/([^/]+)\/?(.*)$/);
  if (!m) return null;
  const prefix = m[2] && !m[2].endsWith("/") ? `${m[2]}/` : m[2];
  return { bucket: m[1], prefix };
}

/** Versioning status of a bucket, used by object pages for delete phrases and notices. */
export function useVersioning(bucket: string) {
  const { data } = useApi<{ versioning: VersioningStatus; objectLock: unknown }>(`/api/s3/buckets/${bucket}/settings?tab=properties`);
  return { versioning: data?.versioning, objectLock: data ? data.objectLock !== null : undefined };
}
