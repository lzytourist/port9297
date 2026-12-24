"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { BucketEditPage, type BucketProperties } from "@/components/s3-bucket";

export default function EditVersioningPage() {
  return (
    <BucketEditPage<BucketProperties, "Enabled" | "Suspended">
      tab="properties"
      title="Edit Bucket Versioning"
      setting="versioning"
      initial={(s) => (s.versioning === "Enabled" ? "Enabled" : "Suspended")}
      render={(value, set, s) => (
        <Container
          header={
            <Header variant="h2" description="Versioning is a means of keeping multiple variants of an object in the same bucket. You can use versioning to preserve, retrieve, and restore every version of every object stored in your bucket.">
              Bucket Versioning
            </Header>
          }
        >
          <SpaceBetween size="m">
            <FormField label="Bucket Versioning">
              <RadioGroup
                value={value}
                onChange={({ detail }) => set(detail.value as "Enabled" | "Suspended")}
                items={[
                  { value: "Suspended", label: "Suspend", description: "This suspends the creation of object versions for all operations but preserves any existing object versions." },
                  { value: "Enabled", label: "Enable" },
                ]}
              />
            </FormField>
            {s.objectLock && value === "Suspended" && (
              <Alert type="error">Bucket Versioning can&apos;t be suspended because Object Lock is enabled for this bucket.</Alert>
            )}
            <FormField label="Multi-factor authentication (MFA) delete" description="An additional layer of security that requires multi-factor authentication for changing Bucket Versioning settings and permanently deleting object versions. To modify MFA delete settings, use the AWS CLI, AWS SDK, or the Amazon S3 REST API.">
              Disabled
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(value, s) => (s.objectLock && value === "Suspended" ? "Versioning can't be suspended while Object Lock is enabled." : s.versioning === "Unversioned" && value === "Suspended" ? "Versioning is already disabled; choose Enable." : null)}
      value={(v) => v}
      success="Successfully edited Bucket Versioning."
    />
  );
}
