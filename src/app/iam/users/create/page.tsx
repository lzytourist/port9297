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
import { PolicyPicker, type PolicyRow } from "@/components/iam";
import { invalidate } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { iamNameError } from "@/lib/iam";

export default function CreateUserPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Users", href: "/iam/users" },
    { text: "Create user", href: "/iam/users/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const error = iamNameError(name);

  async function create() {
    setTouched(true);
    if (error) return;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/iam/users", {
          method: "POST",
          body: JSON.stringify({ name, policyArns: policies.map((p) => p.arn) }),
        }),
      `Created user "${name}".`,
      { successPath: `/iam/users/details/${name}` },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/iam/users");
      router.push(`/iam/users/details/${name}`);
    }
  }

  return (
    <ContentLayout header={<Header variant="h1">Create user</Header>}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" onClick={() => router.push("/iam/users")}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy}>
                Create user
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">User details</Header>}>
              <FormField
                label="User name"
                constraintText="Up to 64 characters: letters, numbers and + = , . @ _ -"
                errorText={touched ? error : undefined}
              >
                <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
              </FormField>
            </Container>
            <Container
              header={
                <Header variant="h2" description="Optional. Attach managed policies directly to the user.">
                  Set permissions
                </Header>
              }
            >
              <PolicyPicker selected={policies} onChange={setPolicies} />
            </Container>
          </SpaceBetween>
        </Form>
      </form>
    </ContentLayout>
  );
}
