"use client";

import Box from "@cloudscape-design/components/box";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { Blockers, refreshVpc, vpcLabel } from "@/components/vpc";
import { api } from "@/lib/api";
import type { RouteTable, Subnet, Vpc } from "@/lib/vpc";

type Dep = { type: string; id: string; name: string };

/** Delete VPC: lists what blocks it, or what is deleted with it, and asks to type "delete". */
export function DeleteVpcModal({ vpc, onDismiss, onDone }: { vpc: Pick<Vpc, "id" | "name" | "isDefault">; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const { data, isLoading } = useApi<{ blocking: Dep[]; deleted: Dep[] }>(`/api/vpc/vpc/dependencies?id=${encodeURIComponent(vpc.id)}`);
  const blocked = Boolean(data?.blocking.length);
  return (
    <ConfirmModal
      visible
      title="Delete VPC"
      confirmLabel="Delete"
      confirmPhrase="delete"
      confirmDisabled={isLoading || blocked}
      onDismiss={onDismiss}
      onConfirm={async () => {
        const r = await run(() => api(`/api/vpc/vpc?id=${encodeURIComponent(vpc.id)}`, { method: "DELETE" }), `Successfully deleted ${vpc.id}.`);
        await refreshVpc();
        if (r.ok) onDone();
        else onDismiss();
      }}
    >
      <SpaceBetween size="m">
        <Box>
          Are you sure that you want to delete <b>{vpcLabel(vpc)}</b>?
        </Box>
        {vpc.isDefault && <Box color="text-status-warning">This is your default VPC. Instances launched without a VPC choice go in it.</Box>}
        {isLoading && <StatusIndicator type="loading">Checking the VPC&apos;s resources</StatusIndicator>}
        {data && blocked && <Blockers items={data.blocking} />}
        {data && !blocked && (
          <Table
            variant="embedded"
            header={<Box variant="h4">The following resources are also deleted</Box>}
            items={data.deleted}
            columnDefinitions={[
              { id: "type", header: "Type", cell: (d) => d.type },
              { id: "id", header: "ID", cell: (d) => d.id },
              { id: "name", header: "Name", cell: (d) => d.name || "-" },
            ]}
            empty={<Box color="inherit">No other resources. The main route table, default network ACL and default security group are deleted with the VPC.</Box>}
          />
        )}
      </SpaceBetween>
    </ConfirmModal>
  );
}

/** Delete subnet: asks to type "delete"; reports the subnets the emulator refused. */
export function DeleteSubnetsModal({ subnets, onDismiss, onDone }: { subnets: Subnet[]; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title={`Delete subnet${subnets.length > 1 ? "s" : ""}`}
      confirmLabel="Delete"
      confirmPhrase="delete"
      onDismiss={onDismiss}
      onConfirm={async () => {
        const ids = subnets.map((s) => s.id);
        const r = await run(
          async () => {
            const res = await api<{ failed: { id: string; message: string }[] }>("/api/vpc/subnets", { method: "DELETE", body: JSON.stringify({ ids }) });
            if (res.failed.length) throw new Error(res.failed.map((f) => `${f.id}: ${f.message}`).join(" "));
          },
          `Successfully deleted ${ids.join(", ")}.`,
        );
        await refreshVpc();
        if (r.ok) onDone();
        else onDismiss();
      }}
    >
      <Box>Are you sure that you want to delete the following subnets? Instances and network interfaces in a subnet must be removed first.</Box>
      <ul>
        {subnets.map((s) => (
          <li key={s.id}>
            {s.id}
            {s.name ? ` / ${s.name}` : ""} ({s.cidr})
          </li>
        ))}
      </ul>
    </ConfirmModal>
  );
}

/** Delete route table. The main route table can't be deleted, nor one with subnet associations. */
export function DeleteRouteTableModal({ table, onDismiss, onDone }: { table: RouteTable; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const blocker = table.main
    ? "This is the VPC's main route table. Make another route table the main one before deleting it."
    : table.subnets.length
      ? `This route table is associated with ${table.subnets.length} subnet${table.subnets.length === 1 ? "" : "s"}. Disassociate them first (Edit subnet associations).`
      : null;
  return (
    <ConfirmModal
      visible
      title={`Delete route table ${table.id}`}
      confirmLabel="Delete"
      confirmPhrase="delete"
      confirmDisabled={Boolean(blocker)}
      warning={blocker ?? undefined}
      onDismiss={onDismiss}
      onConfirm={async () => {
        const r = await run(() => api(`/api/vpc/route-table?id=${table.id}`, { method: "DELETE" }), `Successfully deleted ${table.id}.`);
        await refreshVpc();
        if (r.ok) onDone();
        else onDismiss();
      }}
    >
      <Box>
        Are you sure that you want to delete <b>{table.id}{table.name ? ` / ${table.name}` : ""}</b>?
      </Box>
    </ConfirmModal>
  );
}

/** Set main route table: subnets without an explicit association start using this table. */
export function SetMainModal({ table, onDismiss }: { table: RouteTable; onDismiss: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title="Set main route table"
      confirmLabel="OK"
      confirmPhrase="set"
      onDismiss={onDismiss}
      onConfirm={async () => {
        await run(() => api(`/api/vpc/route-table?id=${table.id}`, { method: "PUT", body: JSON.stringify({ main: true }) }), `Successfully set ${table.id} as the main route table of ${table.vpcId}.`);
        await refreshVpc();
        onDismiss();
      }}
    >
      <Box>
        Set <b>{table.id}</b> as the main route table of {table.vpcId}? Subnets in the VPC that don&apos;t have an explicit route table association will use its routes.
      </Box>
    </ConfirmModal>
  );
}
