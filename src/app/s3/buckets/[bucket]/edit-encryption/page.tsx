"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { KmsKeyField } from "@/components/s3";
import { BucketEditPage, type BucketProperties } from "@/components/s3-bucket";
import { ENCRYPTION_LABELS, type Encryption, type EncryptionType } from "@/lib/s3";

export default function EditDefaultEncryptionPage() {
  return (
    <BucketEditPage<BucketProperties, Encryption>
      tab="properties"
      title="Edit default encryption"
      setting="encryption"
      initial={(s) => ({ ...s.encryption, kmsKeyId: s.encryption.kmsKeyId?.includes("alias/aws/s3") ? "" : (s.encryption.kmsKeyId ?? "") })}
      render={(value, set) => (
        <Container header={<Header variant="h2" description="Server-side encryption is automatically applied to new objects stored in this bucket.">Default encryption</Header>}>
          <SpaceBetween size="l">
            <FormField label="Encryption type">
              <RadioGroup
                value={value.type}
                onChange={({ detail }) => set({ ...value, type: detail.value as EncryptionType })}
                items={(Object.keys(ENCRYPTION_LABELS) as EncryptionType[]).map((v) => ({ value: v, label: ENCRYPTION_LABELS[v] }))}
              />
            </FormField>
            {value.type !== "AES256" && <KmsKeyField value={value.kmsKeyId ?? ""} onChange={(kmsKeyId) => set({ ...value, kmsKeyId })} />}
            <FormField label="Bucket Key" description="Using an S3 Bucket Key for SSE-KMS reduces encryption costs by lowering calls to AWS KMS. S3 Bucket Keys aren't supported for DSSE-KMS.">
              <RadioGroup
                value={value.bucketKey ? "enable" : "disable"}
                onChange={({ detail }) => set({ ...value, bucketKey: detail.value === "enable" })}
                items={[
                  { value: "disable", label: "Disable", disabled: value.type !== "aws:kms" },
                  { value: "enable", label: "Enable", disabled: value.type !== "aws:kms" },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      value={(v) => v}
      success="Successfully edited default encryption."
    />
  );
}
