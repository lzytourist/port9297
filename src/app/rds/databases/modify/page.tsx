"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { clusterHref, instanceHref, rdsCrumbs, refreshRds } from "@/components/rds";
import { api } from "@/lib/api";
import {
  acuRangeError,
  AURORA_CLASSES,
  ENGINES,
  isKnownEngine,
  masterPasswordError,
  RDS_INSTANCE_CLASSES,
  type DbClusterDetails,
  type DbInstanceDetails,
  type RdsCreateOptions,
} from "@/lib/rds";

export default function ModifyDatabasePage() {
  return (
    <Suspense>
      <ModifyDatabaseLoader />
    </Suspense>
  );
}

function ModifyDatabaseLoader() {
  const params = useSearchParams();
  const kind = params.get("kind") === "cluster" ? "cluster" : "instance";
  const id = params.get("id") ?? "";
  const { data: options } = useApi<RdsCreateOptions>("/api/rds/options");
  const clusterRes = useApi<{ cluster: DbClusterDetails }>(kind === "cluster" && id ? `/api/rds/cluster?id=${encodeURIComponent(id)}` : null);
  const instRes = useApi<DbInstanceDetails>(kind === "instance" && id ? `/api/rds/instance?id=${encodeURIComponent(id)}` : null);

  useBreadcrumbs(
    rdsCrumbs(
      "databases",
      { text: id, href: kind === "cluster" ? clusterHref(id) : instanceHref(id) },
      { text: "Modify", href: `/rds/databases/modify?kind=${kind}&id=${encodeURIComponent(id)}` },
    ),
  );

  if (kind === "cluster") {
    if (clusterRes.isLoading) return <StatusIndicator type="loading">Loading DB cluster</StatusIndicator>;
    if (clusterRes.error || !clusterRes.data) {
      return <Alert type="error" header="Couldn't load the DB cluster">{clusterRes.error?.message}</Alert>;
    }
    return <ModifyClusterForm cluster={clusterRes.data.cluster} options={options} />;
  }

  if (instRes.isLoading) return <StatusIndicator type="loading">Loading DB instance</StatusIndicator>;
  if (instRes.error || !instRes.data) {
    return <Alert type="error" header="Couldn't load the DB instance">{instRes.error?.message}</Alert>;
  }
  return <ModifyInstanceForm inst={instRes.data} options={options} />;
}

