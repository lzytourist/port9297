"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { PoliciesTable, type PolicyRow } from "@/components/iam";
import { GroupsPicker, UsersPicker, type GroupRow, type UserRow } from "@/components/iam-pages";
import { useApi } from "@/components/InstanceProvider";
import { passwordError } from "@/lib/iam";

export type PermissionOption = "group" | "copy" | "attach";

/** The choices on the "Set permissions" step and the "Add permissions" page. */
export interface PermissionChoices {
  option: PermissionOption;
  groups: GroupRow[];
  copyFrom: UserRow[];
  policies: PolicyRow[];
}

export const NO_PERMISSIONS: PermissionChoices = { option: "group", groups: [], copyFrom: [], policies: [] };

/** The request body for the choices: only the chosen option counts. */
export function permissionsBody(c: PermissionChoices) {
  if (c.option === "group") return { groups: c.groups.map((g) => g.name) };
  if (c.option === "copy") return c.copyFrom[0] ? { copyFrom: c.copyFrom[0].name } : {};
  return { policyArns: c.policies.map((p) => p.arn) };
}

/** Permissions options: Add user to group, Copy permissions, Attach policies directly. */
export function PermissionOptions(props: {
  user?: string;
  value: PermissionChoices;
  onChange: (value: PermissionChoices) => void;
  /** Groups the user is already in, left out of the groups table. */
  currentGroups?: string[];
}) {
  const c = props.value;
  const set = (patch: Partial<PermissionChoices>) => props.onChange({ ...c, ...patch });
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Permissions options</Header>}>
        <Tiles
          value={c.option}
          onChange={({ detail }) => set({ option: detail.value as PermissionOption })}
          columns={3}
          items={[
            {
              value: "group",
              label: "Add user to group",
              description: "Add the user to an existing group, or create a new group. Groups are the recommended way to manage permissions by job function.",
            },
            {
              value: "copy",
              label: "Copy permissions",
              description: "Copy all group memberships, attached managed policies and inline policies from an existing user.",
            },
            {
              value: "attach",
              label: "Attach policies directly",
              description: "Attach a managed policy directly to the user. Groups are usually the better way to share permissions.",
            },
          ]}
        />
      </Container>
      {c.option === "group" && (
        <GroupsPicker
          title="User groups"
          selected={c.groups}
          onChange={(groups) => set({ groups })}
          exclude={props.currentGroups}
          allowCreate
        />
      )}
      {c.option === "copy" && (
        <UsersPicker
          title="Users"
          selectionType="single"
          selected={c.copyFrom}
          onChange={(copyFrom) => set({ copyFrom })}
          exclude={props.user ? [props.user] : []}
        />
      )}
      {c.option === "attach" && (
        <PoliciesTable title="Permissions policies" selectionType="multi" selected={c.policies} onChange={(policies) => set({ policies })} />
      )}
    </SpaceBetween>
  );
}

/** Rows for the review step's "Permissions summary". */
export function usePermissionsSummary(c: PermissionChoices, boundary?: PolicyRow) {
  const source = c.option === "copy" ? c.copyFrom[0]?.name : undefined;
  const { data: copied } = useApi<{ groups: string[]; policies: { name: string; type: string }[] }>(
    source ? `/api/iam/users/${source}/permissions` : null,
  );
  const rows: { name: string; type: string; usedAs: string }[] = [];
  if (c.option === "group") rows.push(...c.groups.map((g) => ({ name: g.name, type: "Group", usedAs: "Permissions group" })));
  if (c.option === "copy" && copied) {
    rows.push(...copied.groups.map((g) => ({ name: g, type: "Group", usedAs: "Permissions group" })));
    rows.push(...copied.policies.map((p) => ({ name: p.name, type: p.type, usedAs: "Permissions policy" })));
  }
  if (c.option === "attach") rows.push(...c.policies.map((p) => ({ name: p.name, type: p.type, usedAs: "Permissions policy" })));
  if (boundary) rows.push({ name: boundary.name, type: boundary.type, usedAs: "Permissions boundary" });
  return rows;
}

