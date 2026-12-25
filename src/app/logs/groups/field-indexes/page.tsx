"use client";

import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { GroupEditPage, putSetting } from "@/components/logs";
import { fieldIndexesError } from "@/lib/logs";

export default function FieldIndexesPage() {
  return (
    <GroupEditPage<string[]>
      title="Manage field indexes"
      description="Index fields you often filter on in Logs Insights. Indexes apply to events ingested after you save."
      tab="field-indexes"
      load="fieldIndexes"
      initial={(_, loaded) => (loaded as { fields: string[] }).fields}
      render={(fields, set) => (
        <Container header={<Header variant="h2" counter={`(${fields.length}/20)`}>Field paths</Header>}>
          <SpaceBetween size="xs">
            {fields.map((f, i) => (
              <Grid key={i} gridDefinition={[{ colspan: 8 }, { colspan: 2 }]}>
                <FormField>
                  <Input value={f} placeholder="For example: requestId or level" ariaLabel="Field path" onChange={({ detail }) => set(fields.map((x, j) => (j === i ? detail.value : x)))} />
                </FormField>
                <Button onClick={() => set(fields.filter((_, j) => j !== i))}>Remove</Button>
              </Grid>
            ))}
            <Button disabled={fields.length >= 20} onClick={() => set([...fields, ""])}>
              Add field path
            </Button>
          </SpaceBetween>
        </Container>
      )}
      error={fieldIndexesError}
      submit={(name, fields) => putSetting(name, "fieldIndexes", fields.map((f) => f.trim()))}
      success="The field indexes were saved."
    />
  );
}
