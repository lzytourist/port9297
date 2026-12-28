"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import ConfirmModal from "@/components/ConfirmModal";
import { ec2Crumbs } from "@/components/ec2";
import { lbHref, lbRulesHref, ListenerRuleModal } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  formatActionSummary,
  formatConditionSummary,
  type ListenerRuleSummary,
  type LoadBalancerDetails,
  type TargetGroupSummary,
} from "@/lib/elb-asg";

export default function ListenerRulesPage() {
  return (
    <Suspense>
      <ListenerRulesView />
    </Suspense>
  );
}

function ListenerRulesView() {
  const params = useSearchParams();
  const lbArn = params.get("lbArn") ?? "";
  const listenerArn = params.get("listenerArn") ?? "";
  const run = useAction();

  const { data: lb } = useApi<LoadBalancerDetails>(lbArn ? `/api/ec2/load-balancer?arn=${encodeURIComponent(lbArn)}` : null);
  const { data: rulesData, error, isLoading, mutate } = useApi<{ rules: ListenerRuleSummary[] }>(
    listenerArn ? `/api/ec2/listeners?listenerArn=${encodeURIComponent(listenerArn)}` : null,
  );
  const { data: tgData } = useApi<{ targetGroups: TargetGroupSummary[] }>("/api/ec2/target-groups");

  const [modal, setModal] = useState<{ mode: "add" } | { mode: "edit"; rule: ListenerRuleSummary } | null>(null);
  const [deleting, setDeleting] = useState<ListenerRuleSummary | null>(null);

  useBreadcrumbs(
    ec2Crumbs(
      "load-balancers",
      { text: lb?.name || "Load balancer", href: lbHref(lbArn, "listeners") },
      { text: "Manage rules", href: lbRulesHref(lbArn, listenerArn) },
    ),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading listener rules</StatusIndicator>;
  if (error || !rulesData) {
    return (
      <Alert type="error" header="Couldn't load listener rules">
        {error?.message}
      </Alert>
    );
  }

  const rules = rulesData.rules;
  const tgNameByArn = Object.fromEntries((tgData?.targetGroups ?? []).map((g) => [g.arn, g.name]));
  const maxPriority = rules
    .filter((r) => !r.isDefault)
    .reduce((max, r) => Math.max(max, Number(r.priority) || 0), 0);

  return (
    <SpaceBetween size="l">
      <Table
        items={rules}
        trackBy="arn"
        header={
          <Header
            variant="h1"
            counter={`(${rules.length})`}
            description="Rules are evaluated in ascending priority order. The default rule matches all remaining requests."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button variant="primary" onClick={() => setModal({ mode: "add" })}>
                  Add rule
                </Button>
              </SpaceBetween>
            }
          >
            Listener rules
          </Header>
        }
        columnDefinitions={[
          { id: "priority", header: "Priority", width: 110, cell: (r) => (r.isDefault ? "Default" : r.priority) },
          { id: "cond", header: "If (conditions)", cell: (r) => formatConditionSummary(r.conditions) },
          { id: "action", header: "Then (action)", cell: (r) => formatActionSummary(r.action, tgNameByArn) },
          {
            id: "ops",
            header: "Actions",
            width: 160,
            cell: (r) =>
              r.isDefault ? (
                <Box color="text-body-secondary">Edit on listener</Box>
              ) : (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button variant="inline-link" onClick={() => setModal({ mode: "edit", rule: r })}>
                    Edit
                  </Button>
                  <Button variant="inline-link" onClick={() => setDeleting(r)}>
                    Delete
                  </Button>
                </SpaceBetween>
              ),
          },
        ]}
      />

      {modal && (
        <ListenerRuleModal
          listenerArn={listenerArn}
          targetGroups={tgData?.targetGroups ?? []}
          existing={modal.mode === "edit" ? modal.rule : undefined}
          nextPriority={maxPriority + 10}
          onDismiss={() => setModal(null)}
          onDone={() => {
            setModal(null);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete rule (priority ${deleting.priority})`}
          confirmLabel="Delete"
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/listeners?kind=rule&arn=${encodeURIComponent(deleting.arn)}`, { method: "DELETE" }),
              "Listener rule deleted.",
            );
            if (res.ok) {
              setDeleting(null);
              await mutate();
            }
          }}
        >
          <Box>Permanently delete this listener rule?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
