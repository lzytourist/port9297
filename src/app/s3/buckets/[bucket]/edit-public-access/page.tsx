"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { BucketEditPage, PublicAccessFields, type BucketPermissions } from "@/components/s3-bucket";
import type { PublicAccessBlock } from "@/lib/s3";

export default function EditPublicAccessPage() {
  return (
    <BucketEditPage<BucketPermissions, PublicAccessBlock>
      tab="permissions"
      title="Edit Block public access (bucket settings)"
      setting="publicAccess"
      initial={(s) => s.publicAccess}
      render={(value, set) => (
        <Container
          header={
            <Header variant="h2" description="Public access is granted to buckets and objects through access control lists (ACLs), bucket policies, access point policies, or all. In order to ensure that public access to all your S3 buckets and objects is blocked, turn on Block all public access.">
              Block public access (bucket settings)
            </Header>
          }
        >
          <PublicAccessFields value={value} onChange={set} />
        </Container>
      )}
      confirmPhrase={(value, s) => (JSON.stringify(value) !== JSON.stringify(s.publicAccess) ? "confirm" : null)}
      value={(v) => v}
      success="Successfully edited Block Public Access settings for this bucket."
    />
  );
}
