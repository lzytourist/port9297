"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import { REGIONS } from "@/lib/regions";
import {
  fullRecordName,
  healthStatusIndicator,
  RECORD_TYPES,
  recordFormError,
  relativeRecordPrefix,
  ROUTING_POLICIES,
  routingPolicyLabel,
  stripTrailingDot,
  type AliasTargetCandidate,
  type DnsRecordItem,
  type DnsTestAnswer,
  type HealthCheckSummary,
  type RecordType,
  type RoutingPolicy,
  type TagPair,
} from "@/lib/route53";

// ---------- Breadcrumbs & Navigation Helpers ----------

export function r53Crumbs(section?: "zones" | "health-checks", ...pages: { text: string; href: string }[]) {
  return [
    { text: "Route 53", href: "/route53" },
    ...(section === "zones" ? [{ text: "Hosted zones", href: "/route53/hosted-zones" }] : []),
    ...(section === "health-checks" ? [{ text: "Health checks", href: "/route53/health-checks" }] : []),
    ...pages,
  ];
}

export const zoneHref = (id: string, tab?: string) =>
  `/route53/hosted-zones/zone?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

export const healthCheckHref = (id: string, tab?: string) =>
  `/route53/health-checks/check?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

export async function refreshRoute53() {
  await Promise.all([
    invalidate("/api/route53/dashboard"),
    invalidate("/api/route53/hosted-zones"),
    invalidate("/api/route53/hosted-zone"),
    invalidate("/api/route53/health-checks"),
    invalidate("/api/route53/health-check"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string | number) =>
  v !== undefined && v !== "" ? (
    <CopyToClipboard variant="inline" textToCopy={String(v)} copySuccessText="Copied" copyErrorText="Couldn't copy" />
  ) : (
    "-"
  );

export function HealthStatusIndicator({ status }: { status: string }) {
  const s = healthStatusIndicator(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- Create / Edit DNS Record Modal ----------

export function RecordFormModal(props: {
  zoneId: string;
  zoneName: string;
  existing?: DnsRecordItem;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { data: dash } = useApi<{ aliasTargets: AliasTargetCandidate[]; healthChecks: HealthCheckSummary[] }>(
    "/api/route53/dashboard",
  );

  const [subName, setSubName] = useState(
    props.existing ? relativeRecordPrefix(props.existing.name, props.zoneName) : "",
  );
  const [type, setType] = useState<RecordType>(props.existing?.type ?? "A");
  const [isAlias, setIsAlias] = useState(props.existing?.isAlias ?? false);
  const [ttl, setTtl] = useState(props.existing?.ttl ?? 300);
  const [valuesText, setValuesText] = useState(props.existing?.values.join("\n") ?? "");
  const [aliasHostedZoneId, setAliasHostedZoneId] = useState(props.existing?.aliasTarget?.hostedZoneId ?? "");
  const [aliasDnsName, setAliasDnsName] = useState(props.existing?.aliasTarget?.dnsName ?? "");
  const [evaluateTargetHealth, setEvaluateTargetHealth] = useState(
    props.existing?.aliasTarget?.evaluateTargetHealth ?? false,
  );
  const [routingPolicy, setRoutingPolicy] = useState<RoutingPolicy>(props.existing?.routingPolicy ?? "SIMPLE");
  const [setIdentifier, setSetIdentifier] = useState(props.existing?.setIdentifier ?? "");
  const [weight, setWeight] = useState(props.existing?.weight ?? 50);
  const [region, setRegion] = useState(props.existing?.region ?? "us-east-1");
  const [failover, setFailover] = useState<"PRIMARY" | "SECONDARY">(props.existing?.failover ?? "PRIMARY");
  const [healthCheckId, setHealthCheckId] = useState(props.existing?.healthCheckId ?? "");

  const values = valuesText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const recordPayload = {
    name: subName,
    type,
    routingPolicy,
    isAlias,
    ttl: isAlias ? undefined : ttl,
    values: isAlias ? [] : values,
    aliasTarget: isAlias
      ? { hostedZoneId: aliasHostedZoneId, dnsName: aliasDnsName, evaluateTargetHealth }
      : undefined,
    setIdentifier: routingPolicy !== "SIMPLE" ? setIdentifier : undefined,
    weight: routingPolicy === "WEIGHTED" ? weight : undefined,
    region: routingPolicy === "LATENCY" ? region : undefined,
    failover: routingPolicy === "FAILOVER" ? failover : undefined,
    healthCheckId: healthCheckId || undefined,
  };

  const problem = recordFormError({ ...recordPayload, zoneName: props.zoneName });
  const previewFqdn = fullRecordName(subName, props.zoneName);
  const aliasCandidates = dash?.aliasTargets ?? [];
  const healthChecks = dash?.healthChecks ?? [];

  return (
    <FormModal
      title={props.existing ? `Edit record (${props.existing.name})` : "Create record"}
      submitLabel={props.existing ? "Save changes" : "Create record"}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/route53/records", {
              method: "POST",
              body: JSON.stringify({
                action: "save",
                zoneId: props.zoneId,
                zoneName: props.zoneName,
                record: recordPayload,
                previous: props.existing,
              }),
            }),
          props.existing ? `Updated ${previewFqdn} (${type}).` : `Created ${previewFqdn} (${type}).`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRoute53();
          props.onDone();
        }
        return res;
      }}
    >
      <ColumnLayout columns={2}>
        <FormField
          label="Record name"
          description={`Resolves to: ${previewFqdn} (leave blank for zone apex ${stripTrailingDot(props.zoneName)})`}
        >
          <Input value={subName} placeholder="api" onChange={({ detail }) => setSubName(detail.value)} />
        </FormField>
        <FormField label="Record type">
          <Select
            selectedOption={{ value: type, label: type }}
            options={RECORD_TYPES.filter((t) => t !== "SOA").map((t) => ({ value: t, label: t }))}
            onChange={({ detail }) => setType((detail.selectedOption.value as RecordType) ?? "A")}
          />
        </FormField>
      </ColumnLayout>

      <Checkbox checked={isAlias} onChange={({ detail }) => setIsAlias(detail.checked)}>
        Alias (route traffic to an Application/Network Load Balancer, S3 website, or another resource)
      </Checkbox>

      {isAlias ? (
        <SpaceBetween size="m">
          {aliasCandidates.length > 0 && (
            <FormField label="Choose a local alias target (quick-fill)">
              <Select
                selectedOption={
                  aliasCandidates.find(
                    (c) => c.dnsName === aliasDnsName && c.hostedZoneId === aliasHostedZoneId,
                  )
                    ? {
                        value: `${aliasHostedZoneId}|${aliasDnsName}`,
                        label: aliasCandidates.find(
                          (c) => c.dnsName === aliasDnsName && c.hostedZoneId === aliasHostedZoneId,
                        )!.label,
                      }
                    : null
                }
                placeholder="Select an ALB, NLB, or S3 bucket..."
                options={aliasCandidates.map((c) => ({
                  value: `${c.hostedZoneId}|${c.dnsName}`,
                  label: c.label,
                  description: c.description,
                }))}
                onChange={({ detail }) => {
                  const val = detail.selectedOption.value ?? "";
                  const sep = val.indexOf("|");
                  if (sep >= 0) {
                    setAliasHostedZoneId(val.slice(0, sep));
                    setAliasDnsName(val.slice(sep + 1));
                  }
                }}
              />
            </FormField>
          )}
          <ColumnLayout columns={2}>
            <FormField label="Target DNS name">
              <Input
                value={aliasDnsName}
                placeholder="127.0.0.1:44163"
                onChange={({ detail }) => setAliasDnsName(detail.value)}
              />
            </FormField>
            <FormField label="Alias hosted zone ID">
              <Input
                value={aliasHostedZoneId}
                placeholder="Z35SXDOTRQ7X7K"
                onChange={({ detail }) => setAliasHostedZoneId(detail.value)}
              />
            </FormField>
          </ColumnLayout>
          <Checkbox checked={evaluateTargetHealth} onChange={({ detail }) => setEvaluateTargetHealth(detail.checked)}>
            Evaluate target health
          </Checkbox>
        </SpaceBetween>
      ) : (
        <SpaceBetween size="m">
          <FormField
            label="Value (one entry per line)"
            description={
              type === "TXT" || type === "SPF"
                ? "TXT values are automatically wrapped in quotes if omitted."
                : type === "MX"
                  ? "Format: priority host (e.g. 10 mail.example.com)"
                  : "e.g. 10.0.1.10"
            }
          >
            <Textarea
              rows={4}
              value={valuesText}
              placeholder={type === "A" ? "10.0.1.10\n10.0.1.11" : type === "TXT" ? "v=spf1 -all" : ""}
              onChange={({ detail }) => setValuesText(detail.value)}
            />
          </FormField>
          <FormField label="TTL (seconds)">
            <Input type="number" value={String(ttl)} onChange={({ detail }) => setTtl(Number(detail.value))} />
          </FormField>
        </SpaceBetween>
      )}

      <ColumnLayout columns={2}>
        <FormField label="Routing policy">
          <Select
            selectedOption={{ value: routingPolicy, label: routingPolicyLabel(routingPolicy) }}
            options={ROUTING_POLICIES.map((p) => ({ value: p, label: routingPolicyLabel(p) }))}
            onChange={({ detail }) => setRoutingPolicy((detail.selectedOption.value as RoutingPolicy) ?? "SIMPLE")}
          />
        </FormField>
        {routingPolicy !== "SIMPLE" && (
          <FormField label="Record ID (SetIdentifier)" description="Unique label differentiating records with the same name and type.">
            <Input value={setIdentifier} placeholder="primary-us-east-1" onChange={({ detail }) => setSetIdentifier(detail.value)} />
          </FormField>
        )}
      </ColumnLayout>

      {routingPolicy === "WEIGHTED" && (
        <FormField label="Weight (0–255)">
          <Input type="number" value={String(weight)} onChange={({ detail }) => setWeight(Number(detail.value))} />
        </FormField>
      )}

      {routingPolicy === "LATENCY" && (
        <FormField label="AWS Region">
          <Select
            selectedOption={{ value: region, label: region }}
            options={REGIONS.map((r) => ({ value: r.id, label: `${r.id} (${r.name})` }))}
            onChange={({ detail }) => setRegion(detail.selectedOption.value ?? "us-east-1")}
          />
        </FormField>
      )}

      {routingPolicy === "FAILOVER" && (
        <FormField label="Failover record type">
          <Select
            selectedOption={{ value: failover, label: failover }}
            options={[
              { value: "PRIMARY", label: "PRIMARY" },
              { value: "SECONDARY", label: "SECONDARY" },
            ]}
            onChange={({ detail }) => setFailover(detail.selectedOption.value === "SECONDARY" ? "SECONDARY" : "PRIMARY")}
          />
        </FormField>
      )}

      <FormField label="Health check — optional">
        <Select
          selectedOption={
            healthCheckId
              ? {
                  value: healthCheckId,
                  label: healthChecks.find((h) => h.id === healthCheckId)?.name || healthCheckId,
                }
              : { value: "", label: "None" }
          }
          options={[
            { value: "", label: "None" },
            ...healthChecks.map((h) => ({
              value: h.id,
              label: `${h.name} (${h.overallStatus})`,
              description: `${h.type} · ${h.ipAddress || h.fqdn}:${h.port}${h.resourcePath || ""}`,
            })),
          ]}
          onChange={({ detail }) => setHealthCheckId(detail.selectedOption.value ?? "")}
        />
      </FormField>
    </FormModal>
  );
}

// ---------- Test DNS Answer Modal ----------

export function TestDnsModal(props: {
  zoneId: string;
  zoneName: string;
  initialRecordName?: string;
  initialRecordType?: RecordType;
  onDismiss: () => void;
}) {
  const run = useAction();
  const [recordName, setRecordName] = useState(
    props.initialRecordName ? relativeRecordPrefix(props.initialRecordName, props.zoneName) : "",
  );
  const [recordType, setRecordType] = useState<RecordType>(props.initialRecordType ?? "A");
  const [resolverIp, setResolverIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [answer, setAnswer] = useState<DnsTestAnswer | null>(null);

  const fqdn = fullRecordName(recordName, props.zoneName);

  async function test() {
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<DnsTestAnswer>("/api/route53/records", {
          method: "POST",
          body: JSON.stringify({
            action: "test-dns",
            zoneId: props.zoneId,
            recordName: fqdn,
            recordType,
            resolverIp: resolverIp.trim() || undefined,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setAnswer(null);
      return;
    }
    setAnswer(res.value);
  }

  return (
    <Modal
      visible
      size="large"
      header={`Test DNS response in ${stripTrailingDot(props.zoneName)}`}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Close
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void test()}>
              Get response
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box color="text-body-secondary">
          Calls <code>route53:TestDNSAnswer</code> against the emulator to simulate how Route 53 authoritative name servers answer a DNS query — including Alias records to ALBs and routing policies.
        </Box>
        <ColumnLayout columns={3}>
          <FormField label="Record name" description={`Query: ${fqdn}`}>
            <Input value={recordName} placeholder="api" onChange={({ detail }) => setRecordName(detail.value)} />
          </FormField>
          <FormField label="Record type">
            <Select
              selectedOption={{ value: recordType, label: recordType }}
              options={RECORD_TYPES.map((t) => ({ value: t, label: t }))}
              onChange={({ detail }) => setRecordType((detail.selectedOption.value as RecordType) ?? "A")}
            />
          </FormField>
          <FormField label="Resolver IP (optional)">
            <Input value={resolverIp} placeholder="198.51.100.1" onChange={({ detail }) => setResolverIp(detail.value)} />
          </FormField>
        </ColumnLayout>

        <ActionErrorAlert error={error} />

        {answer && (
          <SpaceBetween size="s">
            <Alert type={answer.responseCode === "NOERROR" ? "success" : "warning"}>
              Response code: <b>{answer.responseCode}</b> · Protocol: {answer.protocol} · Nameserver: {answer.nameserver || "-"}
            </Alert>
            <CodeBlock
              label={`Returned values for ${answer.recordName} (${answer.recordType})`}
              code={answer.recordData.length ? answer.recordData.join("\n") : "(no records returned)"}
            />
          </SpaceBetween>
        )}
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Shared Tags Tab ----------

export function Route53TagsTab(props: {
  endpoint: "/api/route53/hosted-zone" | "/api/route53/health-check";
  id: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);

  return (
    <>
      <Table
        items={props.tags}
        trackBy="key"
        header={
          <Header
            variant="h2"
            counter={`(${props.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(props.tags.map((t) => ({ ...t })));
                  setEditing(true);
                }}
              >
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center">No tags.</Box>}
      />
      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(draft)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const res = await run(
              () =>
                api(props.endpoint, {
                  method: "PATCH",
                  body: JSON.stringify({ id: props.id, kind: "tags", tags: draft }),
                }),
              "Tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              props.onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </>
  );
}
