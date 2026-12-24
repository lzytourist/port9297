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

export default function EditCorsPage() {
  const { bucket } = useParams<{ bucket: string }>();
  return (
    <BucketEditPage<BucketPermissions, string>
      tab="permissions"
      title="Edit cross-origin resource sharing (CORS)"
      setting="cors"
      initial={(s) => (s.cors ? JSON.stringify(s.cors, null, 2) : "[\n]")}
      render={(value, set) => (
        <Container
          header={
            <Header variant="h2" description="The CORS configuration, written in JSON, defines a way for client web applications that are loaded in one domain to interact with resources in a different domain.">
              Cross-origin resource sharing (CORS)
            </Header>
          }
        >
          <SpaceBetween size="m">
            <Field label="Bucket ARN">{bucketArn(bucket)}</Field>
            <FormField label="CORS configuration editor" stretch>
              <CodeEditor ariaLabel="CORS configuration" value={value} onChange={set} rows={18} />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(v) => jsonError(v) ?? (Array.isArray(JSON.parse(v)) ? null : "The CORS configuration must be a JSON array of rules.")}
      value={(v) => (JSON.parse(v).length ? v : null)}
      success="Successfully edited CORS configuration."
    />
  );
}