function ModifyClusterForm({ cluster, options }: { cluster: DbClusterDetails; options?: RdsCreateOptions }) {
  const router = useRouter();
  const run = useAction();
  const [minAcu, setMinAcu] = useState(cluster.serverlessV2?.minCapacity ?? 0.5);
  const [maxAcu, setMaxAcu] = useState(cluster.serverlessV2?.maxCapacity ?? 16);
  const [updateAcu, setUpdateAcu] = useState(Boolean(cluster.serverlessV2));
  const [credAction, setCredAction] = useState<"keep" | "password" | "secrets-manager">("keep");
  const [newPassword, setNewPassword] = useState("");
  const [sgIds, setSgIds] = useState<string[]>(cluster.securityGroups.map((g) => g.id));
  const [paramGroup, setParamGroup] = useState(cluster.parameterGroup ?? "");
  const [enableDataApi, setEnableDataApi] = useState(cluster.httpEndpointEnabled);
  const [backupRetention, setBackupRetention] = useState(cluster.backupRetentionPeriod);
  const [logExports, setLogExports] = useState<string[]>(cluster.logExports);
  const [deletionProtection, setDeletionProtection] = useState(cluster.deletionProtection);
  const [applyImmediately, setApplyImmediately] = useState(true);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const logTypes = isKnownEngine(cluster.engine) ? ENGINES[cluster.engine].logTypes : [];
  const sgOptions = (options?.securityGroups ?? [])
    .filter((g) => !cluster.vpcId || g.vpcId === cluster.vpcId)
    .map((g) => ({ value: g.id, label: `${g.name} (${g.id})` }));
  const pgOptions = (options?.parameterGroups ?? [])
    .filter((g) => g.kind === "cluster")
    .map((g) => ({ value: g.name, label: g.name, description: g.family }));

  const problem =
    (updateAcu ? acuRangeError(minAcu, maxAcu) : null) ||
    (credAction === "password" ? masterPasswordError(newPassword) : null);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const enableLogTypes = logExports.filter((l) => !cluster.logExports.includes(l));
    const disableLogTypes = cluster.logExports.filter((l) => !logExports.includes(l));
    const dest = clusterHref(cluster.id);
    const res = await run(
      () =>
        api("/api/rds/cluster", {
          method: "PATCH",
          body: JSON.stringify({
            id: cluster.id,
            applyImmediately,
            ...(updateAcu ? { serverlessV2: { minCapacity: minAcu, maxCapacity: maxAcu } } : {}),
            ...(credAction === "password" ? { masterUserPassword: newPassword } : {}),
            ...(credAction === "secrets-manager" ? { manageMasterUserPassword: true } : {}),
            ...(sgIds.length ? { vpcSecurityGroupIds: sgIds } : {}),
            ...(paramGroup ? { parameterGroup: paramGroup } : {}),
            enableHttpEndpoint: enableDataApi,
            backupRetentionPeriod: backupRetention,
            deletionProtection,
            enableLogTypes,
            disableLogTypes,
          }),
        }),
      `DB cluster ${cluster.id} modified.`,
      { inlineError: true, successPath: dest },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshRds();
    router.push(dest);
  }

  return (
    <Form
      header={<Header variant="h1">Modify DB cluster: {cluster.id}</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(clusterHref(cluster.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Modify cluster
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />
        <Container header={<Header variant="h2">Capacity & Data API</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={enableDataApi} onChange={({ detail }) => setEnableDataApi(detail.checked)}>
              Enable RDS Data API (HTTP endpoint for Query Editor)
            </Checkbox>
            <Checkbox checked={updateAcu} onChange={({ detail }) => setUpdateAcu(detail.checked)}>
              Configure Aurora Serverless v2 scaling range
            </Checkbox>
            {updateAcu && (
              <ColumnLayout columns={2}>
                <FormField label="Minimum ACUs">
                  <Input type="number" step={0.5} value={String(minAcu)} onChange={({ detail }) => setMinAcu(Number(detail.value))} />
                </FormField>
                <FormField label="Maximum ACUs">
                  <Input type="number" step={0.5} value={String(maxAcu)} onChange={({ detail }) => setMaxAcu(Number(detail.value))} />
                </FormField>
              </ColumnLayout>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Credentials & Security</Header>}>
          <SpaceBetween size="m">
            <FormField label="Master password">
              <RadioGroup
                value={credAction}
                onChange={({ detail }) => setCredAction(detail.value as "keep" | "password" | "secrets-manager")}
                items={[
                  { value: "keep", label: "Keep existing credentials" },
                  { value: "password", label: "Set a new self-managed master password" },
                  { value: "secrets-manager", label: "Manage master password in AWS Secrets Manager" },
                ]}
              />
            </FormField>
            {credAction === "password" && (
              <FormField label="New master password">
                <Input type="password" value={newPassword} onChange={({ detail }) => setNewPassword(detail.value)} />
              </FormField>
            )}
            <FormField label="VPC security groups">
              <Multiselect
                selectedOptions={sgOptions.filter((o) => sgIds.includes(o.value))}
                options={sgOptions}
                onChange={({ detail }) => setSgIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Additional configuration</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="DB cluster parameter group">
                <Select
                  selectedOption={pgOptions.find((o) => o.value === paramGroup) ?? null}
                  options={pgOptions}
                  placeholder={cluster.parameterGroup || "Choose parameter group"}
                  onChange={({ detail }) => setParamGroup(detail.selectedOption.value ?? "")}
                />
              </FormField>
              <FormField label="Backup retention period (days)">
                <Input type="number" value={String(backupRetention)} onChange={({ detail }) => setBackupRetention(Number(detail.value))} />
              </FormField>
            </ColumnLayout>
            {logTypes.length > 0 && (
              <FormField label="CloudWatch log exports">
                <SpaceBetween direction="horizontal" size="m">
                  {logTypes.map((lt) => (
                    <Checkbox
                      key={lt}
                      checked={logExports.includes(lt)}
                      onChange={({ detail }) =>
                        setLogExports(detail.checked ? [...logExports, lt] : logExports.filter((x) => x !== lt))
                      }
                    >
                      {lt}
                    </Checkbox>
                  ))}
                </SpaceBetween>
              </FormField>
            )}
            <Checkbox checked={deletionProtection} onChange={({ detail }) => setDeletionProtection(detail.checked)}>
              Enable deletion protection
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Schedule of modifications</Header>}>
          <RadioGroup
            value={applyImmediately ? "now" : "window"}
            onChange={({ detail }) => setApplyImmediately(detail.value === "now")}
            items={[
              { value: "now", label: "Apply immediately" },
              { value: "window", label: "Apply during the next scheduled maintenance window" },
            ]}
          />
        </Container>
      </SpaceBetween>
    </Form>
  );
}

function ModifyInstanceForm({ inst, options }: { inst: DbInstanceDetails; options?: RdsCreateOptions }) {
  const router = useRouter();
  const run = useAction();
  const isClusterMember = Boolean(inst.clusterId);
  const [instanceClass, setInstanceClass] = useState(inst.instanceClass);
  const [allocatedStorage, setAllocatedStorage] = useState(inst.allocatedStorage ?? 20);
  const [publiclyAccessible, setPubliclyAccessible] = useState(inst.publiclyAccessible);
  const [multiAz, setMultiAz] = useState(inst.multiAz);
  const [credAction, setCredAction] = useState<"keep" | "password" | "secrets-manager">("keep");
  const [newPassword, setNewPassword] = useState("");
  const [sgIds, setSgIds] = useState<string[]>(inst.securityGroups.map((g) => g.id));
  const [paramGroup, setParamGroup] = useState(inst.parameterGroups[0]?.name ?? "");
  const [backupRetention, setBackupRetention] = useState(inst.backupRetentionPeriod);
  const [logExports, setLogExports] = useState<string[]>(inst.logExports);
  const [deletionProtection, setDeletionProtection] = useState(inst.deletionProtection);
  const [applyImmediately, setApplyImmediately] = useState(true);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const classList = isClusterMember ? AURORA_CLASSES : RDS_INSTANCE_CLASSES;
  const classOptions = classList.map((c) => ({ value: c.value, label: c.label, description: c.description }));
  const logTypes = isKnownEngine(inst.engine) ? ENGINES[inst.engine].logTypes : [];
  const sgOptions = (options?.securityGroups ?? [])
    .filter((g) => !inst.vpcId || g.vpcId === inst.vpcId)
    .map((g) => ({ value: g.id, label: `${g.name} (${g.id})` }));
  const pgOptions = (options?.parameterGroups ?? [])
    .filter((g) => g.kind === "instance")
    .map((g) => ({ value: g.name, label: g.name, description: g.family }));

  const problem = credAction === "password" ? masterPasswordError(newPassword) : null;

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const enableLogTypes = logExports.filter((l) => !inst.logExports.includes(l));
    const disableLogTypes = inst.logExports.filter((l) => !logExports.includes(l));
    const dest = instanceHref(inst.id);
    const res = await run(
      () =>
        api("/api/rds/instance", {
          method: "PATCH",
          body: JSON.stringify({
            id: inst.id,
            applyImmediately,
            instanceClass,
            ...(!isClusterMember ? { allocatedStorage, multiAz, backupRetentionPeriod: backupRetention } : {}),
            publiclyAccessible,
            ...(credAction === "password" ? { masterUserPassword: newPassword } : {}),
            ...(credAction === "secrets-manager" ? { manageMasterUserPassword: true } : {}),
            ...(!isClusterMember && sgIds.length ? { vpcSecurityGroupIds: sgIds } : {}),
            ...(paramGroup ? { parameterGroup: paramGroup } : {}),
            deletionProtection,
            ...(!isClusterMember ? { enableLogTypes, disableLogTypes } : {}),
          }),
        }),
      `DB instance ${inst.id} modified.`,
      { inlineError: true, successPath: dest },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshRds();
    router.push(dest);
  }

  return (
    <Form
      header={<Header variant="h1">Modify DB instance: {inst.id}</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(instanceHref(inst.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Modify DB instance
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />
        <Container header={<Header variant="h2">Instance configuration & storage</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="DB instance class">
                <Select
                  selectedOption={classOptions.find((o) => o.value === instanceClass) ?? { value: instanceClass, label: instanceClass }}
                  options={classOptions}
                  onChange={({ detail }) => setInstanceClass(detail.selectedOption.value ?? instanceClass)}
                />
              </FormField>
              {!isClusterMember && (
                <FormField label="Allocated storage (GiB)">
                  <Input type="number" value={String(allocatedStorage)} onChange={({ detail }) => setAllocatedStorage(Number(detail.value))} />
                </FormField>
              )}
            </ColumnLayout>
            <Checkbox checked={publiclyAccessible} onChange={({ detail }) => setPubliclyAccessible(detail.checked)}>
              Publicly accessible
            </Checkbox>
            {!isClusterMember && (
              <Checkbox checked={multiAz} onChange={({ detail }) => setMultiAz(detail.checked)}>
                Multi-AZ deployment
              </Checkbox>
            )}
          </SpaceBetween>
        </Container>

        {!isClusterMember && (
          <Container header={<Header variant="h2">Credentials & Security</Header>}>
            <SpaceBetween size="m">
              <FormField label="Master password">
                <RadioGroup
                  value={credAction}
                  onChange={({ detail }) => setCredAction(detail.value as "keep" | "password" | "secrets-manager")}
                  items={[
                    { value: "keep", label: "Keep existing credentials" },
                    { value: "password", label: "Set a new self-managed master password" },
                    { value: "secrets-manager", label: "Manage master password in AWS Secrets Manager" },
                  ]}
                />
              </FormField>
              {credAction === "password" && (
                <FormField label="New master password">
                  <Input type="password" value={newPassword} onChange={({ detail }) => setNewPassword(detail.value)} />
                </FormField>
              )}
              <FormField label="VPC security groups">
                <Multiselect
                  selectedOptions={sgOptions.filter((o) => sgIds.includes(o.value))}
                  options={sgOptions}
                  onChange={({ detail }) => setSgIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
                />
              </FormField>
            </SpaceBetween>
          </Container>
        )}

        <Container header={<Header variant="h2">Additional configuration</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="DB parameter group">
                <Select
                  selectedOption={pgOptions.find((o) => o.value === paramGroup) ?? null}
                  options={pgOptions}
                  placeholder={inst.parameterGroups[0]?.name || "Choose parameter group"}
                  onChange={({ detail }) => setParamGroup(detail.selectedOption.value ?? "")}
                />
              </FormField>
              {!isClusterMember && (
                <FormField label="Backup retention period (days)">
                  <Input type="number" value={String(backupRetention)} onChange={({ detail }) => setBackupRetention(Number(detail.value))} />
                </FormField>
              )}
            </ColumnLayout>
            {!isClusterMember && logTypes.length > 0 && (
              <FormField label="CloudWatch log exports">
                <SpaceBetween direction="horizontal" size="m">
                  {logTypes.map((lt) => (
                    <Checkbox
                      key={lt}
                      checked={logExports.includes(lt)}
                      onChange={({ detail }) =>
                        setLogExports(detail.checked ? [...logExports, lt] : logExports.filter((x) => x !== lt))
                      }
                    >
                      {lt}
                    </Checkbox>
                  ))}
                </SpaceBetween>
              </FormField>
            )}
            <Checkbox checked={deletionProtection} onChange={({ detail }) => setDeletionProtection(detail.checked)}>
              Enable deletion protection
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Schedule of modifications</Header>}>
          <RadioGroup
            value={applyImmediately ? "now" : "window"}
            onChange={({ detail }) => setApplyImmediately(detail.value === "now")}
            items={[
              { value: "now", label: "Apply immediately" },
              { value: "window", label: "Apply during the next scheduled maintenance window" },
            ]}
          />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
