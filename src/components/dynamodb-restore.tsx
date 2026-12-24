"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { EncryptionFields, encryptionFormError, refreshTable, type EncryptionForm } from "@/components/dynamodb";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { capacityError, tableNameError, type BillingMode } from "@/lib/dynamodb";

export interface RestoreForm {
  target: string;
  withIndexes: boolean;
  capacity: "same" | BillingMode;
  read: string;
  write: string;
  sameEncryption: boolean;
  encryption: EncryptionForm;
}

export const newRestoreForm = (): RestoreForm => ({
  target: "",
  withIndexes: true,
  capacity: "same",
  read: "5",
  write: "5",
  sameEncryption: true,
  encryption: { type: "OWNED", keyArn: "" },
});

export function restoreFormError(f: RestoreForm): string | null {
  return (
    tableNameError(f.target) ??
    (f.capacity === "PROVISIONED" ? capacityError(Number(f.read), "Read capacity units") ?? capacityError(Number(f.write), "Write capacity units") : null) ??
    (f.sameEncryption ? null : encryptionFormError(f.encryption))
  );
}

export const restoreValue = (f: RestoreForm) => ({
  target: f.target,
  withIndexes: f.withIndexes,
  billingMode: f.capacity === "same" ? null : f.capacity,
  read: Number(f.read),
  write: Number(f.write),
  encryption: f.sameEncryption ? null : f.encryption,
});

/** A restore page: the source (passed as children) and the new table's settings, then "Restore". */
export function RestorePage(props: {
  title: string;
  back: string;
  children: React.ReactNode;
  sourceError?: string | null;
  submit: (restore: ReturnType<typeof restoreValue>) => Promise<unknown>;
}) {
  const router = useRouter();
  const run = useAction();
  const [f, setF] = useState(newRestoreForm);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = props.sourceError ?? restoreFormError(f);
  return (
    <ContentLayout header={<Header variant="h1">{props.title}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(props.back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => props.submit(restoreValue(f)), `The restore to "${f.target}" has started. The new table appears when it is ready.`, {
                  successPath: "/dynamodb",
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await Promise.all([invalidate("/api/dynamodb/tables"), refreshTable(f.target)]);
                  router.push("/dynamodb");
                } else setError(done.error);
              }}
            >
              Restore
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.children}
          <Container header={<Header variant="h2" description="A restore always creates a new table.">Restored table details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name of restored table" constraintText="Between 3 and 255 characters, containing only letters, numbers, underscores (_), hyphens (-), and periods (.).">
                <Input value={f.target} placeholder="Enter a table name" onChange={({ detail }) => setF({ ...f, target: detail.value })} />
              </FormField>
              <FormField label="Secondary indexes">
                <RadioGroup
                  value={f.withIndexes ? "all" : "none"}
                  onChange={({ detail }) => setF({ ...f, withIndexes: detail.value === "all" })}
                  items={[
                    { value: "all", label: "Restore the entire table", description: "The table's local and global secondary indexes are restored too." },
                    { value: "none", label: "Restore the table without secondary indexes", description: "Faster and cheaper when you don't need the indexes." },
                  ]}
                />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Read/write capacity settings</Header>}>
            <SpaceBetween size="l">
              <RadioGroup
                value={f.capacity}
                onChange={({ detail }) => setF({ ...f, capacity: detail.value as RestoreForm["capacity"] })}
                items={[
                  { value: "same", label: "Same capacity mode as the source table" },
                  { value: "PAY_PER_REQUEST", label: "On-demand" },
                  { value: "PROVISIONED", label: "Provisioned" },
                ]}
              />
              {f.capacity === "PROVISIONED" && (
                <SpaceBetween direction="horizontal" size="l">
                  <FormField label="Read capacity units">
                    <Input type="number" value={f.read} onChange={({ detail }) => setF({ ...f, read: detail.value })} />
                  </FormField>
                  <FormField label="Write capacity units">
                    <Input type="number" value={f.write} onChange={({ detail }) => setF({ ...f, write: detail.value })} />
                  </FormField>
                </SpaceBetween>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Encryption at rest</Header>}>
            <SpaceBetween size="l">
              <Checkbox checked={f.sameEncryption} onChange={({ detail }) => setF({ ...f, sameEncryption: detail.checked })}>
                Use the same encryption settings as the source table
              </Checkbox>
              {!f.sameEncryption && <EncryptionFields value={f.encryption} onChange={(encryption) => setF({ ...f, encryption })} />}
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
