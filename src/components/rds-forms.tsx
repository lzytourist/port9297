"use client";

import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import {
  AURORA_PROVISIONED_CLASSES,
  ENGINE_ORDER,
  ENGINES,
  RDS_INSTANCE_CLASSES,
  STORAGE_TYPES,
  type CreateDatabaseForm,
  type RdsCreateOptions,
  type RdsEngine,
  type StorageType,
} from "@/lib/rds";

export function EngineOptionsSection(props: {
  form: CreateDatabaseForm;
  options?: RdsCreateOptions;
  onChangeEngine: (engine: RdsEngine) => void;
  onPatch: (patch: Partial<CreateDatabaseForm>) => void;
}) {
  const { form, options } = props;
  const versions = options?.engines[form.engine] ?? [
    { engine: form.engine, version: ENGINES[form.engine].defaultVersion, family: ENGINES[form.engine].defaultFamily, isDefault: true },
  ];
  const versionOptions = versions.map((v) => ({
    value: v.version,
    label: v.isDefault ? `${v.version} (Default)` : v.version,
    description: v.description || `Parameter group family: ${v.family}`,
  }));

  return (
    <Container header={<Header variant="h2">Engine options</Header>}>
      <SpaceBetween size="m">
        <FormField label="Engine type">
          <Tiles
            columns={3}
            value={form.engine}
            onChange={({ detail }) => props.onChangeEngine(detail.value as RdsEngine)}
            items={ENGINE_ORDER.map((id) => ({
              value: id,
              label: ENGINES[id].label,
              description: ENGINES[id].description,
            }))}
          />
        </FormField>
        {form.creationMethod === "standard" && (
          <FormField label="Engine version">
            <Select
              selectedOption={versionOptions.find((o) => o.value === form.engineVersion) ?? versionOptions[0]}
              options={versionOptions}
              filteringType="auto"
              onChange={({ detail }) => props.onPatch({ engineVersion: detail.selectedOption.value ?? form.engineVersion })}
            />
          </FormField>
        )}
      </SpaceBetween>
    </Container>
  );
}

export function CredentialsSection(props: {
  form: CreateDatabaseForm;
  options?: RdsCreateOptions;
  onPatch: (patch: Partial<CreateDatabaseForm>) => void;
}) {
  const { form, options, onPatch } = props;
  const meta = ENGINES[form.engine];
  const kmsOptions = [
    { value: "", label: "aws/secretsmanager (default)", description: "Default AWS managed encryption key" },
    ...(options?.kmsKeys ?? []).map((k) => ({ value: k.id, label: k.alias || k.id, description: k.description || k.arn })),
  ];

  return (
    <Container header={<Header variant="h2">Settings</Header>}>
      <SpaceBetween size="m">
        <FormField
          label={meta.isAurora ? "DB cluster identifier" : "DB instance identifier"}
          description="Must be unique within your account and Region."
        >
          <Input
            value={form.identifier}
            onChange={({ detail }) => {
              const prevAuto = `${form.identifier}-instance-1`;
              const patch: Partial<CreateDatabaseForm> = { identifier: detail.value };
              if (meta.isAurora && (form.writerIdentifier === prevAuto || !form.writerIdentifier)) {
                patch.writerIdentifier = detail.value ? `${detail.value}-instance-1` : "";
              }
              onPatch(patch);
            }}
          />
        </FormField>
        {meta.isAurora && form.creationMethod === "standard" && (
          <FormField label="Writer DB instance identifier" description="Created automatically as the cluster's primary writer.">
            <Input value={form.writerIdentifier} onChange={({ detail }) => onPatch({ writerIdentifier: detail.value })} />
          </FormField>
        )}
        <FormField label="Master username">
          <Input value={form.masterUsername} onChange={({ detail }) => onPatch({ masterUsername: detail.value })} />
        </FormField>
        <FormField label="Credentials management">
          <RadioGroup
            value={form.credentialsMode}
            onChange={({ detail }) => onPatch({ credentialsMode: detail.value as CreateDatabaseForm["credentialsMode"] })}
            items={[
              {
                value: "secrets-manager",
                label: "Managed in AWS Secrets Manager - most secure",
                description: "RDS automatically creates and manages the master user password secret in Secrets Manager (works with Query Editor in one click).",
              },
              {
                value: "self-managed",
                label: "Self managed",
                description: "Specify and manage the master password yourself.",
              },
            ]}
          />
        </FormField>
        {form.credentialsMode === "secrets-manager" ? (
          form.creationMethod === "standard" && (
            <FormField label="Encryption key for secret">
              <Select
                selectedOption={kmsOptions.find((o) => o.value === form.masterUserKmsKeyId) ?? kmsOptions[0]}
                options={kmsOptions}
                onChange={({ detail }) => onPatch({ masterUserKmsKeyId: detail.selectedOption.value ?? "" })}
              />
            </FormField>
          )
        ) : (
          <ColumnLayout columns={2}>
            <FormField label="Master password" constraintText={`8 to 128 printable ASCII characters. Cannot contain '/', '"', or '@'.`}>
              <Input type="password" value={form.masterPassword} onChange={({ detail }) => onPatch({ masterPassword: detail.value })} />
            </FormField>
            <FormField label="Confirm master password">
              <Input type="password" value={form.confirmPassword} onChange={({ detail }) => onPatch({ confirmPassword: detail.value })} />
            </FormField>
          </ColumnLayout>
        )}
      </SpaceBetween>
    </Container>
  );
}

