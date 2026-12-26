"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TagsModal } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { refreshVpc, ResourceTable, State, vpcCrumbs, vpcHref } from "@/components/vpc";
import { api } from "@/lib/api";
import type { InternetGateway } from "@/lib/vpc";

type Kind = "tags" | "detach" | "delete";

export default function InternetGatewaysPage() {
  useBreadcrumbs(vpcCrumbs("internet-gateways"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ internetGateways: InternetGateway[] }>("/api/vpc/internet-gateways");
  const [action, setAction] = useState<{ kind: Kind; igw: InternetGateway; clear: () => void } | null>(null);
  const label = (g: InternetGateway) => `${g.id}${g.name ? ` / ${g.name}` : ""}`;
  return (
    <>
      <ResourceTable<InternetGateway>
        title="Internet gateways"
        noun="internet gateway"
        items={data?.internetGateways}
        loading={isLoading}
        trackBy="id"
        onRefresh={() => mutate()}
        text={(g) => [g.id, g.name, g.state, g.vpcId ?? "", ...g.tags.flatMap((t) => [t.key, t.value])]}
        actions={(selected, clear) => {
          const g = selected[0];
          return (
            <>
              <ButtonDropdown
                items={[
                  { id: "attach", text: "Attach to VPC", disabled: !g || g.state === "attached" },
                  { id: "detach", text: "Detach from VPC", disabled: !g || g.state !== "attached" },
                  { id: "tags", text: "Manage tags", disabled: !g },
                  { id: "delete", text: "Delete internet gateway", disabled: !g },
                ]}
                onItemClick={({ detail }) => (detail.id === "attach" ? router.push(`/vpc/internet-gateways/attach?id=${g.id}`) : setAction({ kind: detail.id as Kind, igw: g, clear }))}
              >
                Actions
              </ButtonDropdown>
              <Button variant="primary" onClick={() => router.push("/vpc/internet-gateways/create")}>
                Create internet gateway
              </Button>
            </>
          );
        }}
        columns={[
          { id: "name", header: "Name", sortingField: "name", cell: (g) => g.name || "-" },
          { id: "id", header: "Internet gateway ID", sortingField: "id", cell: (g) => g.id },
          { id: "state", header: "State", sortingField: "state", cell: (g) => <State state={g.state} /> },
          { id: "vpc", header: "VPC ID", cell: (g) => (g.vpcId ? <ConsoleLink href={vpcHref(g.vpcId)}>{g.vpcId}</ConsoleLink> : "-") },
          { id: "owner", header: "Owner", cell: (g) => g.ownerId },
        ]}
      />
      {action?.kind === "tags" && <TagsModal resourceId={action.igw.id} tags={action.igw.tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refreshVpc} />}
      {action?.kind === "detach" && (
        <ConfirmModal
          visible
          title={`Detach ${action.igw.id} from VPC`}
          confirmLabel="Detach internet gateway"
          onDismiss={() => setAction(null)}
          onConfirm={async () => {
            await run(() => api(`/api/vpc/internet-gateway?id=${action.igw.id}`, { method: "PUT", body: JSON.stringify({ vpcId: null }) }), `Internet gateway ${label(action.igw)} successfully detached from ${action.igw.vpcId}.`);
            await refreshVpc();
            setAction(null);
          }}
        >
          <Box>
            Are you sure you want to detach <b>{label(action.igw)}</b> from <b>{action.igw.vpcId}</b>? Instances in the VPC lose their connection to the internet.
          </Box>
        </ConfirmModal>
      )}
      {action?.kind === "delete" && (
        <ConfirmModal
          visible
          title={`Delete internet gateway ${action.igw.id}`}
          confirmLabel="Delete internet gateway"
          confirmPhrase="delete"
          confirmDisabled={action.igw.state === "attached"}
          warning={action.igw.state === "attached" ? `This internet gateway is attached to ${action.igw.vpcId}. Detach it from the VPC before deleting it.` : undefined}
          onDismiss={() => setAction(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/vpc/internet-gateway?id=${action.igw.id}`, { method: "DELETE" }), `Successfully deleted ${label(action.igw)}.`);
            await refreshVpc();
            if (r.ok) action.clear();
            setAction(null);
          }}
        >
          <Box>
            Are you sure that you want to delete <b>{label(action.igw)}</b>?
          </Box>
        </ConfirmModal>
      )}
    </>
  );
}
