"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { instanceHref, TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { refreshVpc, ResourceTable, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import type { ElasticIp } from "@/lib/vpc";

type Kind = "tags" | "disassociate" | "release";

export default function ElasticIpsPage() {
  useBreadcrumbs(vpcCrumbs("elastic-ips"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ addresses: ElasticIp[] }>("/api/vpc/addresses");
  const [action, setAction] = useState<{ kind: Kind; eips: ElasticIp[]; clear: () => void } | null>(null);
  return (
    <>
      <ResourceTable<ElasticIp>
        title="Elastic IP addresses"
        noun="Elastic IP address"
        selection="multi"
        items={data?.addresses}
        loading={isLoading}
        trackBy="allocationId"
        onRefresh={() => mutate()}
        text={(a) => [a.allocationId, a.publicIp, a.name, a.instanceId ?? "", a.privateIp ?? "", ...a.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected, clear) => {
          const one = selected.length === 1 ? selected[0] : undefined;
          return (
            <>
              <ButtonDropdown
                items={[
                  { id: "release", text: "Release Elastic IP addresses", disabled: !selected.length },
                  { id: "associate", text: "Associate Elastic IP address", disabled: !one },
                  { id: "disassociate", text: "Disassociate Elastic IP address", disabled: !one?.associationId },
                  { id: "tags", text: "Manage tags", disabled: !one },
                ]}
                onItemClick={({ detail }) => (detail.id === "associate" ? router.push(`/vpc/elastic-ips/associate?id=${one!.allocationId}`) : setAction({ kind: detail.id as Kind, eips: [...selected], clear }))}
              >
                Actions
              </ButtonDropdown>
              <Button variant="primary" onClick={() => router.push("/vpc/elastic-ips/allocate")}>
                Allocate Elastic IP address
              </Button>
            </>
          );
        }}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (a) => a.name || "-" },
          { id: "ip", header: "Allocated IPv4 address", sortingField: "publicIp", cell: (a) => a.publicIp },
          { id: "type", header: "Type", cell: () => "Public IP" },
          { id: "alloc", header: "Allocation ID", sortingField: "allocationId", cell: (a) => a.allocationId },
          { id: "instance", header: "Associated instance ID", cell: (a) => (a.instanceId ? <ConsoleLink href={instanceHref(a.instanceId)}>{a.instanceId}</ConsoleLink> : "-") },
          { id: "private", header: "Private IP address", cell: (a) => a.privateIp ?? "-" },
          { id: "assoc", header: "Association ID", cell: (a) => a.associationId ?? "-" },
          { id: "eni", header: "Network interface ID", cell: (a) => a.networkInterfaceId ?? "-" },
          { id: "nbg", header: "Network border group", cell: (a) => a.networkBorderGroup ?? "-" },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.eips[0].allocationId} tags={action.eips[0].tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "disassociate" && (
        <ConfirmModal
          visible
          title="Disassociate Elastic IP address"
          confirmLabel="Disassociate"
          onDismiss={() => setAction(null)}
          onConfirm={async () => {
            const a = action.eips[0];
            await run(() => api(`/api/vpc/address?id=${a.allocationId}`, { method: "DELETE" }), `Elastic IP address disassociated successfully: ${a.publicIp}.`);
            await refreshVpc();
            setAction(null);
          }}
        >
          <Box>
            Are you sure that you want to disassociate <b>{action.eips[0].publicIp}</b> from {action.eips[0].instanceId ?? action.eips[0].networkInterfaceId}?
          </Box>
        </ConfirmModal>
      )}
      {action?.kind === "release" && (
        <ConfirmModal
          visible
          title="Release Elastic IP addresses"
          confirmLabel="Release"
          confirmDisabled={action.eips.some((a) => a.associationId)}
          warning={action.eips.some((a) => a.associationId) ? "An associated Elastic IP address can't be released. Disassociate it first." : "After you release an Elastic IP address, it's returned to the pool and might be allocated to someone else."}
          onDismiss={() => setAction(null)}
          onConfirm={async () => {
            const r = await run(() => api("/api/vpc/addresses", { method: "DELETE", body: JSON.stringify({ ids: action.eips.map((a) => a.allocationId) }) }), `Elastic IP addresses released successfully: ${action.eips.map((a) => a.publicIp).join(", ")}.`);
            await refreshVpc();
            if (r.ok) action.clear();
            setAction(null);
          }}
        >
          <Box>Are you sure that you want to release the following Elastic IP addresses?</Box>
          <ul>
            {action.eips.map((a) => (
              <li key={a.allocationId}>
                {a.publicIp} ({a.allocationId})
              </li>
            ))}
          </ul>
        </ConfirmModal>
      )}
    </>
  );
}