export function InstanceAndStorageSection(props: {
  form: CreateDatabaseForm;
  onPatch: (patch: Partial<CreateDatabaseForm>) => void;
}) {
  const { form, onPatch } = props;
  const meta = ENGINES[form.engine];
  const provisionedOptions = (meta.isAurora ? AURORA_PROVISIONED_CLASSES : RDS_INSTANCE_CLASSES).map((c) => ({
    value: c.value,
    label: c.label,
    labelTag: c.freeTier ? "Free tier eligible" : undefined,
    description: c.description,
  }));
  const storageOptions = STORAGE_TYPES.map((s) => ({ value: s.value, label: s.label, description: s.description }));

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Instance configuration</Header>}>
        <SpaceBetween size="m">
          {meta.isAurora ? (
            <>
              <FormField label="DB instance class">
                <RadioGroup
                  value={form.capacityMode}
                  onChange={({ detail }) => {
                    const mode = detail.value as CreateDatabaseForm["capacityMode"];
                    onPatch({ capacityMode: mode, instanceClass: mode === "serverless" ? "db.serverless" : "db.r6g.large" });
                  }}
                  items={[
                    { value: "serverless", label: "Serverless v2", description: "Automatically scales compute capacity in Aurora Capacity Units (ACUs)." },
                    { value: "provisioned", label: "Provisioned", description: "Choose a fixed DB instance class." },
                  ]}
                />
              </FormField>
              {form.capacityMode === "serverless" ? (
                <ColumnLayout columns={2}>
                  <FormField label="Minimum capacity (ACUs)" description="0.5 to 128 ACUs (in 0.5 increments).">
                    <Input
                      type="number"
                      step={0.5}
                      value={String(form.minAcu)}
                      onChange={({ detail }) => onPatch({ minAcu: Number(detail.value) })}
                    />
                  </FormField>
                  <FormField label="Maximum capacity (ACUs)" description="0.5 to 128 ACUs (in 0.5 increments).">
                    <Input
                      type="number"
                      step={0.5}
                      value={String(form.maxAcu)}
                      onChange={({ detail }) => onPatch({ maxAcu: Number(detail.value) })}
                    />
                  </FormField>
                </ColumnLayout>
              ) : (
                <FormField label="Instance class">
                  <Select
                    selectedOption={provisionedOptions.find((o) => o.value === form.instanceClass) ?? provisionedOptions[0]}
                    options={provisionedOptions}
                    onChange={({ detail }) => onPatch({ instanceClass: detail.selectedOption.value ?? "db.r6g.large" })}
                  />
                </FormField>
              )}
            </>
          ) : (
            <FormField label="DB instance class">
              <Select
                selectedOption={provisionedOptions.find((o) => o.value === form.instanceClass) ?? provisionedOptions[0]}
                options={provisionedOptions}
                onChange={({ detail }) => onPatch({ instanceClass: detail.selectedOption.value ?? "db.t3.micro" })}
              />
            </FormField>
          )}
        </SpaceBetween>
      </Container>

      {!meta.isAurora && form.creationMethod === "standard" && (
        <Container header={<Header variant="h2">Storage</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Storage type">
                <Select
                  selectedOption={storageOptions.find((o) => o.value === form.storageType) ?? storageOptions[0]}
                  options={storageOptions}
                  onChange={({ detail }) => onPatch({ storageType: (detail.selectedOption.value as StorageType) ?? "gp3" })}
                />
              </FormField>
              <FormField label="Allocated storage (GiB)" description={form.storageType === "io1" ? "100 to 65,536 GiB." : "20 to 65,536 GiB."}>
                <Input
                  type="number"
                  value={String(form.allocatedStorage)}
                  onChange={({ detail }) => onPatch({ allocatedStorage: Number(detail.value) })}
                />
              </FormField>
            </ColumnLayout>
            <Checkbox
              checked={form.enableStorageAutoscaling}
              onChange={({ detail }) => onPatch({ enableStorageAutoscaling: detail.checked })}
            >
              Enable storage autoscaling
            </Checkbox>
            {form.enableStorageAutoscaling && (
              <FormField label="Maximum storage threshold (GiB)">
                <Input
                  type="number"
                  value={String(form.maxAllocatedStorage)}
                  onChange={({ detail }) => onPatch({ maxAllocatedStorage: Number(detail.value) })}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
      )}
    </SpaceBetween>
  );
}

export function ConnectivitySection(props: {
  form: CreateDatabaseForm;
  options?: RdsCreateOptions;
  onPatch: (patch: Partial<CreateDatabaseForm>) => void;
}) {
  const { form, options, onPatch } = props;
  const meta = ENGINES[form.engine];
  const vpcs = options?.vpcs ?? [];
  const selectedVpc = vpcs.find((v) => v.id === form.vpcId) ?? vpcs.find((v) => v.isDefault) ?? vpcs[0];
  const activeVpcId = selectedVpc?.id ?? "";

  const vpcOptions = vpcs.map((v) => ({
    value: v.id,
    label: v.isDefault ? `Default VPC (${v.id})` : v.name ? `${v.name} (${v.id})` : v.id,
    description: v.cidr,
  }));

  const matchingSubGroups = (options?.subnetGroups ?? []).filter(
    (g) => g.vpcId === activeVpcId || (selectedVpc?.isDefault && g.name === "default"),
  );
  const subGroupOptions = [
    { value: "automatic", label: "Automatic setup", description: "Uses the default DB subnet group or creates one from the VPC's subnets." },
    ...matchingSubGroups.map((g) => ({
      value: g.name,
      label: g.name,
      description: `${g.description || g.vpcId}${g.subnets.length ? ` (${g.subnets.length} subnets)` : ""}`,
    })),
  ];

  const matchingSgs = (options?.securityGroups ?? []).filter((g) => !activeVpcId || g.vpcId === activeVpcId);
  const sgOptions = matchingSgs.map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.description }));

  return (
    <Container header={<Header variant="h2">Connectivity</Header>}>
      <SpaceBetween size="m">
        <ColumnLayout columns={2}>
          <FormField label="Virtual private cloud (VPC)">
            <Select
              selectedOption={vpcOptions.find((o) => o.value === activeVpcId) ?? null}
              options={vpcOptions}
              placeholder="Choose a VPC"
              onChange={({ detail }) => {
                const nextVpc = detail.selectedOption.value ?? "";
                const defaultSg = (options?.securityGroups ?? []).find((g) => g.vpcId === nextVpc && g.name === "default");
                onPatch({
                  vpcId: nextVpc,
                  subnetGroupName: "automatic",
                  securityGroupIds: defaultSg ? [defaultSg.id] : [],
                });
              }}
            />
          </FormField>
          <FormField label="DB subnet group">
            <Select
              selectedOption={subGroupOptions.find((o) => o.value === form.subnetGroupName) ?? subGroupOptions[0]}
              options={subGroupOptions}
              onChange={({ detail }) => onPatch({ subnetGroupName: detail.selectedOption.value ?? "automatic" })}
            />
          </FormField>
        </ColumnLayout>

        <FormField label="Public access">
          <RadioGroup
            value={form.publiclyAccessible ? "yes" : "no"}
            onChange={({ detail }) => onPatch({ publiclyAccessible: detail.value === "yes" })}
            items={[
              { value: "no", label: "No", description: "Only resources inside the VPC can connect." },
              { value: "yes", label: "Yes", description: "Assigns a public endpoint address in addition to VPC access." },
            ]}
          />
        </FormField>

        <FormField label="VPC security group (firewall)">
          <RadioGroup
            value={form.securityGroupMode}
            onChange={({ detail }) => onPatch({ securityGroupMode: detail.value as "existing" | "create" })}
            items={[
              { value: "existing", label: "Choose existing" },
              { value: "create", label: "Create new", description: `Creates a new EC2 security group allowing TCP port ${form.port}.` },
            ]}
          />
        </FormField>

        {form.securityGroupMode === "existing" ? (
          <FormField label="Existing VPC security groups">
            <Multiselect
              selectedOptions={sgOptions.filter((o) => form.securityGroupIds.includes(o.value))}
              options={sgOptions}
              placeholder="Choose security groups (default SG used if empty)"
              onChange={({ detail }) => onPatch({ securityGroupIds: detail.selectedOptions.map((o) => o.value!).filter(Boolean) })}
            />
          </FormField>
        ) : (
          <FormField label="New VPC security group name">
            <Input value={form.newSecurityGroupName} onChange={({ detail }) => onPatch({ newSecurityGroupName: detail.value })} />
          </FormField>
        )}

        <ColumnLayout columns={2}>
          <FormField label="Database port" description={`Default for ${meta.shortLabel} is ${meta.defaultPort}.`}>
            <Input type="number" value={String(form.port)} onChange={({ detail }) => onPatch({ port: Number(detail.value) })} />
          </FormField>
          <div />
        </ColumnLayout>

        {meta.supportsDataApi && (
          <Checkbox
            checked={form.enableDataApi}
            description="Allows running SQL queries directly from the Query Editor and via the RDS Data API (HTTP endpoint)."
            onChange={({ detail }) => onPatch({ enableDataApi: detail.checked })}
          >
            Enable RDS Data API
          </Checkbox>
        )}
      </SpaceBetween>
    </Container>
  );
}
