"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { BucketEditPage, type BucketPermissions } from "@/components/s3-bucket";
import type { ObjectOwnership } from "@/lib/s3";

export default function EditOwnershipPage() {
  return (
    <BucketEditPage<BucketPermissions, ObjectOwnership>
      tab="permissions"
      title="Edit Object Ownership"
      setting="ownership"
      initial={(s) => s.ownership}
      render={(value, set) => (
        <Container
          header={
            <Header variant="h2" description="Control ownership of objects written to this bucket from other AWS accounts and the use of access control lists (ACLs). Object ownership determines who can specify access to objects.">
              Object Ownership
            </Header>
          }
        >
          <SpaceBetween size="m">
            <Tiles
              value={value === "BucketOwnerEnforced" ? "disabled" : "enabled"}
              onChange={({ detail }) => set(detail.value === "enabled" ? "BucketOwnerPreferred" : "BucketOwnerEnforced")}
              items={[
                { value: "disabled", label: "ACLs disabled (recommended)", description: "All objects in this bucket are owned by this account. Access to this bucket and its objects is specified using only policies." },
                { value: "enabled", label: "ACLs enabled", description: "Objects in this bucket can be owned by other AWS accounts. Access to this bucket and its objects can be specified using ACLs." },
              ]}
            />
            {value !== "BucketOwnerEnforced" ? (
              <FormField label="Object Ownership">
                <RadioGroup
                  value={value}
                  onChange={({ detail }) => set(detail.value as ObjectOwnership)}
                  items={[
                    { value: "BucketOwnerPreferred", label: "Bucket owner preferred", description: "If new objects written to this bucket specify the bucket-owner-full-control canned ACL, they are owned by the bucket owner. Otherwise, they are owned by the object writer." },
                    { value: "ObjectWriter", label: "Object writer", description: "The object writer remains the object owner." },
                  ]}
                />
              </FormField>
            ) : (
              <FormField label="Object Ownership">Bucket owner enforced</FormField>
            )}
          </SpaceBetween>
        </Container>
      )}
      value={(v) => v}
      success="Successfully edited Object Ownership."
    />
  );
}
