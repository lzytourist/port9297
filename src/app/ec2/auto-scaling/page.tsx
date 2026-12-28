"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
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
import { asgHref, ltHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { asgCapacityError, type AutoScalingGroupSummary } from "@/lib/elb-asg";

export default function AutoScalingGroupsPage() {
  useBreadcrumbs(ec2Crumbs("auto-scaling"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ groups: AutoScalingGroupSummary[] }>("/api/ec2/auto-scaling");
  const [editing, setEditing] = useState<AutoScalingGroupSummary | null>(null);
  const [deleting, setDeleting] = useState<AutoScalingGroupSummary | null>(null);

  const groups = data?.groups ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, text) => {
        const q = text.toLowerCase();
        return [g.name, g.launchTemplate?.name ?? "", g.launchTemplate?.id ?? "", g.healthCheckType, ...g.availabilityZones].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No Auto Scaling groups</b>
            <Box color="inherit">Automatically launch, maintain, and scale EC2 instances from a launch template.</Box>
            <Button onClick={() => router.push("/ec2/auto-scaling/create")}>Create Auto Scaling group</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching Auto Scaling groups</b>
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
            counter={data ? `(${groups.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setEditing(selected)}>
                  Edit capacity
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/ec2/auto-scaling/create")}>
                  Create Auto Scaling group
                </Button>
              </SpaceBetween>
            }
          >
            Auto Scaling groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find Auto Scaling groups" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (g) => <ConsoleLink href={asgHref(g.name)}>{g.name}</ConsoleLink> },
          {
            id: "lt",
            header: "Launch template",
            cell: (g) =>
              g.launchTemplate ? (
                <ConsoleLink href={ltHref(g.launchTemplate.id)}>
                  {g.launchTemplate.name || g.launchTemplate.id} ({g.launchTemplate.version})
                </ConsoleLink>
              ) : (
                "-"
              ),
          },
          { id: "instances", header: "Instances", cell: (g) => String(g.instances.length) },
          { id: "desired", header: "Desired", cell: (g) => String(g.desiredCapacity) },
          { id: "min", header: "Min", cell: (g) => String(g.minSize) },
          { id: "max", header: "Max", cell: (g) => String(g.maxSize) },
          { id: "azs", header: "Availability Zones", cell: (g) => g.availabilityZones.join(", ") || "-" },
          { id: "hc", header: "Health check type", cell: (g) => g.healthCheckType },
        ]}
      />

      {editing && (
        <EditCapacityModal
          group={editing}
          onDismiss={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete Auto Scaling group ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/auto-scaling/group?name=${encodeURIComponent(deleting.name)}&force=true`, { method: "DELETE" }),
              `Auto Scaling group ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshElbAsg();
            }
          }}
        >
          <Box>
            Force-delete Auto Scaling group <b>{deleting.name}</b> and terminate its {deleting.instances.length} instance(s)?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function EditCapacityModal(props: { group: AutoScalingGroupSummary; onDismiss: () => void; onDone: () => void }) {
  const [desired, setDesired] = useState(props.group.desiredCapacity);
  const [min, setMin] = useState(props.group.minSize);
  const [max, setMax] = useState(props.group.maxSize);
  const problem = asgCapacityError(min, desired, max);

  return (
    <FormModal
      title={`Edit capacity: ${props.group.name}`}
      submitLabel="Update"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ec2/auto-scaling/group", {
              method: "PATCH",
              body: JSON.stringify({ name: props.group.name, minSize: min, desiredCapacity: desired, maxSize: max }),
            }),
          `Updated capacity for ${props.group.name}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      <ColumnLayout columns={3}>
        <FormField label="Desired capacity">
          <Input type="number" value={String(desired)} onChange={({ detail }) => setDesired(Number(detail.value))} />
        </FormField>
        <FormField label="Min desired capacity">
          <Input type="number" value={String(min)} onChange={({ detail }) => setMin(Number(detail.value))} />
        </FormField>
        <FormField label="Max desired capacity">
          <Input type="number" value={String(max)} onChange={({ detail }) => setMax(Number(detail.value))} />
        </FormField>
      </ColumnLayout>
    </FormModal>
  );
}
