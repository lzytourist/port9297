"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { clusterHref, instanceHref, rdsCrumbs, refreshRds } from "@/components/rds";
import { ConnectivitySection, CredentialsSection, EngineOptionsSection, InstanceAndStorageSection } from "@/components/rds-forms";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  createDatabaseError,
  defaultCreateDatabaseForm,
  ENGINES,
  type CreateDatabaseForm,
  type DbTemplate,
  type RdsCreateOptions,
  type RdsEngine,
} from "@/lib/rds";

export default function CreateDatabasePage() {
  useBreadcrumbs(rdsCrumbs("databases", { text: "Create database", href: "/rds/databases/create" }));
  const router = useRouter();
  const run = useAction();
  const { data: options } = useApi<RdsCreateOptions>("/api/rds/options");

  const [form, setForm] = useState<CreateDatabaseForm>(() => defaultCreateDatabaseForm("aurora-postgresql"));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const meta = ENGINES[form.engine];
  const defaultVpc = options?.vpcs.find((v) => v.isDefault) ?? options?.vpcs[0];
  const effectiveVpcId = form.vpcId || defaultVpc?.id || "";
  const effectiveForm: CreateDatabaseForm = { ...form, vpcId: effectiveVpcId };

  const patch = (p: Partial<CreateDatabaseForm>) => setForm((prev) => ({ ...prev, ...p }));

  function changeEngine(engine: RdsEngine) {
    const next = ENGINES[engine];
    const defaultVer = options?.engines[engine]?.find((v) => v.isDefault)?.version ?? options?.engines[engine]?.[0]?.version ?? next.defaultVersion;
    setForm((prev) => ({
      ...prev,
      engine,
      engineVersion: defaultVer,
      masterUsername: next.defaultUsername,
      credentialsMode: next.isAurora ? "secrets-manager" : prev.credentialsMode,
      port: next.defaultPort,
      enableDataApi: next.supportsDataApi,
      instanceClass: next.isAurora ? (prev.capacityMode === "serverless" ? "db.serverless" : "db.r6g.large") : "db.t3.micro",
      template: next.isAurora && prev.template === "freetier" ? "devtest" : prev.template,
      clusterParameterGroup: "",
      instanceParameterGroup: "",
      logExports: [],
    }));
  }

  function applyTemplate(template: DbTemplate) {
    if (template === "production") {
      patch({
        template,
        multiAz: !meta.isAurora,
        createReader: meta.isAurora,
        backupRetentionPeriod: 7,
        deletionProtection: true,
        instanceClass: meta.isAurora ? (form.capacityMode === "serverless" ? "db.serverless" : "db.r6g.large") : "db.m6g.large",
      });
    } else if (template === "freetier") {
      patch({
        template,
        multiAz: false,
        backupRetentionPeriod: 1,
        deletionProtection: false,
        instanceClass: "db.t3.micro",
        allocatedStorage: 20,
      });
    } else {
      patch({
        template,
        multiAz: false,
        createReader: false,
        backupRetentionPeriod: 1,
        deletionProtection: false,
        instanceClass: meta.isAurora ? (form.capacityMode === "serverless" ? "db.serverless" : "db.t4g.medium") : "db.t3.micro",
      });
    }
  }

  const versionMeta = options?.engines[form.engine]?.find((v) => v.version === form.engineVersion);
  const family = versionMeta?.family ?? meta.defaultFamily;
  const clusterPgOptions = [
    { value: "", label: `default.${family} (Default)` },
    ...(options?.parameterGroups ?? [])
      .filter((g) => g.kind === "cluster" && (!family || g.family === family))
      .map((g) => ({ value: g.name, label: g.name, description: g.description })),
  ];
  const instancePgOptions = [
    { value: "", label: `default.${family} (Default)` },
    ...(options?.parameterGroups ?? [])
      .filter((g) => g.kind === "instance" && (!family || g.family === family))
      .map((g) => ({ value: g.name, label: g.name, description: g.description })),
  ];
  const kmsOptions = [
    { value: "", label: "aws/rds (default)", description: "Default AWS managed key for RDS" },
    ...(options?.kmsKeys ?? []).map((k) => ({ value: k.id, label: k.alias || k.id, description: k.description || k.arn })),
  ];

  const problem = createDatabaseError(effectiveForm, true);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const dest = meta.isAurora ? clusterHref(effectiveForm.identifier) : instanceHref(effectiveForm.identifier);
    const res = await run(
      () => api<{ kind: "cluster" | "instance"; id: string }>("/api/rds/databases", { method: "POST", body: JSON.stringify(effectiveForm) }),
      (r) => `Creating ${r.kind === "cluster" ? "DB cluster" : "DB instance"} ${r.id}.`,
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
      header={
        <Header
          variant="h1"
          description="Create an Aurora DB cluster or a standalone RDS DB instance in AWS Emulator."
        >
          Create database
        </Header>
      }
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/rds/databases")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Create database
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Choose a database creation method</Header>}>
          <RadioGroup
            value={form.creationMethod}
            onChange={({ detail }) => patch({ creationMethod: detail.value as CreateDatabaseForm["creationMethod"] })}
            items={[
              { value: "standard", label: "Standard create", description: "Configure all database options including networking, backups, encryption, and Data API." },
              { value: "easy", label: "Easy create", description: "Use recommended best-practice configurations. You can modify settings after creation." },
            ]}
          />
        </Container>

        <EngineOptionsSection form={effectiveForm} options={options} onChangeEngine={changeEngine} onPatch={patch} />

        {form.creationMethod === "standard" && (
          <Container header={<Header variant="h2">Templates</Header>}>
            <Tiles
              columns={meta.isAurora ? 2 : 3}
              value={form.template}
              onChange={({ detail }) => applyTemplate(detail.value as DbTemplate)}
              items={[
                { value: "production", label: "Production", description: "Multi-AZ / replica enabled, 7-day backup retention, deletion protection on." },
                { value: "devtest", label: "Dev/Test", description: "Single writer, 1-day backup retention, deletion protection off." },
                ...(!meta.isAurora ? [{ value: "freetier", label: "Free tier", description: "Single-AZ db.t3.micro with 20 GiB gp3 storage." }] : []),
              ]}
            />
          </Container>
        )}

        <CredentialsSection form={effectiveForm} options={options} onPatch={patch} />

        <InstanceAndStorageSection form={effectiveForm} onPatch={patch} />

        {form.creationMethod === "standard" && (
          <Container header={<Header variant="h2">Availability & durability</Header>}>
            {meta.isAurora ? (
              <RadioGroup
                value={form.createReader ? "reader" : "single"}
                onChange={({ detail }) => patch({ createReader: detail.value === "reader" })}
                items={[
                  { value: "reader", label: "Create an Aurora Replica or Reader node in a different AZ", description: "Adds a second DB instance to the cluster for read scaling and failover." },
                  { value: "single", label: "Don't create an Aurora Replica", description: "Creates a single writer instance in the cluster." },
                ]}
              />
            ) : (
              <RadioGroup
                value={form.multiAz ? "multi" : "single"}
                onChange={({ detail }) => patch({ multiAz: detail.value === "multi" })}
                items={[
                  { value: "multi", label: "Multi-AZ DB instance", description: "Creates a primary DB instance and a synchronous standby replica in another AZ." },
                  { value: "single", label: "Single-AZ DB instance deployment", description: "Creates a single DB instance with no standby." },
                ]}
              />
            )}
          </Container>
        )}

        {form.creationMethod === "standard" && <ConnectivitySection form={effectiveForm} options={options} onPatch={patch} />}

        {form.creationMethod === "standard" && (
          <ExpandableSection variant="container" headerText="Additional configuration" defaultExpanded={false}>
            <SpaceBetween size="m">
              <ColumnLayout columns={2}>
                <FormField label="Initial database name" description="Optional. Leave empty to use the engine default (e.g. postgres).">
                  <Input value={form.initialDbName} placeholder="mydb" onChange={({ detail }) => patch({ initialDbName: detail.value })} />
                </FormField>
                <FormField label="Backup retention period (days)" description="0 disables automated backups; 1 to 35 days.">
                  <Input
                    type="number"
                    value={String(form.backupRetentionPeriod)}
                    onChange={({ detail }) => patch({ backupRetentionPeriod: Number(detail.value) })}
                  />
                </FormField>
              </ColumnLayout>

              <ColumnLayout columns={2}>
                {meta.isAurora && (
                  <FormField label="DB cluster parameter group">
                    <Select
                      selectedOption={clusterPgOptions.find((o) => o.value === form.clusterParameterGroup) ?? clusterPgOptions[0]}
                      options={clusterPgOptions}
                      onChange={({ detail }) => patch({ clusterParameterGroup: detail.selectedOption.value ?? "" })}
                    />
                  </FormField>
                )}
                <FormField label="DB parameter group">
                  <Select
                    selectedOption={instancePgOptions.find((o) => o.value === form.instanceParameterGroup) ?? instancePgOptions[0]}
                    options={instancePgOptions}
                    onChange={({ detail }) => patch({ instanceParameterGroup: detail.selectedOption.value ?? "" })}
                  />
                </FormField>
              </ColumnLayout>

              <Checkbox checked={form.storageEncrypted} onChange={({ detail }) => patch({ storageEncrypted: detail.checked })}>
                Enable encryption
              </Checkbox>
              {form.storageEncrypted && (
                <FormField label="AWS KMS key">
                  <Select
                    selectedOption={kmsOptions.find((o) => o.value === form.kmsKeyId) ?? kmsOptions[0]}
                    options={kmsOptions}
                    onChange={({ detail }) => patch({ kmsKeyId: detail.selectedOption.value ?? "" })}
                  />
                </FormField>
              )}

              <FormField label="Log exports to CloudWatch Logs">
                <SpaceBetween direction="horizontal" size="m">
                  {meta.logTypes.map((lt) => (
                    <Checkbox
                      key={lt}
                      checked={form.logExports.includes(lt)}
                      onChange={({ detail }) =>
                        patch({ logExports: detail.checked ? [...form.logExports, lt] : form.logExports.filter((x) => x !== lt) })
                      }
                    >
                      {lt}
                    </Checkbox>
                  ))}
                </SpaceBetween>
              </FormField>

              <Checkbox checked={form.autoMinorVersionUpgrade} onChange={({ detail }) => patch({ autoMinorVersionUpgrade: detail.checked })}>
                Enable auto minor version upgrade
              </Checkbox>

              <Checkbox checked={form.deletionProtection} onChange={({ detail }) => patch({ deletionProtection: detail.checked })}>
                Enable deletion protection
              </Checkbox>

              <FormField label="Tags">
                <S3TagsEditor tags={form.tags} onChange={(tags) => patch({ tags })} max={50} />
              </FormField>
            </SpaceBetween>
          </ExpandableSection>
        )}

        {form.creationMethod === "easy" && (
          <Alert type="info">
            Easy create uses default VPC networking, {meta.isAurora ? "Serverless v2 (0.5 - 16 ACUs) with RDS Data API enabled" : "db.t3.micro with 20 GiB gp3 storage"}, and encryption enabled.
          </Alert>
        )}
      </SpaceBetween>
    </Form>
  );
}
