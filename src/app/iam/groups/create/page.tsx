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
import { PoliciesTable, type PolicyRow } from "@/components/iam";
import { UsersPicker, type UserRow } from "@/components/iam-pages";
import { invalidate } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { iamNameError } from "@/lib/iam";

export default function CreateGroupPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "User groups", href: "/iam/groups" },
    { text: "Create user group", href: "/iam/groups/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const error = iamNameError(name, 128);

  async function create() {
    setTouched(true);
    if (error) return;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/iam/groups", {
          method: "POST",
          body: JSON.stringify({ name, userNames: users.map((u) => u.name), policyArns: policies.map((p) => p.arn) }),
        }),
      `${name} user group created.`,
      { successPath: "/iam/groups" },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/iam/groups");
      router.push("/iam/groups");
    }
  }

  return (
    <ContentLayout header={<Header variant="h1">Create user group</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/iam/groups")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create user group
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Name the group</Header>}>
            <FormField
              label="User group name"
              description="Enter a meaningful name to identify this group."
              constraintText="Maximum 128 characters. Use letters, numbers and '+=,.@-_' characters."
              errorText={touched ? error : undefined}
            >
              <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
            </FormField>
          </Container>
          <UsersPicker
            title="Add users to the group - optional"
            description="A user can be a member of up to 10 groups at a time."
            selectionType="multi"
            selected={users}
            onChange={setUsers}
          />
          <PoliciesTable
            title="Attach permissions policies - optional"
            description="You can attach up to 10 policies to this user group. All the users in this group will have the permissions defined in the selected policies."
            selectionType="multi"
            selected={policies}
            onChange={setPolicies}
          />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
