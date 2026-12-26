"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select, { type SelectProps } from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import { CreateKeyPairModal, ec2Crumbs, refreshGroups, refreshInstances, typeOption, useInstanceTypes } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  archLabel,
  defaultImage,
  defaultLaunchForm,
  imageTitle,
  launchError,
  MAX_TAGS,
  MY_IP,
  VOLUME_TYPES,
  type Image,
  type KeyPair,
  type LaunchForm,
  type SecurityGroup,
  type SshSource,
  type Subnet,
  type Vpc,
} from "@/lib/ec2";

const NO_KEY = "__proceed-without__";

export default function LaunchPage() {
  return (
    <Suspense>
      <Launch />
    </Suspense>
  );
}

/** The images the Quick Start offers: EBS-backed HVM images (instance-store and paravirtual images can't launch here). */
const launchable = (i: Image) => i.rootDeviceType === "ebs" && i.virtualization === "hvm" && i.state === "available";

function Launch() {
  useBreadcrumbs(ec2Crumbs("instances", { text: "Launch an instance", href: "/ec2/instances/launch" }));
  const router = useRouter();
  const params = useSearchParams();
  const run = useAction();
  const publicImages = useApi<{ images: Image[] }>("/api/ec2/images?owner=public");
  const myImages = useApi<{ images: Image[] }>("/api/ec2/images?owner=self");
  const types = useInstanceTypes();
  const keyPairs = useApi<{ keyPairs: KeyPair[] }>("/api/ec2/key-pairs");
  const network = useApi<{ vpcs: Vpc[]; subnets: Subnet[] }>("/api/ec2/network");
  const groups = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");
  const profiles = useApi<{ profiles: { name: string; roles: string[] }[] }>("/api/ec2/instance-profiles");

  const [f, setF] = useState<LaunchForm | null>(null);
  const [keyChosen, setKeyChosen] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [amiTab, setAmiTab] = useState("quickstart");
  const [creatingKey, setCreatingKey] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const quickStart = useMemo(() => (publicImages.data?.images ?? []).filter(launchable), [publicImages.data]);
  const mine = useMemo(() => (myImages.data?.images ?? []).filter((i) => i.state === "available"), [myImages.data]);
  const allImages = useMemo(() => [...quickStart, ...mine], [quickStart, mine]);

  // Start the form once the catalog is in: the default AMI (or ?ami=), its root volume, the default VPC.
  useEffect(() => {
    if (f || !publicImages.data || !myImages.data || !network.data || !groups.data || !types.data) return;
    const used = groups.data.groups.map((g) => /^launch-wizard-(\d+)$/.exec(g.name)?.[1]).filter(Boolean).map(Number);
    const form = defaultLaunchForm(used.length ? Math.max(...used) + 1 : 1);
    const wanted = params.get("ami");
    const image = (wanted && allImages.find((i) => i.id === wanted)) || defaultImage(quickStart);
    const vpc = network.data.vpcs.find((v) => v.isDefault) ?? network.data.vpcs[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form starts from data loaded after the first render.
    setF(withImage({ ...form, vpcId: vpc?.id ?? "" }, image));
    if (wanted && mine.some((i) => i.id === wanted)) setAmiTab("mine");
  }, [f, publicImages.data, myImages.data, network.data, groups.data, types.data, params, allImages, quickStart, mine]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Switches the AMI: its root volume, and an instance type of its architecture. */
  function withImage(form: LaunchForm, image: Image | undefined): LaunchForm {
    if (!image) return form;
    const root = image.blockDevices.find((b) => b.device === image.rootDeviceName) ?? image.blockDevices[0];
    const fits = (t: string) => types.data?.types.find((x) => x.type === t)?.architectures.includes(image.architecture);
    const candidates = (types.data?.types ?? []).filter((t) => t.architectures.includes(image.architecture));
    const instanceType = form.instanceType && fits(form.instanceType) ? form.instanceType : (candidates.find((t) => t.freeTier) ?? candidates.find((t) => t.type === "t3.micro" || t.type === "t4g.micro") ?? candidates[0])?.type ?? "";
    const size = root?.size ?? 8;
    return { ...form, imageId: image.id, instanceType, rootDevice: image.rootDeviceName ?? root?.device ?? "", snapshotSize: size, volumeSize: Math.max(size, form.imageId ? form.volumeSize : size), volumeType: root?.volumeType && root.volumeType !== "standard" ? root.volumeType : "gp3" };
  }

  if (!f) {
    const failed = publicImages.error ?? network.error ?? types.error;
    return failed ? <Alert type="error" header="Couldn't load the launch options">{failed.message}</Alert> : <StatusIndicator type="loading">Loading</StatusIndicator>;
  }

  const set = (patch: Partial<LaunchForm>) => setF({ ...f, ...patch });
  const image = allImages.find((i) => i.id === f.imageId);
  const vpc = network.data?.vpcs.find((v) => v.id === f.vpcId);
  const subnets = (network.data?.subnets ?? []).filter((s) => s.vpcId === f.vpcId);
  const vpcGroups = (groups.data?.groups ?? []).filter((g) => g.vpcId === f.vpcId);
  const problem = !keyChosen ? "Choose a key pair, or choose Proceed without a key pair." : !vpc?.isDefault && !f.subnetId ? "Choose a subnet: this VPC has no default subnet." : launchError(f);
  const typeOptions = (types.data?.types ?? []).filter((t) => !image || t.architectures.includes(image.architecture)).map(typeOption);

  // Quick Start: the Amazon Linux AMIs, newest first, for the chosen architecture.
  const arch = image?.architecture ?? "x86_64";
  const quickOptions: SelectProps.Option[] = quickStart
    .filter((i) => i.architecture === arch)
    .map((i) => ({ value: i.id, label: imageTitle(i), description: `${i.id} (${archLabel(i.architecture)})   ${i.description}`, tags: [`Root device type: ${i.rootDeviceType}`, `Virtualization: ${i.virtualization}`] }));
  const archesOf = (name?: string) => quickStart.filter((i) => name && i.name.replace(/x86_64|arm64/, "") === name.replace(/x86_64|arm64/, ""));

  const launch = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () => api<{ ids: string[] }>("/api/ec2/instances", { method: "POST", body: JSON.stringify({ form: f }) }),
      (v) => `Successfully initiated launch of instance${v.ids.length > 1 ? "s" : ""} (${v.ids.join(", ")})`,
      { successPath: "/ec2/instances" },
    );
    setBusy(false);
    if (r.ok) {
      await Promise.all([refreshInstances(), refreshGroups()]);
      router.push("/ec2/instances");
    }
  };

  const ssh = f.newGroup;
  const sshSourceOptions: SelectProps.Option[] = [
    { value: "anywhere", label: "Anywhere", description: "0.0.0.0/0" },
    { value: "custom", label: "Custom" },
    { value: "myip", label: "My IP", description: MY_IP },
  ];

  const summary = (
    <Container header={<Header variant="h2">Summary</Header>}>
      <SpaceBetween size="m">
        <FormField label="Number of instances">
          <Input type="number" value={String(f.count)} onChange={({ detail }) => set({ count: Math.floor(Number(detail.value)) })} ariaLabel="Number of instances" />
        </FormField>
        <div>
          <Box variant="awsui-key-label">Software Image (AMI)</Box>
          <Box>{image ? imageTitle(image) : "-"}</Box>
          <Box fontSize="body-s" color="text-body-secondary">{f.imageId}</Box>
        </div>
        <div>
          <Box variant="awsui-key-label">Virtual server type (instance type)</Box>
          <Box>{f.instanceType || "-"}</Box>
        </div>
        <div>
          <Box variant="awsui-key-label">Firewall (security group)</Box>
          <Box>{f.firewall === "create" ? "New security group" : vpcGroups.filter((g) => f.securityGroupIds.includes(g.id)).map((g) => g.name).join(", ") || "-"}</Box>
        </div>
        <div>
          <Box variant="awsui-key-label">Storage (volumes)</Box>
          <Box>1 volume(s) - {f.volumeSize} GiB</Box>
        </div>
        {touched && problem && <Alert type="error">{problem}</Alert>}
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/instances")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={launch}>
            Launch instance
          </Button>
        </SpaceBetween>
      </SpaceBetween>
    </Container>
  );

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Create virtual machines in the emulator by following the steps below.">
        Launch an instance
      </Header>
      <Grid gridDefinition={[{ colspan: { default: 12, m: 8 } }, { colspan: { default: 12, m: 4 } }]}>
        <SpaceBetween size="l">
          {/* Name and tags */}
          <Container header={<Header variant="h2">Name and tags</Header>}>
            <SpaceBetween size="m">
              <FormField label="Name" stretch>
                <Grid gridDefinition={[{ colspan: 9 }, { colspan: 3 }]}>
                  <Input value={f.name} placeholder="e.g. My Web Server" onChange={({ detail }) => set({ name: detail.value })} ariaLabel="Name" />
                  <Link onFollow={() => setShowTags(!showTags)}>{showTags ? "Hide additional tags" : "Add additional tags"}</Link>
                </Grid>
              </FormField>
              {showTags && <S3TagsEditor tags={f.tags} onChange={(tags) => set({ tags })} max={MAX_TAGS - (f.name ? 1 : 0)} />}
            </SpaceBetween>
          </Container>

          {/* AMI */}
          <Container header={<Header variant="h2" description="An AMI contains the software configuration (operating system, application server and applications) required to launch your instance.">Application and OS Images (Amazon Machine Image)</Header>}>
            <Tabs
              activeTabId={amiTab}
              onChange={({ detail }) => setAmiTab(detail.activeTabId)}
              tabs={[
                {
                  id: "quickstart",
                  label: "Quick Start",
                  content: (
                    <SpaceBetween size="m">
                      <Tiles value="amazon-linux" onChange={() => undefined} items={[{ value: "amazon-linux", label: "Amazon Linux" }]} ariaLabel="Operating system" />
                      <FormField label="Amazon Machine Image (AMI)">
                        <Select
                          selectedOption={quickOptions.find((o) => o.value === f.imageId) ?? null}
                          options={quickOptions}
                          filteringType="auto"
                          placeholder="Choose an AMI"
                          onChange={({ detail }) => setF(withImage(f, quickStart.find((i) => i.id === detail.selectedOption.value)))}
                          ariaLabel="Amazon Machine Image (AMI)"
                        />
                      </FormField>
                      {image && quickStart.some((i) => i.id === image.id) && (
                        <ColumnLayout columns={3} variant="text-grid">
                          <div>
                            <Box variant="awsui-key-label">Description</Box>
                            <Box>{image.description || image.name}</Box>
                          </div>
                          <FormField label="Architecture">
                            <Select
                              selectedOption={{ value: image.architecture, label: archLabel(image.architecture) }}
                              options={archesOf(image.name).map((i) => ({ value: i.architecture, label: archLabel(i.architecture) }))}
                              onChange={({ detail }) => setF(withImage(f, archesOf(image.name).find((i) => i.architecture === detail.selectedOption.value)))}
                              ariaLabel="Architecture"
                            />
                          </FormField>
                          <div>
                            <Box variant="awsui-key-label">AMI ID</Box>
                            <Box>{image.id}</Box>
                          </div>
                        </ColumnLayout>
                      )}
                    </SpaceBetween>
                  ),
                },
                {
                  id: "mine",
                  label: "My AMIs",
                  content: mine.length ? (
                    <FormField label="Amazon Machine Image (AMI)" description="AMIs owned by me">
                      <Select
                        selectedOption={mine.some((i) => i.id === f.imageId) ? { value: f.imageId, label: image?.name } : null}
                        options={mine.map((i) => ({ value: i.id, label: i.name, description: `${i.id} (${archLabel(i.architecture)})${i.description ? `   ${i.description}` : ""}` }))}
                        placeholder="Choose an AMI"
                        onChange={({ detail }) => setF(withImage(f, mine.find((i) => i.id === detail.selectedOption.value)))}
                        ariaLabel="My AMI"
                      />
                    </FormField>
                  ) : (
                    <Box color="text-status-inactive">You don&apos;t own any AMIs. Create one from an instance with Actions, Image and templates, Create image.</Box>
                  ),
                },
              ]}
            />
          </Container>

          {/* Instance type */}
          <Container header={<Header variant="h2">Instance type</Header>}>
            <FormField label="Instance type" description={image ? `Types for the AMI's architecture: ${archLabel(image.architecture)}.` : undefined}>
              <Select
                selectedOption={typeOptions.find((o) => o.value === f.instanceType) ?? null}
                options={typeOptions}
                filteringType="auto"
                virtualScroll
                placeholder="Select an instance type"
                statusType={types.isLoading ? "loading" : "finished"}
                onChange={({ detail }) => set({ instanceType: detail.selectedOption.value! })}
                ariaLabel="Instance type"
              />
            </FormField>
          </Container>

          {/* Key pair */}
          <Container header={<Header variant="h2" description="You can use a key pair to securely connect to your instance. Ensure that you have access to the selected key pair before you launch the instance.">Key pair (login)</Header>}>
            <FormField label="Key pair name - required" errorText={touched && !keyChosen ? "Choose a key pair, or choose Proceed without a key pair." : null} stretch>
              <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
                <Select
                  selectedOption={keyChosen ? (f.keyName ? { value: f.keyName, label: f.keyName } : { value: NO_KEY, label: "Proceed without a key pair (Not recommended)" }) : null}
                  options={[
                    { value: NO_KEY, label: "Proceed without a key pair (Not recommended)", description: "Default value" },
                    ...(keyPairs.data?.keyPairs ?? []).map((k) => ({ value: k.name, label: k.name, description: `Type: ${k.type}` })),
                  ]}
                  placeholder="Select"
                  statusType={keyPairs.isLoading ? "loading" : "finished"}
                  onChange={({ detail }) => {
                    setKeyChosen(true);
                    set({ keyName: detail.selectedOption.value === NO_KEY ? "" : detail.selectedOption.value! });
                  }}
                  ariaLabel="Key pair name"
                />
                <Link onFollow={() => setCreatingKey(true)}>Create new key pair</Link>
              </Grid>
            </FormField>
          </Container>

          {/* Network settings */}
          <Container header={<Header variant="h2">Network settings</Header>}>
            <SpaceBetween size="m">
              <FormField label="VPC - required">
                <Select
                  selectedOption={vpc ? { value: vpc.id, label: `${vpc.id}${vpc.name ? ` (${vpc.name})` : ""}`, description: `${vpc.cidr}${vpc.isDefault ? "   (default)" : ""}` } : null}
                  options={(network.data?.vpcs ?? []).map((v) => ({ value: v.id, label: `${v.id}${v.name ? ` (${v.name})` : ""}`, description: `${v.cidr}${v.isDefault ? "   (default)" : ""}` }))}
                  onChange={({ detail }) => set({ vpcId: detail.selectedOption.value!, subnetId: "", securityGroupIds: [] })}
                  ariaLabel="VPC"
                />
              </FormField>
              <FormField label="Subnet">
                <Select
                  selectedOption={
                    f.subnetId
                      ? { value: f.subnetId, label: f.subnetId }
                      : vpc?.isDefault
                        ? { value: "", label: "No preference", description: "Default subnet in any Availability Zone" }
                        : null
                  }
                  options={[
                    ...(vpc?.isDefault ? [{ value: "", label: "No preference", description: "Default subnet in any Availability Zone" }] : []),
                    ...subnets.map((s) => ({ value: s.id, label: s.id + (s.name ? ` (${s.name})` : ""), description: `VPC: ${s.vpcId}   Availability Zone: ${s.az}   IP addresses: ${s.cidr}` })),
                  ]}
                  placeholder="Select a subnet"
                  onChange={({ detail }) => {
                    const s = subnets.find((x) => x.id === detail.selectedOption.value);
                    set({ subnetId: detail.selectedOption.value!, autoAssignPublicIp: s ? s.mapPublicIp : true });
                  }}
                  ariaLabel="Subnet"
                />
              </FormField>
              <FormField label="Auto-assign public IP">
                <Select
                  selectedOption={{ value: f.autoAssignPublicIp ? "enable" : "disable", label: f.autoAssignPublicIp ? "Enable" : "Disable" }}
                  options={[
                    { value: "enable", label: "Enable" },
                    { value: "disable", label: "Disable" },
                  ]}
                  onChange={({ detail }) => set({ autoAssignPublicIp: detail.selectedOption.value === "enable" })}
                  ariaLabel="Auto-assign public IP"
                />
              </FormField>
              <FormField label="Firewall (security groups)" description="A security group is a set of firewall rules that control the traffic for your instance. Add rules to allow specific traffic to reach your instance.">
                <Tiles
                  value={f.firewall}
                  onChange={({ detail }) => set({ firewall: detail.value as LaunchForm["firewall"] })}
                  columns={2}
                  items={[
                    { value: "create", label: "Create security group" },
                    { value: "existing", label: "Select existing security group" },
                  ]}
                />
              </FormField>
              {f.firewall === "create" ? (
                <SpaceBetween size="m">
                  <ColumnLayout columns={2}>
                    <FormField label="Security group name - required">
                      <Input value={ssh.name} onChange={({ detail }) => set({ newGroup: { ...ssh, name: detail.value } })} ariaLabel="Security group name" />
                    </FormField>
                    <FormField label="Description - required">
                      <Input value={ssh.description} onChange={({ detail }) => set({ newGroup: { ...ssh, description: detail.value } })} ariaLabel="Security group description" />
                    </FormField>
                  </ColumnLayout>
                  <Box>We&apos;ll create a new security group called &apos;{ssh.name}&apos; with the following rules:</Box>
                  <Grid gridDefinition={[{ colspan: 6 }, { colspan: 6 }]}>
                    <Checkbox checked={ssh.allowSsh} onChange={({ detail }) => set({ newGroup: { ...ssh, allowSsh: detail.checked } })} description="Helps you connect to your instance">
                      Allow SSH traffic from
                    </Checkbox>
                    <SpaceBetween size="xs">
                      <Select
                        disabled={!ssh.allowSsh}
                        selectedOption={sshSourceOptions.find((o) => o.value === ssh.sshSource)!}
                        options={sshSourceOptions}
                        onChange={({ detail }) => set({ newGroup: { ...ssh, sshSource: detail.selectedOption.value as SshSource } })}
                        ariaLabel="Allow SSH traffic from"
                      />
                      {ssh.allowSsh && ssh.sshSource === "custom" && (
                        <Input value={ssh.sshCidr} placeholder="203.0.113.0/24" onChange={({ detail }) => set({ newGroup: { ...ssh, sshCidr: detail.value } })} ariaLabel="SSH source CIDR" />
                      )}
                    </SpaceBetween>
                  </Grid>
                  <Checkbox checked={ssh.allowHttps} onChange={({ detail }) => set({ newGroup: { ...ssh, allowHttps: detail.checked } })} description="To set up an endpoint, for example when creating a web server">
                    Allow HTTPS traffic from the internet
                  </Checkbox>
                  <Checkbox checked={ssh.allowHttp} onChange={({ detail }) => set({ newGroup: { ...ssh, allowHttp: detail.checked } })} description="To set up an endpoint, for example when creating a web server">
                    Allow HTTP traffic from the internet
                  </Checkbox>
                  {ssh.allowSsh && ssh.sshSource === "anywhere" && (
                    <Alert type="warning">Rules with source of 0.0.0.0/0 allow all IP addresses to access your instance. We recommend setting security group rules to allow access from known IP addresses only.</Alert>
                  )}
                </SpaceBetween>
              ) : (
                <FormField label="Common security groups">
                  <Multiselect
                    selectedOptions={vpcGroups.filter((g) => f.securityGroupIds.includes(g.id)).map((g) => ({ value: g.id, label: g.name, description: g.id }))}
                    options={vpcGroups.map((g) => ({ value: g.id, label: g.name, description: g.id, tags: [`VPC: ${g.vpcId}`] }))}
                    placeholder="Select security groups"
                    filteringType="auto"
                    onChange={({ detail }) => set({ securityGroupIds: detail.selectedOptions.map((o) => o.value!) })}
                    ariaLabel="Security groups"
                  />
                </FormField>
              )}
            </SpaceBetween>
          </Container>

          {/* Storage */}
          <Container header={<Header variant="h2">Configure storage</Header>}>
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              <Box>1x</Box>
              <div style={{ width: 90 }}>
                <Input type="number" value={String(f.volumeSize)} onChange={({ detail }) => set({ volumeSize: Number(detail.value) })} ariaLabel="Root volume size (GiB)" />
              </div>
              <Box>GiB</Box>
              <div style={{ width: 260 }}>
                <Select
                  selectedOption={VOLUME_TYPES.filter((v) => v.value === f.volumeType).map((v) => ({ value: v.value, label: v.label }))[0] ?? null}
                  options={VOLUME_TYPES.map((v) => ({ value: v.value, label: v.label }))}
                  onChange={({ detail }) => set({ volumeType: detail.selectedOption.value! })}
                  ariaLabel="Root volume type"
                />
              </div>
              <Box>Root volume, {f.volumeType === "gp3" ? "3000 IOPS, " : ""}Not encrypted</Box>
            </SpaceBetween>
          </Container>

          {/* Advanced details */}
          <Container>
            <ExpandableSection headerText="Advanced details" variant="footer">
              <SpaceBetween size="m">
                <FormField label="IAM instance profile" secondaryControl={<Link href="/iam/roles/create">Create new IAM profile</Link>}>
                  <Select
                    selectedOption={f.iamProfile ? { value: f.iamProfile, label: f.iamProfile } : { value: "", label: "Select" }}
                    options={[{ value: "", label: "No IAM role" }, ...(profiles.data?.profiles ?? []).map((p) => ({ value: p.name, label: p.name, description: p.roles.length ? `Role: ${p.roles.join(", ")}` : undefined }))]}
                    statusType={profiles.isLoading ? "loading" : "finished"}
                    onChange={({ detail }) => set({ iamProfile: detail.selectedOption.value! })}
                    ariaLabel="IAM instance profile"
                  />
                </FormField>
                <YesNo label="Shutdown behavior" value={f.shutdownBehavior} options={[["stop", "Stop"], ["terminate", "Terminate"]]} onChange={(v) => set({ shutdownBehavior: v as "stop" | "terminate" })} />
                <YesNo label="Termination protection" value={f.terminationProtection ? "enable" : "disable"} options={[["enable", "Enable"], ["disable", "Disable"]]} onChange={(v) => set({ terminationProtection: v === "enable" })} />
                <YesNo label="Stop protection" value={f.stopProtection ? "enable" : "disable"} options={[["enable", "Enable"], ["disable", "Disable"]]} onChange={(v) => set({ stopProtection: v === "enable" })} />
                <YesNo label="Detailed CloudWatch monitoring" value={f.monitoring ? "enable" : "disable"} options={[["enable", "Enable"], ["disable", "Disable"]]} onChange={(v) => set({ monitoring: v === "enable" })} />
                <YesNo label="Metadata accessible" value={f.metadataAccessible ? "enabled" : "disabled"} options={[["enabled", "Enabled"], ["disabled", "Disabled"]]} onChange={(v) => set({ metadataAccessible: v === "enabled" })} />
                <YesNo label="Metadata version" value={f.metadataVersion} options={[["optional", "V1 and V2 (token optional)"], ["required", "V2 only (token required)"]]} onChange={(v) => set({ metadataVersion: v as "optional" | "required" })} />
                <FormField label="Metadata response hop limit">
                  <Input type="number" value={String(f.hopLimit)} onChange={({ detail }) => set({ hopLimit: Number(detail.value) })} ariaLabel="Metadata response hop limit" />
                </FormField>
                <YesNo label="Allow tags in metadata" value={f.tagsInMetadata ? "enable" : "disable"} options={[["enable", "Enable"], ["disable", "Disable"]]} onChange={(v) => set({ tagsInMetadata: v === "enable" })} />
                <FormField label="User data - optional" description="Enter user data in the field. It runs when the instance starts.">
                  <Textarea value={f.userData} rows={8} onChange={({ detail }) => set({ userData: detail.value })} ariaLabel="User data" placeholder={"#!/bin/bash\nyum update -y"} />
                </FormField>
              </SpaceBetween>
            </ExpandableSection>
          </Container>
        </SpaceBetween>
        <div style={{ position: "sticky", top: 16 }}>{summary}</div>
      </Grid>
      {creatingKey && (
        <CreateKeyPairModal
          onDismiss={() => setCreatingKey(false)}
          onCreated={(name) => {
            setCreatingKey(false);
            setKeyChosen(true);
            set({ keyName: name });
          }}
        />
      )}
    </SpaceBetween>
  );
}

function YesNo({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <FormField label={label}>
      <Select selectedOption={{ value, label: options.find((o) => o[0] === value)?.[1] }} options={options.map(([v, l]) => ({ value: v, label: l }))} onChange={({ detail }) => onChange(detail.selectedOption.value!)} ariaLabel={label} />
    </FormField>
  );
}
