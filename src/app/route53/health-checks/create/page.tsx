"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { healthCheckHref, r53Crumbs, refreshRoute53 } from "@/components/route53";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import type { LoadBalancerSummary } from "@/lib/elb-asg";
import {
  HEALTH_CHECK_TYPES,
  healthCheckFormError,
  type HealthCheckType,
  type TagPair,
} from "@/lib/route53";

export default function CreateHealthCheckPage() {
  useBreadcrumbs(r53Crumbs("health-checks", { text: "Create health check", href: "/route53/health-checks/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: lbData } = useApi<{ loadBalancers: LoadBalancerSummary[] }>("/api/ec2/load-balancers");

  const [name, setName] = useState("");
  const [endpointMode, setEndpointMode] = useState<"ip" | "fqdn">("ip");
  const [type, setType] = useState<HealthCheckType>("HTTP");
  const [ipAddress, setIpAddress] = useState("127.0.0.1");
  const [fqdn, setFqdn] = useState("");
  const [port, setPort] = useState(80);
  const [resourcePath, setResourcePath] = useState("/");
  const [searchString, setSearchString] = useState("");
  const [requestInterval, setRequestInterval] = useState<10 | 30>(30);
  const [failureThreshold, setFailureThreshold] = useState(3);
  const [inverted, setInverted] = useState(false);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const localAlbs = (lbData?.loadBalancers ?? []).filter(
    (lb) => lb.type === "application" && /^127\.0\.0\.1:\d+$/.test(lb.dnsName),
  );

  const isTcp = type === "TCP";
  const isStr = type === "HTTP_STR_MATCH" || type === "HTTPS_STR_MATCH";

  const problem =
    healthCheckFormError({
      type,
      endpointMode,
      ipAddress,
      fqdn,
      port,
      requestInterval,
      failureThreshold,
      searchString,
    }) || tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ id: string }>("/api/route53/health-checks", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim() || undefined,
            endpointMode,
            type,
            ipAddress: endpointMode === "ip" ? ipAddress.trim() : undefined,
            fqdn: endpointMode === "fqdn" ? fqdn.trim() : undefined,
            port,
            resourcePath: !isTcp ? resourcePath.trim() || "/" : undefined,
            searchString: isStr ? searchString.trim() : undefined,
            requestInterval,
            failureThreshold,
            inverted,
            tags,
          }),
        }),
      () => `Health check ${name.trim() || "created"} created.`,
      { inlineError: true, successPath: "/route53/health-checks/check" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshRoute53();
    router.push(healthCheckHref(res.value.id));
  }

  return (
    <Form
      header={<Header variant="h1">Create health check</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/route53/health-checks")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create health check
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Configure health check</Header>}>
          <SpaceBetween size="m">
            <FormField label="Name — optional" description="Stored as the Name tag on the health check.">
              <Input value={name} placeholder="api-health-check" onChange={({ detail }) => setName(detail.value)} />
            </FormField>

            {localAlbs.length > 0 && (
              <FormField
                label="Quick-fill from a local Application Load Balancer"
                description="Points this HTTP health check directly at a live emulator ALB listener socket."
              >
                <Select
                  selectedOption={null}
                  placeholder="Choose a local ALB endpoint..."
                  options={localAlbs.map((lb) => ({
                    value: lb.dnsName,
                    label: `${lb.name} (${lb.dnsName})`,
                    description: `State: ${lb.state}`,
                  }))}
                  onChange={({ detail }) => {
                    const dns = detail.selectedOption.value ?? "";
                    const [ip, p] = dns.split(":");
                    if (ip && p) {
                      setEndpointMode("ip");
                      setType("HTTP");
                      setIpAddress(ip);
                      setPort(Number(p));
                    }
                  }}
                />
              </FormField>
            )}

            <FormField label="Specify endpoint by">
              <RadioGroup
                value={endpointMode}
                onChange={({ detail }) => setEndpointMode(detail.value === "fqdn" ? "fqdn" : "ip")}
                items={[
                  { value: "ip", label: "IP address" },
                  { value: "fqdn", label: "Domain name" },
                ]}
              />
            </FormField>

            <ColumnLayout columns={3}>
              <FormField label="Protocol">
                <Select
                  selectedOption={{ value: type, label: type }}
                  options={HEALTH_CHECK_TYPES.map((t) => ({ value: t, label: t }))}
                  onChange={({ detail }) => {
                    const next = (detail.selectedOption.value as HealthCheckType) ?? "HTTP";
                    setType(next);
                    if (next.startsWith("HTTPS") && port === 80) setPort(443);
                    if (next.startsWith("HTTP") && !next.startsWith("HTTPS") && port === 443) setPort(80);
                  }}
                />
              </FormField>
              {endpointMode === "ip" ? (
                <FormField label="IP address">
                  <Input value={ipAddress} placeholder="127.0.0.1" onChange={({ detail }) => setIpAddress(detail.value)} />
                </FormField>
              ) : (
                <FormField label="Domain name">
                  <Input value={fqdn} placeholder="api.example.com" onChange={({ detail }) => setFqdn(detail.value)} />
                </FormField>
              )}
              <FormField label="Port">
                <Input type="number" value={String(port)} onChange={({ detail }) => setPort(Number(detail.value))} />
              </FormField>
            </ColumnLayout>

            {!isTcp && (
              <FormField label="Path" description="Request path checked on the endpoint (e.g. /health or /ping).">
                <Input value={resourcePath} placeholder="/health" onChange={({ detail }) => setResourcePath(detail.value)} />
              </FormField>
            )}

            {isStr && (
              <FormField label="Search string" description="Text that must appear in the first 5,120 bytes of the response body.">
                <Input value={searchString} placeholder="ok" onChange={({ detail }) => setSearchString(detail.value)} />
              </FormField>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Advanced configuration</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Request interval">
                <RadioGroup
                  value={String(requestInterval)}
                  onChange={({ detail }) => setRequestInterval(detail.value === "10" ? 10 : 30)}
                  items={[
                    { value: "30", label: "Standard (30 seconds)" },
                    { value: "10", label: "Fast (10 seconds)" },
                  ]}
                />
              </FormField>
              <FormField label="Failure threshold (1–10)">
                <Input
                  type="number"
                  value={String(failureThreshold)}
                  onChange={({ detail }) => setFailureThreshold(Number(detail.value))}
                />
              </FormField>
            </ColumnLayout>

            <Checkbox checked={inverted} onChange={({ detail }) => setInverted(detail.checked)}>
              Invert health check status
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
