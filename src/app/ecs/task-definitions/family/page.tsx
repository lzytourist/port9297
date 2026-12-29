"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  copyable,
  ecsCrumbs,
  ecsTaskDefFamilyHref,
  ecsTaskDefHref,
  refreshContainers,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import type { EcsTaskDefRevisionItem } from "@/lib/containers";

export default function TaskDefinitionFamilyPage() {
  return (
    <Suspense>
      <TaskDefinitionFamilyView />
    </Suspense>
  );
}

function TaskDefinitionFamilyView() {
  const router = useRouter();
  const params = useSearchParams();
  const family = params.get("family") ?? "";
  const run = useAction();

  const { data, isLoading, mutate } = useApi<{ revisions: EcsTaskDefRevisionItem[] }>(
    family ? `/api/ecs/task-definitions?family=${encodeURIComponent(family)}` : null,
  );
  const [deregistering, setDeregistering] = useState<EcsTaskDefRevisionItem | null>(null);

  useBreadcrumbs(ecsCrumbs("task-definitions", { text: family || "Family", href: ecsTaskDefFamilyHref(family) }));

  const revisions = data?.revisions ?? [];

  return (
    <SpaceBetween size="l">
      <Table
        variant="full-page"
        items={revisions}
        loading={isLoading}
        trackBy="arn"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${revisions.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button
                  variant="primary"
                  onClick={() => router.push(`/ecs/task-definitions/create?family=${encodeURIComponent(family)}`)}
                >
                  Create new revision
                </Button>
              </SpaceBetween>
            }
          >
            {family}
          </Header>
        }
        columnDefinitions={[
          {
            id: "rev",
            header: "Revision",
            cell: (r) => (
              <ConsoleLink href={ecsTaskDefHref(`${r.family}:${r.revision}`)}>
                {r.family}:{r.revision}
              </ConsoleLink>
            ),
          },
          { id: "arn", header: "ARN", cell: (r) => copyable(r.arn) },
          {
            id: "actions",
            header: "Actions",
            cell: (r) => (
              <Button variant="inline-link" onClick={() => setDeregistering(r)}>
                Deregister
              </Button>
            ),
          },
        ]}
        empty={<Box textAlign="center">No active revisions in family {family}.</Box>}
      />

      {deregistering && (
        <ConfirmModal
          visible
          title={`Deregister ${deregistering.family}:${deregistering.revision}`}
          confirmLabel="Deregister"
          onDismiss={() => setDeregistering(null)}
          onConfirm={async () => {
            const id = `${deregistering.family}:${deregistering.revision}`;
            const res = await run(
              () => api(`/api/ecs/task-definition?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
              `Deregistered ${id}.`,
            );
            if (res.ok) {
              setDeregistering(null);
              await refreshContainers();
              await mutate();
            }
          }}
        >
          <Box>
            Deregister task definition revision <b>{deregistering.family}:{deregistering.revision}</b>?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
