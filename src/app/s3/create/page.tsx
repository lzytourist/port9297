"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { invalidate, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { regionName } from "@/lib/regions";
import { bucketNameError } from "@/lib/validation";

export default function CreateBucketPage() {
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "Buckets", href: "/s3" },
    { text: "Create bucket", href: "/s3/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const error = bucketNameError(name);

  async function create() {
    setTouched(true);
    if (error) return;
    setCreating(true);
    const created = await run(
      () => api("/api/s3/buckets", { method: "POST", body: JSON.stringify({ name }) }),
      `Created bucket "${name}".`,
      { successPath: "/s3" },
    );
    setCreating(false);
    if (created.ok) {
      await invalidate("/api/s3/buckets");
      router.push("/s3");
    }
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Buckets are containers for data stored in S3.">
          Create bucket
        </Header>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" onClick={() => router.push("/s3")}>
                Cancel
              </Button>
              <Button variant="primary" loading={creating}>
                Create bucket
              </Button>
            </SpaceBetween>
          }
        >
          <Container header={<Header variant="h2">General configuration</Header>}>
            <SpaceBetween size="l">
              <FormField label="AWS Region" description="Change the region in the top bar.">
                <Input value={`${regionName(region)} ${region}`} readOnly />
              </FormField>
              <FormField
                label="Bucket name"
                description="Bucket names must be unique and can't contain spaces or uppercase letters."
                constraintText="3 to 63 characters: lowercase letters, numbers, dots (.) and hyphens (-). Must begin and end with a letter or number."
                errorText={touched && name ? error : undefined}
              >
                <Input
                  value={name}
                  placeholder="my-bucket"
                  autoFocus
                  onChange={({ detail }) => setName(detail.value)}
                  onBlur={() => setTouched(true)}
                />
              </FormField>
            </SpaceBetween>
          </Container>
        </Form>
      </form>
    </ContentLayout>
  );
}
