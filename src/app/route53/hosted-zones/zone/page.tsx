"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { vpcHref } from "@/components/elb-asg";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  copyable,
  healthCheckHref,
  r53Crumbs,
  RecordFormModal,
  refreshRoute53,
  Route53TagsTab,
  TestDnsModal,
  zoneHref,
} from "@/components/route53";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import type { Vpc } from "@/lib/ec2";
import { REGIONS } from "@/lib/regions";
import {
  routingPolicyLabel,
  stripTrailingDot,
  type DnsRecordItem,
  type HostedZoneDetails,
  type HostedZoneVpc,
} from "@/lib/route53";

export default function HostedZoneDetailPage() {
  return (
    <Suspense>
      <HostedZoneDetailView />
    </Suspense>
  );
}

function differentiatorLabel(r: DnsRecordItem): string {
  if (r.routingPolicy === "WEIGHTED") return `Weight: ${r.weight ?? 0}${r.setIdentifier ? ` (${r.setIdentifier})` : ""}`;
  if (r.routingPolicy === "LATENCY") return `${r.region ?? "-"}${r.setIdentifier ? ` (${r.setIdentifier})` : ""}`;
  if (r.routingPolicy === "FAILOVER") return `${r.failover ?? "-"}${r.setIdentifier ? ` (${r.setIdentifier})` : ""}`;
  if (r.routingPolicy === "MULTIVALUE") return r.setIdentifier || "Multivalue";
  return "-";
}

function HostedZoneDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "records");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<HostedZoneDetails>(
    id ? `/api/route53/hosted-zone?id=${encodeURIComponent(id)}` : null,
  );

  const [recordModal, setRecordModal] = useState<{ mode: "create" } | { mode: "edit"; record: DnsRecordItem } | null>(
    null,
  );
  const [testingDns, setTestingDns] = useState<DnsRecordItem | "blank" | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<DnsRecordItem | null>(null);
  const [editingComment, setEditingComment] = useState(false);
  const [associatingVpc, setAssociatingVpc] = useState(false);
  const [disassociatingVpc, setDisassociatingVpc] = useState<HostedZoneVpc | null>(null);
  const [deletingZone, setDeletingZone] = useState(false);

  const records = data?.records ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(records, {
    filtering: {
      filteringFunction: (r, text) => {
        const q = text.toLowerCase();
        return [
          r.name,
          r.type,
          r.routingPolicy,
          r.setIdentifier ?? "",
          r.aliasTarget?.dnsName ?? "",
          ...r.values,
        ].some((v) => v.toLowerCase().includes(q));
      },
      empty: <Box textAlign="center">No records in this hosted zone.</Box>,
      noMatch: <Box textAlign="center">No matching records.</Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "key" },
  });

  const selectedRecord = collectionProps.selectedItems?.[0] ?? null;

  useBreadcrumbs(
    r53Crumbs("zones", {
      text: data ? stripTrailingDot(data.name) : id || "Hosted zone",
      href: zoneHref(id),
    }),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading hosted zone</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load hosted zone">
        {error?.message}
      </Alert>
    );
  }

  const zone = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setTestingDns(selectedRecord ?? "blank")}>Test record</Button>
            <Button variant="primary" onClick={() => setRecordModal({ mode: "create" })}>
              Create record
            </Button>
            <Button onClick={() => setDeletingZone(true)}>Delete zone</Button>
          </SpaceBetween>
        }
      >
        {stripTrailingDot(zone.name)}
      </Header>

      <Container
        header={
          <Header variant="h2" actions={<Button onClick={() => setEditingComment(true)}>Edit description</Button>}>
            Hosted zone details
          </Header>
        }
      >
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Hosted zone ID">{copyable(zone.id)}</Field>
          <Field label="Type">{zone.privateZone ? "Private hosted zone" : "Public hosted zone"}</Field>
          <Field label="Record count">{zone.records.length}</Field>
          <Field label="Description">{zone.comment || "-"}</Field>
          <Field label="Name servers">
            {zone.nameServers.length ? (
              <SpaceBetween direction="vertical" size="xxs">
                {zone.nameServers.map((ns) => (
                  <Box key={ns} variant="code" fontSize="body-s">
                    {ns}
                  </Box>
                ))}
              </SpaceBetween>
            ) : (
              "-"
            )}
          </Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "records",
            label: `Records (${zone.records.length})`,
            content: (
              <Table
                {...collectionProps}
                items={items}
                trackBy="key"
                selectionType="single"
                header={
                  <Header
                    variant="h2"
                    counter={`(${zone.records.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button
                          disabled={!selectedRecord}
                          onClick={() => selectedRecord && setTestingDns(selectedRecord)}
                        >
                          Test record
                        </Button>
                        <Button
                          disabled={!selectedRecord || selectedRecord.isDefaultZoneRecord}
                          onClick={() => selectedRecord && setRecordModal({ mode: "edit", record: selectedRecord })}
                        >
                          Edit record
                        </Button>
                        <Button
                          disabled={!selectedRecord || selectedRecord.isDefaultZoneRecord}
                          onClick={() => selectedRecord && setDeletingRecord(selectedRecord)}
                        >
                          Delete record
                        </Button>
                        <Button variant="primary" onClick={() => setRecordModal({ mode: "create" })}>
                          Create record
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Records
                  </Header>
                }
                filter={
                  <TextFilter
                    {...filterProps}
                    filteringPlaceholder="Search records by name, type, or value"
                    countText={`${filteredItemsCount} matches`}
                  />
                }
                pagination={<Pagination {...paginationProps} />}
                columnDefinitions={[
                  { id: "name", header: "Record name", cell: (r) => copyable(r.name) },
                  { id: "type", header: "Type", cell: (r) => r.type },
                  { id: "policy", header: "Routing policy", cell: (r) => routingPolicyLabel(r.routingPolicy) },
                  { id: "diff", header: "Differentiator", cell: (r) => differentiatorLabel(r) },
                  { id: "alias", header: "Alias", cell: (r) => (r.isAlias ? "Yes" : "No") },
                  {
                    id: "val",
                    header: "Value / Route traffic to",
                    cell: (r) =>
                      r.isAlias && r.aliasTarget ? (
                        <Box variant="code" fontSize="body-s">
                          {r.aliasTarget.dnsName} ({r.aliasTarget.hostedZoneId})
                        </Box>
                      ) : (
                        <SpaceBetween direction="vertical" size="xxs">
                          {r.values.map((v, idx) => (
                            <Box key={idx} variant="code" fontSize="body-s">
                              {v}
                            </Box>
                          ))}
                        </SpaceBetween>
                      ),
                  },
                  { id: "ttl", header: "TTL (seconds)", cell: (r) => (r.ttl !== undefined ? String(r.ttl) : "-") },
                  {
                    id: "hc",
                    header: "Health check",
                    cell: (r) =>
                      r.healthCheckId ? (
                        <ConsoleLink href={healthCheckHref(r.healthCheckId)}>{r.healthCheckId}</ConsoleLink>
                      ) : (
                        "-"
                      ),
                  },
                ]}
              />
            ),
          },
          {
            id: "vpcs",
            label: `Associated VPCs (${zone.vpcs.length})`,
            content: zone.privateZone ? (
              <Table
                items={zone.vpcs}
                trackBy="vpcId"
                header={
                  <Header
                    variant="h2"
                    counter={`(${zone.vpcs.length})`}
                    actions={<Button onClick={() => setAssociatingVpc(true)}>Associate VPC</Button>}
                  >
                    Associated VPCs
                  </Header>
                }
                columnDefinitions={[
                  { id: "vpc", header: "VPC ID", cell: (v) => <ConsoleLink href={vpcHref(v.vpcId)}>{v.vpcId}</ConsoleLink> },
                  { id: "region", header: "Region", cell: (v) => v.vpcRegion },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (v) => (
                      <Button
                        variant="inline-link"
                        disabled={zone.vpcs.length <= 1}
                        onClick={() => setDisassociatingVpc(v)}
                      >
                        Disassociate
                      </Button>
                    ),
                  },
                ]}
                empty={<Box textAlign="center">No associated VPCs.</Box>}
              />
            ) : (
              <Container header={<Header variant="h2">Associated VPCs</Header>}>
                <Box color="text-body-secondary">
                  This is a public hosted zone. Only private hosted zones are associated with Amazon VPCs.
                </Box>
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${zone.tags.length})`,
            content: (
              <Route53TagsTab
                endpoint="/api/route53/hosted-zone"
                id={zone.id}
                tags={zone.tags}
                onSaved={() => void mutate()}
              />
            ),
          },
        ]}
      />

      {recordModal && (
        <RecordFormModal
          zoneId={zone.id}
          zoneName={zone.name}
          existing={recordModal.mode === "edit" ? recordModal.record : undefined}
          onDismiss={() => setRecordModal(null)}
          onDone={() => {
            setRecordModal(null);
            actions.setSelectedItems([]);
            void mutate();
          }}
        />
      )}

      {testingDns && (
        <TestDnsModal
          zoneId={zone.id}
          zoneName={zone.name}
          initialRecordName={testingDns === "blank" ? undefined : testingDns.name}
          initialRecordType={testingDns === "blank" ? undefined : testingDns.type}
          onDismiss={() => setTestingDns(null)}
        />
      )}

      {deletingRecord && (
        <ConfirmModal
          visible
          title={`Delete ${deletingRecord.type} record`}
          confirmLabel="Delete"
          onDismiss={() => setDeletingRecord(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/route53/records", {
                  method: "POST",
                  body: JSON.stringify({
                    action: "delete",
                    zoneId: zone.id,
                    zoneName: zone.name,
                    records: [deletingRecord],
                  }),
                }),
              `Deleted ${deletingRecord.name} (${deletingRecord.type}).`,
            );
            if (res.ok) {
              setDeletingRecord(null);
              actions.setSelectedItems([]);
              await refreshRoute53();
              await mutate();
            }
          }}
        >
          <Box>
            Delete record <b>{deletingRecord.name}</b> ({deletingRecord.type})?
          </Box>
        </ConfirmModal>
      )}

      {editingComment && (
        <EditCommentModal
          zoneId={zone.id}
          initialComment={zone.comment ?? ""}
          onDismiss={() => setEditingComment(false)}
          onDone={() => {
            setEditingComment(false);
            void mutate();
          }}
        />
      )}

      {associatingVpc && (
        <AssociateVpcModal
          zoneId={zone.id}
          existingVpcIds={zone.vpcs.map((v) => v.vpcId)}
          onDismiss={() => setAssociatingVpc(false)}
          onDone={() => {
            setAssociatingVpc(false);
            void mutate();
          }}
        />
      )}

      {disassociatingVpc && (
        <ConfirmModal
          visible
          title={`Disassociate ${disassociatingVpc.vpcId}`}
          confirmLabel="Disassociate"
          onDismiss={() => setDisassociatingVpc(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/route53/hosted-zone", {
                  method: "PATCH",
                  body: JSON.stringify({
                    id: zone.id,
                    kind: "disassociate-vpc",
                    vpcId: disassociatingVpc.vpcId,
                    vpcRegion: disassociatingVpc.vpcRegion,
                  }),
                }),
              `Disassociated ${disassociatingVpc.vpcId}.`,
            );
            if (res.ok) {
              setDisassociatingVpc(null);
              await mutate();
            }
          }}
        >
          <Box>Disassociate VPC <b>{disassociatingVpc.vpcId}</b> from this private hosted zone?</Box>
        </ConfirmModal>
      )}

      {deletingZone && (
        <ConfirmModal
          visible
          title={`Delete hosted zone ${stripTrailingDot(zone.name)}`}
          confirmLabel="Delete"
          confirmPhrase={stripTrailingDot(zone.name)}
          onDismiss={() => setDeletingZone(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/route53/hosted-zone?id=${encodeURIComponent(zone.id)}&force=true`, { method: "DELETE" }),
              `Hosted zone ${stripTrailingDot(zone.name)} deleted.`,
              { successPath: "/route53/hosted-zones" },
            );
            if (res.ok) {
              await refreshRoute53();
              router.push("/route53/hosted-zones");
            }
          }}
        >
          <Box>
            Delete hosted zone <b>{stripTrailingDot(zone.name)}</b> ({zone.id}) and all non-default DNS records?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function EditCommentModal(props: {
  zoneId: string;
  initialComment: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [comment, setComment] = useState(props.initialComment);
  return (
    <FormModal
      title="Edit hosted zone description"
      submitLabel="Save"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/route53/hosted-zone", {
              method: "PATCH",
              body: JSON.stringify({ id: props.zoneId, kind: "comment", comment }),
            }),
          "Hosted zone description updated.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRoute53();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Description">
        <Input value={comment} onChange={({ detail }) => setComment(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function AssociateVpcModal(props: {
  zoneId: string;
  existingVpcIds: string[];
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { region } = useInstance();
  const { data: net } = useApi<{ vpcs: Vpc[] }>("/api/ec2/network");
  const [vpcRegion, setVpcRegion] = useState(region || "us-east-1");
  const [vpcId, setVpcId] = useState("");
  const available = (net?.vpcs ?? []).filter((v) => !props.existingVpcIds.includes(v.id));
  const activeVpc = vpcId || available[0]?.id || "";

  return (
    <FormModal
      title="Associate VPC with private hosted zone"
      submitLabel="Associate"
      problem={!activeVpc ? "Select a VPC to associate." : null}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/route53/hosted-zone", {
              method: "PATCH",
              body: JSON.stringify({ id: props.zoneId, kind: "associate-vpc", vpcId: activeVpc, vpcRegion }),
            }),
          `Associated VPC ${activeVpc}.`,
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField label="VPC Region">
        <Select
          selectedOption={{ value: vpcRegion, label: vpcRegion }}
          options={REGIONS.map((r) => ({ value: r.id, label: `${r.id} (${r.name})` }))}
          onChange={({ detail }) => setVpcRegion(detail.selectedOption.value ?? "us-east-1")}
        />
      </FormField>
      <FormField label="VPC">
        <Select
          selectedOption={
            available.find((v) => v.id === activeVpc)
              ? { value: activeVpc, label: `${activeVpc} (${available.find((v) => v.id === activeVpc)!.cidr})` }
              : null
          }
          options={available.map((v) => ({ value: v.id, label: `${v.id} (${v.cidr})` }))}
          placeholder="Select a VPC"
          empty="All VPCs in this account are already associated"
          onChange={({ detail }) => setVpcId(detail.selectedOption.value ?? "")}
        />
      </FormField>
    </FormModal>
  );
}
