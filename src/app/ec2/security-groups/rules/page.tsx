"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { ec2Crumbs, groupHref, refreshGroups, RulesEditor } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { rulesError, type Direction, type SecurityGroup, type SgRule } from "@/lib/ec2";

export default function EditRulesPage() {
  return (
    <Suspense>
      <EditRules />
    </Suspense>
  );
}

function EditRules() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const direction: Direction = params.get("direction") === "outbound" ? "outbound" : "inbound";
  const { data: g, error, isLoading } = useApi<SecurityGroup>(id ? `/api/ec2/security-group?id=${encodeURIComponent(id)}` : null, { revalidateOnFocus: false });
  const title = direction === "inbound" ? "Edit inbound rules" : "Edit outbound rules";
  useBreadcrumbs(ec2Crumbs("security-groups", { text: g ? `${g.id} - ${g.name}` : id, href: groupHref(id) }, { text: title, href: `/ec2/security-groups/rules?id=${id}&direction=${direction}` }));
  if (isLoading) return <StatusIndicator type="loading">Loading security group</StatusIndicator>;
  if (error || !g) return <Alert type="error" header="Couldn't load the security group">{error?.message}</Alert>;
  return <RulesForm key={`${g.id}:${direction}`} g={g} direction={direction} title={title} />;
}

function RulesForm({ g, direction, title }: { g: SecurityGroup; direction: Direction; title: string }) {
  const router = useRouter();
  const run = useAction();
  const [rules, setRules] = useState<SgRule[]>(direction === "inbound" ? g.inbound : g.outbound);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = rulesError(rules, direction);
  const save = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () => api(`/api/ec2/security-group?id=${encodeURIComponent(g.id)}`, { method: "PUT", body: JSON.stringify({ direction, rules }) }),
      `${direction === "inbound" ? "Inbound" : "Outbound"} security group rules successfully modified on security group (${g.id} | ${g.name})`,
      { inlineError: true, successPath: "/ec2/security-groups/group" },
    );
    setBusy(false);
    if (r.ok) {
      await refreshGroups();
      router.push(`${groupHref(g.id)}&tab=${direction}`);
    } else setFailure(r.error);
  };
  return (
    <Form
      header={
        <Header variant="h1" description={direction === "inbound" ? "Inbound rules control the incoming traffic that's allowed to reach the instance." : "Outbound rules control the outgoing traffic that's allowed to leave the instance."}>
          {title}
        </Header>
      }
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(groupHref(g.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save rules
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">{direction === "inbound" ? "Inbound rules" : "Outbound rules"}</Header>}>
          <RulesEditor rules={rules} direction={direction} onChange={setRules} touched={touched} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
