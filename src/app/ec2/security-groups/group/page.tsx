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
import { DeleteGroupsModal, ec2Crumbs, groupHref, refreshGroups, RulesTable, TagsModal, TagsTable } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import type { Direction, SecurityGroup } from "@/lib/ec2";

export default function GroupPage() {
  return (
    <Suspense>
      <Group />
    </Suspense>
  );
}

function Group() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "inbound");
  const [action, setAction] = useState<"tags" | "delete" | null>(null);
  const { data: g, error, isLoading, mutate } = useApi<SecurityGroup>(id ? `/api/ec2/security-group?id=${encodeURIComponent(id)}` : null);
  useBreadcrumbs(ec2Crumbs("security-groups", { text: g ? `${g.id} - ${g.name}` : id, href: groupHref(id) }));
  if (isLoading) return <StatusIndicator type="loading">Loading security group</StatusIndicator>;
  if (error || !g) return <Alert type="error" header="Couldn't load the security group">{error?.message}</Alert>;
  const edit = (d: Direction) => router.push(`/ec2/security-groups/rules?id=${g.id}&direction=${d}`);
  const rulesTab = (d: Direction) => (
    <RulesTable
      direction={d}
      rules={d === "inbound" ? g.inbound : g.outbound}
      header={
        <Header variant="h2" counter={`(${(d === "inbound" ? g.inbound : g.outbound).length})`} actions={<Button onClick={() => edit(d)}>{d === "inbound" ? "Edit inbound rules" : "Edit outbound rules"}</Button>}>
          {d === "inbound" ? "Inbound rules" : "Outbound rules"}
        </Header>
      }
    />
  );
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <ButtonDropdown
              items={[
                { id: "inbound", text: "Edit inbound rules" },
                { id: "outbound", text: "Edit outbound rules" },
                { id: "tags", text: "Manage tags" },
                { id: "delete", text: "Delete security groups", disabled: g.name === "default", disabledReason: "A VPC's default security group can't be deleted." },
              ]}
              onItemClick={({ detail }) => (detail.id === "inbound" || detail.id === "outbound" ? edit(detail.id) : setAction(detail.id as "tags" | "delete"))}
            >
              Actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {g.id} - {g.name}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Security group name">{g.name}</Field>
          <Field label="Security group ID">{g.id}</Field>
          <Field label="Description">{g.description}</Field>
          <Field label="VPC ID">{g.vpcId ?? "-"}</Field>
          <Field label="Owner">{g.ownerId}</Field>
          <Field label="Inbound rules count">{`${g.inbound.length} Permission ${g.inbound.length === 1 ? "entry" : "entries"}`}</Field>
          <Field label="Outbound rules count">{`${g.outbound.length} Permission ${g.outbound.length === 1 ? "entry" : "entries"}`}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "inbound", label: "Inbound rules", content: rulesTab("inbound") },
          { id: "outbound", label: "Outbound rules", content: rulesTab("outbound") },
          { id: "tags", label: "Tags", content: <TagsTable tags={g.tags} onManage={() => setAction("tags")} /> },
        ]}
      />
      {action === "tags" && <TagsModal resourceId={g.id} tags={g.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshGroups} />}
      {action === "delete" && <DeleteGroupsModal groups={[g]} onDismiss={() => setAction(null)} onDone={() => router.push("/ec2/security-groups")} />}
    </SpaceBetween>
  );
}