/** "Set permissions boundary - optional", as on the create user and create role pages. */
export function BoundarySection(props: {
  kind: "user" | "role";
  enabled: boolean;
  onEnabled: (enabled: boolean) => void;
  selected: PolicyRow[];
  onChange: (selected: PolicyRow[]) => void;
}) {
  return (
    <Container>
      <ExpandableSection headerText="Set permissions boundary - optional" variant="footer">
        <SpaceBetween size="m">
          <Box variant="p">
            A permissions boundary is a managed policy that sets the most permissions this {props.kind} can have.
          </Box>
          <RadioGroup
            value={props.enabled ? "use" : "none"}
            onChange={({ detail }) => props.onEnabled(detail.value === "use")}
            items={[
              { value: "none", label: `Create ${props.kind} without a permissions boundary` },
              { value: "use", label: `Use a permissions boundary to control the maximum ${props.kind} permissions` },
            ]}
          />
          {props.enabled && (
            <PoliciesTable title="Permissions policies" selectionType="single" selected={props.selected} onChange={props.onChange} variant="embedded" />
          )}
        </SpaceBetween>
      </ExpandableSection>
    </Container>
  );
}

/** Console password choices, used when creating a user and in "Manage console access". */
export interface PasswordChoice {
  mode: "auto" | "custom" | "keep";
  custom: string;
  resetRequired: boolean;
}

export function PasswordFields(props: {
  value: PasswordChoice;
  onChange: (v: PasswordChoice) => void;
  user: string;
  allowKeep?: boolean;
  touched?: boolean;
}) {
  const v = props.value;
  const [show, setShow] = useState(false);
  const error = v.mode === "custom" ? passwordError(v.custom, props.user) : null;
  return (
    <SpaceBetween size="m">
      <FormField label="Console password">
        <RadioGroup
          value={v.mode}
          onChange={({ detail }) => props.onChange({ ...v, mode: detail.value as PasswordChoice["mode"] })}
          items={[
            ...(props.allowKeep ? [{ value: "keep", label: "Keep existing password" }] : []),
            { value: "auto", label: "Autogenerated password", description: "You can view the password after you finish." },
            { value: "custom", label: "Custom password", description: "Enter a custom password for the user." },
          ]}
        />
      </FormField>
      {v.mode === "custom" && (
        <FormField
          constraintText="At least 8 characters, with at least three of: uppercase letters, lowercase letters, numbers and symbols."
          errorText={props.touched || v.custom ? error : undefined}
          secondaryControl={
            <Checkbox checked={show} onChange={({ detail }) => setShow(detail.checked)}>
              Show password
            </Checkbox>
          }
        >
          <Input
            type={show ? "text" : "password"}
            value={v.custom}
            ariaLabel="Custom password"
            onChange={({ detail }) => props.onChange({ ...v, custom: detail.value })}
          />
        </FormField>
      )}
      {v.mode !== "keep" && (
        <Checkbox
          checked={v.resetRequired}
          onChange={({ detail }) => props.onChange({ ...v, resetRequired: detail.checked })}
        >
          Users must create a new password at next sign-in - <i>Recommended</i>
        </Checkbox>
      )}
    </SpaceBetween>
  );
}

/** The password shown once after it's set, with a .csv download, as on "Retrieve password". */
export function RetrievePassword({ user, password }: { user: string; password: string }) {
  const [show, setShow] = useState(false);
  const download = () => {
    const csv = `User name,Password,Console sign-in URL\n${user},${password},\n`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${user}_credentials.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <SpaceBetween size="m">
      <Alert type="warning">
        This is the only time you can view and download this password. If you lose it, you can set a new one.
      </Alert>
      <Container header={<Header variant="h2">Console sign-in details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <div>
            <Box variant="awsui-key-label">Console sign-in URL</Box>
            <Box color="text-body-secondary">AWS Emulator has no sign-in page</Box>
          </div>
          <div>
            <Box variant="awsui-key-label">User name</Box>
            <div>{user}</div>
          </div>
          <div>
            <Box variant="awsui-key-label">Console password</Box>
            <SpaceBetween direction="horizontal" size="xs">
              <code>{show ? password : "*".repeat(password.length)}</code>
              <Button variant="inline-link" onClick={() => setShow(!show)}>
                {show ? "Hide" : "Show"}
              </Button>
            </SpaceBetween>
          </div>
        </ColumnLayout>
      </Container>
      <Box>
        <Button iconName="download" onClick={download}>
          Download .csv file
        </Button>
      </Box>
    </SpaceBetween>
  );
}

export function ReviewTable({ rows }: { rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <ColumnLayout columns={3} variant="text-grid">
      {rows.map((r) => (
        <div key={r.label}>
          <Box variant="awsui-key-label">{r.label}</Box>
          <div>{r.value}</div>
        </div>
      ))}
    </ColumnLayout>
  );
}
