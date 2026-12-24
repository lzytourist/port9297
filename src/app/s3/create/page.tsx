"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { KmsKeyField, S3TagsEditor } from "@/components/s3";
import { PublicAccessFields } from "@/components/s3-bucket";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { regionName } from "@/lib/regions";
import {
  BLOCK_ALL,
  DEFAULT_ENCRYPTION,
  ENCRYPTION_LABELS,
  s3TagsError,
  type Encryption,
  type EncryptionType,
  type ObjectOwnership,
  type PublicAccessBlock,
  type TagPair,
} from "@/lib/s3";
import { bucketNameError } from "@/lib/validation";

interface Settings {
  ownership: ObjectOwnership;
  publicAccess: PublicAccessBlock;
  versioning: boolean;
  tags: TagPair[];
  encryption: Encryption;
}

const DEFAULTS: Settings = {
  ownership: "BucketOwnerEnforced",
  publicAccess: BLOCK_ALL,
  versioning: false,
  tags: [],
  encryption: DEFAULT_ENCRYPTION,
};

export default function CreateBucketPage() {
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: "Create bucket", href: "/s3/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const [name, setName] = useState("");
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [copiedFrom, setCopiedFrom] = useState<string | null>(null);
  const [acknowledgePublic, setAcknowledgePublic] = useState(false);
  const [objectLock, setObjectLock] = useState(false);
  const [acknowledgeLock, setAcknowledgeLock] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: buckets } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));

  const nameError = bucketNameError(name);
  const someOff = Object.values(settings.publicAccess).some((v) => !v);
  const problem =
    nameError ??
    (someOff && !acknowledgePublic ? "Acknowledge that the bucket and its objects might become public." : null) ??
    (objectLock && !acknowledgeLock ? "Acknowledge the Object Lock warning." : null) ??
    s3TagsError(settings.tags, 50);

  async function copySettings(source: string) {
    const [props, perms] = await Promise.all([
      api<{ versioning: string; tags: TagPair[]; encryption: Encryption }>(`/api/s3/buckets/${source}/settings?tab=properties`),
      api<{ publicAccess: PublicAccessBlock; ownership: ObjectOwnership }>(`/api/s3/buckets/${source}/settings?tab=permissions`),
    ]);
    // The bucket policy isn't copied, as in the console.
    setSettings({
      ownership: perms.ownership,
      publicAccess: perms.publicAccess,
      versioning: props.versioning === "Enabled",
      tags: props.tags,
      encryption: props.encryption,
    });
    setCopiedFrom(source);
  }

  async function create() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const done = await run(
      () => api("/api/s3/buckets", { method: "POST", body: JSON.stringify({ name, ...settings, objectLock }) }),
      `Successfully created bucket "${name}".`,
      { successPath: "/s3" },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/s3/buckets");
      router.push("/s3");
    }
  }

  const aclsEnabled = settings.ownership !== "BucketOwnerEnforced";
  const kms = settings.encryption.type !== "AES256";

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Buckets are containers for data stored in S3.">
          Create bucket
        </Header>
      }
    >
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/s3")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create bucket
            </Button>
          </SpaceBetween>
        }
        errorText={touched && problem && problem !== nameError ? problem : undefined}
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">General configuration</Header>}>
            <SpaceBetween size="l">
              <FormField label="AWS Region" description="Change the Region in the top bar.">
                <Input value={`${regionName(region)} ${region}`} readOnly />
              </FormField>
              <FormField
                label="Bucket name"
                description="Bucket names must be unique within the global namespace and follow the bucket naming rules."
                constraintText="Bucket names must be 3 to 63 characters and unique within the global namespace. Bucket names must also begin and end with a letter or number. Valid characters are a-z, 0-9, periods (.), and hyphens (-)."
                errorText={touched ? nameError : undefined}
              >
                <Input value={name} placeholder="myawsbucket" autoFocus onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField
                label={
                  <>
                    Copy settings from existing bucket - <i>optional</i>
                  </>
                }
                description="Only the bucket settings in the following configuration are copied."
              >
                <SpaceBetween direction="horizontal" size="xs">
                  <Select
                    selectedOption={copiedFrom ? { value: copiedFrom, label: copiedFrom } : null}
                    placeholder="Choose bucket"
                    options={(buckets?.buckets ?? []).map((b) => ({ value: b.name, label: b.name }))}
                    onChange={({ detail }) => void copySettings(detail.selectedOption.value!)}
                  />
                  <Button
                    disabled={!copiedFrom}
                    onClick={() => {
                      setSettings(DEFAULTS);
                      setCopiedFrom(null);
                    }}
                  >
                    Restore defaults
                  </Button>
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </Container>

          <Container
            header={
              <Header
                variant="h2"
                description="Control ownership of objects written to this bucket from other AWS accounts and the use of access control lists (ACLs). Object ownership determines who can specify access to objects."
              >
                Object Ownership
              </Header>
            }
          >
            <SpaceBetween size="m">
              <Tiles
                value={aclsEnabled ? "enabled" : "disabled"}
                onChange={({ detail }) => set({ ownership: detail.value === "enabled" ? "BucketOwnerPreferred" : "BucketOwnerEnforced" })}
                items={[
                  {
                    value: "disabled",
                    label: "ACLs disabled (recommended)",
                    description: "All objects in this bucket are owned by this account. Access to this bucket and its objects is specified using only policies.",
                  },
                  {
                    value: "enabled",
                    label: "ACLs enabled",
                    description: "Objects in this bucket can be owned by other AWS accounts. Access to this bucket and its objects can be specified using ACLs.",
                  },
                ]}
              />
              {aclsEnabled && (
                <FormField label="Object Ownership">
                  <RadioGroup
                    value={settings.ownership}
                    onChange={({ detail }) => set({ ownership: detail.value as ObjectOwnership })}
                    items={[
                      {
                        value: "BucketOwnerPreferred",
                        label: "Bucket owner preferred",
                        description: "If new objects written to this bucket specify the bucket-owner-full-control canned ACL, they are owned by the bucket owner. Otherwise, they are owned by the object writer.",
                      },
                      {
                        value: "ObjectWriter",
                        label: "Object writer",
                        description: "The object writer remains the object owner.",
                      },
                    ]}
                  />
                </FormField>
              )}
              {!aclsEnabled && <FormField label="Object Ownership">Bucket owner enforced</FormField>}
            </SpaceBetween>
          </Container>

          <Container
            header={
              <Header
                variant="h2"
                description="Public access is granted to buckets and objects through access control lists (ACLs), bucket policies, access point policies, or all. In order to ensure that public access to this bucket and its objects is blocked, turn on Block all public access."
              >
                Block Public Access settings for this bucket
              </Header>
            }
          >
            <SpaceBetween size="m">
              <PublicAccessFields value={settings.publicAccess} onChange={(publicAccess) => set({ publicAccess })} />
              {someOff && (
                <Alert type="warning" header="Turning off block all public access might result in this bucket and the objects within becoming public">
                  <Checkbox checked={acknowledgePublic} onChange={({ detail }) => setAcknowledgePublic(detail.checked)}>
                    I acknowledge that the current settings might result in this bucket and the objects within becoming public.
                  </Checkbox>
                </Alert>
              )}
            </SpaceBetween>
          </Container>

          <Container
            header={
              <Header
                variant="h2"
                description="Versioning is a means of keeping multiple variants of an object in the same bucket. You can use versioning to preserve, retrieve, and restore every version of every object stored in your bucket."
              >
                Bucket Versioning
              </Header>
            }
          >
            <FormField label="Bucket Versioning">
              <RadioGroup
                value={settings.versioning || objectLock ? "enable" : "disable"}
                onChange={({ detail }) => set({ versioning: detail.value === "enable" })}
                items={[
                  { value: "disable", label: "Disable", disabled: objectLock },
                  { value: "enable", label: "Enable" },
                ]}
              />
            </FormField>
          </Container>

          <Container
            header={
              <Header variant="h2" description="You can use bucket tags to track storage costs and organize buckets.">
                Tags - <i>optional</i> ({settings.tags.length})
              </Header>
            }
          >
            <S3TagsEditor tags={settings.tags} onChange={(tags) => set({ tags })} max={50} />
          </Container>

          <Container
            header={
              <Header variant="h2" description="Server-side encryption is automatically applied to new objects stored in this bucket.">
                Default encryption
              </Header>
            }
          >
            <SpaceBetween size="l">
              <FormField label="Encryption type">
                <RadioGroup
                  value={settings.encryption.type}
                  onChange={({ detail }) => set({ encryption: { ...settings.encryption, type: detail.value as EncryptionType } })}
                  items={(Object.keys(ENCRYPTION_LABELS) as EncryptionType[]).map((value) => ({ value, label: ENCRYPTION_LABELS[value] }))}
                />
              </FormField>
              {kms && (
                <KmsKeyField
                  value={settings.encryption.kmsKeyId ?? ""}
                  onChange={(kmsKeyId) => set({ encryption: { ...settings.encryption, kmsKeyId } })}
                />
              )}
              <FormField
                label="Bucket Key"
                description="Using an S3 Bucket Key for SSE-KMS reduces encryption costs by lowering calls to AWS KMS. S3 Bucket Keys aren't supported for DSSE-KMS."
              >
                <RadioGroup
                  value={settings.encryption.bucketKey ? "enable" : "disable"}
                  onChange={({ detail }) => set({ encryption: { ...settings.encryption, bucketKey: detail.value === "enable" } })}
                  items={[
                    { value: "disable", label: "Disable", disabled: settings.encryption.type !== "aws:kms" },
                    { value: "enable", label: "Enable", disabled: settings.encryption.type !== "aws:kms" },
                  ]}
                />
              </FormField>
            </SpaceBetween>
          </Container>

          <Container>
            <ExpandableSection headerText="Advanced settings" variant="footer">
              <SpaceBetween size="m">
                <FormField
                  label="Object Lock"
                  description="Store objects using a write-once-read-many (WORM) model to help you prevent objects from being deleted or overwritten for a fixed amount of time or indefinitely. Object Lock works only in versioned buckets."
                >
                  <RadioGroup
                    value={objectLock ? "enable" : "disable"}
                    onChange={({ detail }) => setObjectLock(detail.value === "enable")}
                    items={[
                      { value: "disable", label: "Disable" },
                      { value: "enable", label: "Enable", description: "Permanently allows objects in this bucket to be locked. Additional Object Lock configuration is required in bucket details after bucket creation." },
                    ]}
                  />
                </FormField>
                {objectLock && (
                  <Alert type="warning" header="Enabling Object Lock will permanently allow objects in this bucket to be locked">
                    <Checkbox checked={acknowledgeLock} onChange={({ detail }) => setAcknowledgeLock(detail.checked)}>
                      I acknowledge that enabling Object Lock will permanently allow objects in this bucket to be locked.
                    </Checkbox>
                  </Alert>
                )}
              </SpaceBetween>
            </ExpandableSection>
          </Container>
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
