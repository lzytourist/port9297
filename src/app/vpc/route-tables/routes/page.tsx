"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Autosuggest from "@cloudscape-design/components/autosuggest";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshVpc, routeTableHref, State, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import type { InstanceSummary } from "@/lib/ec2";
import { routesError, TARGET_KINDS, targetKindOf, type InternetGateway, type NatGateway, type RouteTable, type TargetKind } from "@/lib/vpc";

interface Row {
  destination: string;
  kind: TargetKind | "";
  target: string;
  state?: string;
}

const GRID = "minmax(180px, 1fr) minmax(170px, 1fr) minmax(220px, 1.4fr) 110px 90px";

export default function EditRoutesPage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

function Loader() {
  const id = useSearchParams().get("id") ?? "";
  const { data: r, error, isLoading } = useApi<RouteTable>(id ? `/api/vpc/route-table?id=${encodeURIComponent(id)}` : null, { revalidateOnFocus: false });
  useBreadcrumbs(vpcCrumbs("route-tables", { text: id, href: routeTableHref(id) }, { text: "Edit routes", href: `/vpc/route-tables/routes?id=${id}` }));
  if (isLoading) return <StatusIndicator type="loading">Loading route table</StatusIndicator>;
  if (error || !r) return <Alert type="error" header="Couldn't load the route table">{error?.message}</Alert>;
  return <RoutesForm r={r} />;
}

function RoutesForm({ r }: { r: RouteTable }) {
  const router = useRouter();
  const run = useAction();
  // The local route and gateway-endpoint routes can't be edited here.
  const fixed = r.routes.filter((x) => x.kind === "local" || x.kind === "vpce" || !x.destination.includes("/"));
  const [rows, setRows] = useState<Row[]>(r.routes.filter((x) => !fixed.includes(x)).map((x) => ({ destination: x.destination, kind: x.kind === "other" ? "" : x.kind, target: x.target, state: x.state })));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const igws = (useApi<{ internetGateways: InternetGateway[] }>("/api/vpc/internet-gateways").data?.internetGateways ?? []).filter((g) => g.vpcId === r.vpcId);
  const nats = (useApi<{ natGateways: NatGateway[] }>("/api/vpc/nat-gateways").data?.natGateways ?? []).filter((n) => n.vpcId === r.vpcId && n.state !== "deleted" && n.state !== "deleting");
  const instances = (useApi<{ instances: InstanceSummary[] }>("/api/ec2/instances").data?.instances ?? []).filter((i) => i.vpcId === r.vpcId && i.state !== "terminated");
  const candidates = (kind: Row["kind"]) => {
    if (kind === "igw") return igws.map((g) => ({ value: g.id, description: g.name || undefined }));
    if (kind === "nat") return nats.map((n) => ({ value: n.id, description: n.name || undefined }));
    if (kind === "instance") return instances.map((i) => ({ value: i.id, description: i.name || undefined }));
    return [];
  };
  const routes = rows.map((x) => ({ destination: x.destination.trim(), target: x.target.trim() }));
  const problem = routesError(routes) ?? (rows.find((x) => x.target && targetKindOf(x.target.trim()) !== x.kind) ? "A target ID doesn't match its target type." : null);
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const res = await run(() => api(`/api/vpc/route-table?id=${r.id}`, { method: "PUT", body: JSON.stringify({ routes }) }), `Updated routes for ${r.id}${r.name ? ` / ${r.name}` : ""} successfully.`, { successPath: routeTableHref(r.id), inlineError: true });
    setBusy(false);
    if (!res.ok) return setFailure(res.error);
    await refreshVpc();
    router.push(routeTableHref(r.id));
  };
  const head = (t: string) => <Box variant="awsui-key-label">{t}</Box>;
  return (
    <Form
      header={<Header variant="h1">Edit routes</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(routeTableHref(r.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save changes
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container>
          <SpaceBetween size="s">
            <div style={{ display: "grid", gridTemplateColumns: GRID, gap: 12 }}>
              {head("Destination")}
              <div style={{ gridColumn: "span 2" }}>{head("Target")}</div>
              {head("Status")}
              {head("Propagated")}
            </div>
            {fixed.map((x) => (
              <div key={x.destination} style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, alignItems: "center" }}>
                <Input value={x.destination} disabled ariaLabel="Destination" />
                <div style={{ gridColumn: "span 2" }}>
                  <Input value={x.target} disabled ariaLabel="Target" />
                </div>
                <State state={x.state} />
                <Box>No</Box>
              </div>
            ))}
            {rows.map((x, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: GRID, gap: 12, alignItems: "start" }}>
                <Input value={x.destination} placeholder="0.0.0.0/0" invalid={touched && !routes[i].destination} onChange={({ detail }) => setRow(i, { destination: detail.value })} ariaLabel="Destination" />
                <Select
                  selectedOption={x.kind ? { value: x.kind, label: TARGET_KINDS.find((k) => k.value === x.kind)?.label ?? x.kind } : null}
                  placeholder="Select a target"
                  options={TARGET_KINDS.map((k) => ({ value: k.value, label: k.label }))}
                  onChange={({ detail }) => setRow(i, { kind: detail.selectedOption.value as TargetKind, target: "" })}
                  ariaLabel="Target type"
                />
                <Autosuggest
                  value={x.target}
                  disabled={!x.kind}
                  placeholder={x.kind ? `${TARGET_KINDS.find((k) => k.value === x.kind)?.prefix ?? ""}...` : ""}
                  options={candidates(x.kind)}
                  enteredTextLabel={(v) => `Use: "${v}"`}
                  empty="No matching resources in this VPC"
                  onChange={({ detail }) => setRow(i, { target: detail.value })}
                  ariaLabel="Target ID"
                />
                <Box>{x.state ? <State state={x.state} /> : "-"}</Box>
                <Button onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>
              </div>
            ))}
            <Box>
              <Button onClick={() => setRows([...rows, { destination: "", kind: "", target: "" }])}>Add route</Button>
            </Box>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </Form>
  );
}
