"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ec2Crumbs, imageHref, TagsModal, TagsTable, useAccount } from "@/components/ec2";
import { DeregisterModal } from "@/components/ec2-images";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { formatDate } from "@/lib/format";
import type { Image } from "@/lib/ec2";

export default function ImagePage() {
  return (
    <Suspense>
      <ImageView />
    </Suspense>
  );
}

function ImageView() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [action, setAction] = useState<"deregister" | "tags" | null>(null);
  const account = useAccount();
  const { data: i, error, isLoading, mutate } = useApi<Image>(id ? `/api/ec2/image?id=${encodeURIComponent(id)}` : null, {
    refreshInterval: (d) => (d?.state === "pending" ? 2000 : 0),
  });
  useBreadcrumbs(ec2Crumbs("images", { text: id, href: imageHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading AMI</StatusIndicator>;
  if (error || !i) return <Alert type="error" header="Couldn't load the AMI">{error?.message}</Alert>;
  const mine = i.ownerId === account;
  const refresh = () => Promise.all([mutate(), invalidate("/api/ec2/images")]);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button variant="primary" disabled={i.state !== "available"} onClick={() => router.push(`/ec2/instances/launch?ami=${i.id}`)}>
              Launch instance from AMI
            </Button>
            {mine && (
              <ButtonDropdown
                items={[
                  { id: "deregister", text: "Deregister AMI" },
                  { id: "tags", text: "Manage tags" },
                ]}
                onItemClick={({ detail }) => setAction(detail.id as "deregister" | "tags")}
              >
                Actions
              </ButtonDropdown>
            )}
          </SpaceBetween>
        }
      >
        Image summary for {i.id}
      </Header>
      <Container>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="AMI ID">{i.id}</Field>
          <Field label="AMI name">{i.name}</Field>
          <Field label="Owner account ID">{i.ownerId}</Field>
          <Field label="Status">
            <StatusIndicator type={i.state === "available" ? "success" : i.state === "pending" ? "pending" : "error"}>{i.state === "available" ? "Available" : i.state}</StatusIndicator>
          </Field>
          <Field label="Source">{i.location ?? "-"}</Field>
          <Field label="Description">{i.description || "-"}</Field>
          <Field label="Visibility">{i.public ? "Public" : "Private"}</Field>
          <Field label="Platform details">{i.platformDetails}</Field>
          <Field label="Architecture">{i.architecture}</Field>
          <Field label="Creation date">{formatDate(i.createdAt)}</Field>
          <Field label="Root device name">{i.rootDeviceName ?? "-"}</Field>
          <Field label="Root device type">{i.rootDeviceType}</Field>
          <Field label="Virtualization type">{i.virtualization}</Field>
          <Field label="Boot mode">{i.bootMode ?? "-"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "storage",
            label: "Storage",
            content: (
              <Table
                header={<Header variant="h2">Block devices</Header>}
                items={i.blockDevices}
                columnDefinitions={[
                  { id: "device", header: "Device name", cell: (b) => b.device },
                  { id: "snapshot", header: "Snapshot ID", cell: (b) => b.snapshotId ?? "-" },
                  { id: "size", header: "Size (GiB)", cell: (b) => b.size ?? "-" },
                  { id: "type", header: "Volume type", cell: (b) => b.volumeType ?? "-" },
                  { id: "delete", header: "Delete on termination", cell: (b) => (b.deleteOnTermination ? "Yes" : "No") },
                  { id: "encrypted", header: "Encrypted", cell: (b) => (b.encrypted ? "Yes" : "No") },
                ]}
                empty={<Box textAlign="center">No block devices</Box>}
              />
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTable tags={i.tags} onManage={mine ? () => setAction("tags") : undefined} /> },
        ]}
      />
      {action === "deregister" && <DeregisterModal image={i} onDismiss={() => setAction(null)} onDone={() => router.push("/ec2/images")} />}
      {action === "tags" && <TagsModal resourceId={i.id} tags={i.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refresh} />}
    </SpaceBetween>
  );
}
