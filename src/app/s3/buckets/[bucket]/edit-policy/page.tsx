"use client";

import { useParams } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeEditor from "@/components/CodeEditor";
import { Field } from "@/components/s3";
import { BucketEditPage, type BucketPermissions } from "@/components/s3-bucket";
import { bucketArn, jsonError } from "@/lib/s3";

const EXAMPLE = (bucket: string) =>
  JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [{ Sid: "Statement1", Effect: "Allow", Principal: {}, Action: [], Resource: [`${bucketArn(bucket)}/*`] }],
    },
    null,
    2,
  );

export default function EditBucketPolicyPage() {
  const { bucket } = useParams<{ bucket: string }>();
  return (
    <BucketEditPage<BucketPermissions, string>
      tab="permissions"
      title="Edit bucket policy"
      setting="policy"
      initial={(s) => (s.policy ? JSON.stringify(JSON.parse(s.policy), null, 2) : EXAMPLE(bucket))}
      render={(value, set) => (
        <Container
          header={
            <Header variant="h2" description="The bucket policy, written in JSON, provides access to the objects stored in the bucket. Bucket policies don't apply to objects owned by other accounts.">
              Bucket policy
            </Header>
          }
        >
          <SpaceBetween size="m">
            <Field label="Bucket ARN">{bucketArn(bucket)}</Field>
            <FormField label="Policy" stretch constraintText="AWS Emulator stores the policy but doesn't check requests against it.">
              <CodeEditor ariaLabel="Policy" value={value} onChange={set} rows={20} />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(v) => jsonError(v) ?? (new TextEncoder().encode(v).length > 20480 ? "Bucket policies can be at most 20 KB." : null)}
      value={(v) => v}
      success="Successfully edited bucket policy."
    />
  );
}
