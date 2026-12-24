"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { EncryptionPicker, encryptionSetting, type EncryptionChoice } from "@/components/s3";
import type { BucketProperties } from "@/components/s3-bucket";
import { CopyNotice, ObjectEditPage } from "@/components/s3-object";

export default function EditEncryptionPage() {
  const { bucket } = useParams<{ bucket: string }>();
  const { data } = useApi<BucketProperties>(`/api/s3/buckets/${bucket}/settings?tab=properties`);
  if (!data) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const bucketDefault = { type: data.encryption.type, kmsKeyId: data.encryption.kmsKeyId };
  return (
    <Suspense>
      <ObjectEditPage<EncryptionChoice>
        title="Edit server-side encryption"
        initial={(o) => (o.encryption.type === "aws:kms" ? { mode: "override", type: "aws:kms", kmsKeyId: "" } : { mode: "bucket" })}
        notice={<CopyNotice />}
        render={(value, set) => (
          <Container header={<Header variant="h2" description="Server-side encryption protects data at rest.">Server-side encryption</Header>}>
            <EncryptionPicker value={value} onChange={set} />
          </Container>
        )}
        // "Use bucket settings" copies the object with the bucket's default encryption.
        body={(v) => ({ encryption: encryptionSetting(v) ?? bucketDefault })}
        success="Successfully edited server-side encryption."
      />
    </Suspense>
  );
}
