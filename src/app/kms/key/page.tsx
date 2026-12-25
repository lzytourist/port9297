"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import { useApi } from "@/components/InstanceProvider";
import { keyActionItems, KeyActionModal, keyPath, kmsCrumbs, KeyState, type KeyAction } from "@/components/kms";
import { AliasesTab, CryptoTab, EditDescriptionModal, KeyMaterialTab, KeyPolicyTab, PublicKeyTab, RegionalityTab, RotationTab, TagsTab } from "@/components/kms-key";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { formatDate } from "@/lib/format";
import { canRotate, keyHref, keyName, type KeyDetails } from "@/lib/kms";

export default function KeyPage() {
  return (
    <Suspense>
      <Key />
    </Suspense>
  );
}

function Key() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "policy");
  const [action, setAction] = useState<KeyAction | null>(null);
  const [editing, setEditing] = useState(false);
  const { data: k, error, isLoading } = useApi<KeyDetails>(id ? keyPath(id) : null, {
    // A key that's changing (Creating, Updating, rotating on demand) settles on its own.
    refreshInterval: (d) => (d && (["Creating", "Updating"].includes(d.state) || d.rotation?.onDemandStarted) ? 2000 : 0),
  });
  const aws = k?.manager === "AWS";
  useBreadcrumbs(kmsCrumbs(k ? { text: keyName(k), href: keyHref(id) } : undefined, aws ? "aws" : "customer"));
  if (isLoading) return <StatusIndicator type="loading">Loading key</StatusIndicator>;
  if (error || !k) return <Alert type="error" header="Couldn't load the key">{error?.message}</Alert>;
  const pendingDeletion = k.state === "PendingDeletion";
  const tabs = [
    { id: "policy", label: "Key policy", content: <KeyPolicyTab k={k} /> },
    { id: "crypto", label: "Cryptographic configuration", content: <CryptoTab k={k} /> },
    ...(aws ? [] : [{ id: "tags", label: "Tags", content: <TagsTab k={k} /> }]),
    ...(canRotate(k) ? [{ id: "rotation", label: "Key material and rotations", content: <RotationTab k={k} /> }] : []),
    ...(k.origin === "EXTERNAL"
      ? [{ id: "material", label: k.keySpec === "SYMMETRIC_DEFAULT" ? "Key material and rotations" : "Key material", content: <KeyMaterialTab k={k} onDelete={() => setAction("delete-material")} /> }]
      : []),
    ...(k.publicKey ? [{ id: "public-key", label: "Public key", content: <PublicKeyTab k={k} /> }] : []),
    ...(k.multiRegion ? [{ id: "regionality", label: "Regionality", content: <RegionalityTab k={k} /> }] : []),
    { id: "aliases", label: "Aliases", content: <AliasesTab k={k} /> },
  ];
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          !aws && (
            <ButtonDropdown
              items={keyActionItems([k]).filter((i) => i.id !== "delete-material" || k.origin === "EXTERNAL")}
              onItemClick={({ detail }) => setAction(detail.id as KeyAction)}
            >
              Key actions
            </ButtonDropdown>
          )
        }
      >
        {keyName(k)}
      </Header>
      {pendingDeletion && (
        <Alert type="warning" header="This key is scheduled for deletion" action={<Button onClick={() => setAction("cancel-deletion")}>Cancel key deletion</Button>}>
          KMS deletes the key and its key material on {formatDate(k.deletionDate)}. Until then the key can&apos;t be used, and you can cancel the deletion.
        </Alert>
      )}
      {k.state === "PendingImport" && (
        <Alert type="info" header="This key has no key material" action={<Button onClick={() => router.push(`/kms/import?id=${encodeURIComponent(k.id)}`)}>Import key material</Button>}>
          Import key material to use the key.
        </Alert>
      )}
      <Container header={<Header variant="h2" actions={!aws && <Button disabled={pendingDeletion} onClick={() => setEditing(true)}>Edit</Button>}>General configuration</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Alias">{k.aliases[0]?.replace(/^alias\//, "") ?? "-"}</Field>
          <Field label="ARN">{k.arn}</Field>
          <Field label="Description">{k.description || "-"}</Field>
          <Field label="Status">
            <KeyState state={k.state} />
          </Field>
          <Field label="Creation date">{formatDate(k.createdAt)}</Field>
          {k.multiRegion && <Field label="Regionality">{k.multiRegionType === "REPLICA" ? "Multi-Region replica" : "Multi-Region primary"}</Field>}
          {pendingDeletion && <Field label="Scheduled deletion date">{formatDate(k.deletionDate)}</Field>}
        </ColumnLayout>
      </Container>
      <Tabs activeTabId={tabs.some((t) => t.id === tab) ? tab : "policy"} onChange={({ detail }) => setTab(detail.activeTabId)} tabs={tabs} />
      {editing && <EditDescriptionModal k={k} onDismiss={() => setEditing(false)} />}
      {action && <KeyActionModal action={action} keys={[k]} onDismiss={() => setAction(null)} onDone={() => setAction(null)} />}
    </SpaceBetween>
  );
}
