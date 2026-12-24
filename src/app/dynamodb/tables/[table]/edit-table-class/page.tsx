"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import { TableEditPage } from "@/components/dynamodb";
import { TABLE_CLASSES, type TableClass } from "@/lib/dynamodb";

export default function EditTableClassPage() {
  return (
    <TableEditPage<TableClass>
      title="Edit table class"
      setting="tableClass"
      tab="settings"
      initial={({ table }) => table.tableClass}
      render={(v, set) => (
        <Container header={<Header variant="h2" description="You can change the table class at most twice in 30 days. The change happens in the background.">Table class</Header>}>
          <RadioGroup value={v} onChange={({ detail }) => set(detail.value as TableClass)} items={TABLE_CLASSES} />
        </Container>
      )}
      error={(v, { table }) => (v === table.tableClass ? "Choose a different table class." : null)}
      success="The table class is being updated."
    />
  );
}
