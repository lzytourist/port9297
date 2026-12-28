"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs } from "@/components/ec2";
import { ltHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { LaunchTemplateSummary } from "@/lib/elb-asg";

export default function LaunchTemplatesPage() {
  useBreadcrumbs(ec2Crumbs("launch-templates"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ launchTemplates: LaunchTemplateSummary[] }>("/api/ec2/launch-templates");
  const [launching, setLaunching] = useState<LaunchTemplateSummary | null>(null);
  const [deleting, setDeleting] = useState<LaunchTemplateSummary | null>(null);

  const templates = data?.launchTemplates ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(templates, {
    filtering: {
      filteringFunction: (t, text) => {
        const q = text.toLowerCase();
        return [t.name, t.id].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No launch templates</b>
            <Box color="inherit">Launch templates save instance configuration (AMI, instance type, security groups, user data) for EC2 and Auto Scaling groups.</Box>
            <Button onClick={() => router.push("/ec2/launch-templates/create")}>Create launch template</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No matching launch templates</b></Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "id" },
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
        trackBy="id"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${templates.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setLaunching(selected)}>
                  Launch instance from template
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete template
                </Button>
                <Button variant="primary" onClick={() => router.push("/ec2/launch-templates/create")}>
                  Create launch template
                </Button>
              </SpaceBetween>
            }
          >
            Launch templates
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find launch templates" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "id", header: "Launch template ID", cell: (t) => <ConsoleLink href={ltHref(t.id)}>{t.id}</ConsoleLink> },
          { id: "name", header: "Name", cell: (t) => t.name },
          { id: "default", header: "Default version", cell: (t) => String(t.defaultVersionNumber) },
          { id: "latest", header: "Latest version", cell: (t) => String(t.latestVersionNumber) },
          { id: "created", header: "Created", cell: (t) => formatDate(t.createdAt) },
        ]}
      />

      {launching && (
        <LaunchFromTemplateModal
          template={launching}
          onDismiss={() => setLaunching(null)}
          onLaunched={() => {
            setLaunching(null);
            router.push("/ec2/instances");
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete launch template ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/launch-template?id=${encodeURIComponent(deleting.id)}`, { method: "DELETE" }),
              `Launch template ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshElbAsg();
            }
          }}
        >
          <Box>Permanently delete launch template <b>{deleting.name}</b> ({deleting.id}) and all its versions?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function LaunchFromTemplateModal(props: { template: LaunchTemplateSummary; onDismiss: () => void; onLaunched: () => void }) {
  const [version, setVersion] = useState("$Default");
  const [count, setCount] = useState(1);
  return (
    <FormModal
      title={`Launch instance from ${props.template.name}`}
      submitLabel="Launch instance"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ instanceIds: string[] }>("/api/ec2/launch-template", {
              method: "POST",
              body: JSON.stringify({ id: props.template.id, action: "launch", version, count }),
            }),
          (r) => `Launched ${r.instanceIds.length} instance(s): ${r.instanceIds.join(", ")}.`,
          { inlineError: true, successPath: "/ec2/instances" },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onLaunched();
        }
        return res;
      }}
    >
      <FormField label="Template version" description="Use $Default, $Latest, or a specific version number.">
        <Input value={version} onChange={({ detail }) => setVersion(detail.value)} />
      </FormField>
      <FormField label="Number of instances">
        <Input type="number" value={String(count)} onChange={({ detail }) => setCount(Number(detail.value))} />
      </FormField>
    </FormModal>
  );
}
