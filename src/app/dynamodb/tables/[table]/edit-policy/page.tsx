"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import CodeEditor from "@/components/CodeEditor";
import { TableEditPage } from "@/components/dynamodb";

const template = (arn: string) =>
  JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [{ Sid: "Statement1", Effect: "Allow", Principal: { AWS: "arn:aws:iam::111122223333:root" }, Action: ["dynamodb:GetItem"], Resource: arn }],
    },
    null,
    2,
  );

function policyError(text: string): string | null {
  try {
    const p = JSON.parse(text);
    if (!p || typeof p !== "object" || Array.isArray(p)) return "The policy must be a JSON object.";
    if (!Array.isArray(p.Statement) && typeof p.Statement !== "object") return "The policy needs a Statement.";
    return null;
  } catch (e) {
    return `The policy isn't valid JSON: ${(e as Error).message}`;
  }
}

export default function EditPolicyPage() {
  return (
    <TableEditPage<string>
      title="Resource-based policy for table"
      setting="policy"
      tab="permissions"
      initial={({ table, settings }) => (settings.policy ? JSON.stringify(JSON.parse(settings.policy), null, 2) : template(table.arn))}
      render={(text, set) => (
        <Container header={<Header variant="h2" description="Write the policy in JSON. It controls which principals can act on this table.">Policy</Header>}>
          <FormField label="Policy document" errorText={policyError(text)}>
            <CodeEditor ariaLabel="Policy document" value={text} onChange={set} rows={18} />
          </FormField>
        </Container>
      )}
      error={policyError}
      success="The resource-based policy was saved."
    />
  );
}
