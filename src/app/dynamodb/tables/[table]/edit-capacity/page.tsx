"use client";

import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { CapacityFields, capacityFormError, defaultDimension, dimensionValue, TableEditPage, type CapacityForm, type DimensionForm } from "@/components/dynamodb";
import type { AutoScaling } from "@/lib/dynamodb";

type Form = CapacityForm & { sameForIndexes: boolean };

const dimensionOf = (units: number | undefined, a: AutoScaling | undefined): DimensionForm =>
  a ? { autoScaling: true, units: String(units ?? a.min), min: String(a.min), max: String(a.max), target: String(a.target) } : { ...defaultDimension(units ?? 5), autoScaling: units === undefined };

export default function EditCapacityPage() {
  return (
    <TableEditPage<Form>
      title="Edit read/write capacity"
      setting="capacity"
      tab="settings"
      initial={({ table, settings }) => ({
        mode: table.billingMode,
        read: dimensionOf(table.readCapacity, settings.autoScaling.read),
        write: dimensionOf(table.writeCapacity, settings.autoScaling.write),
        sameForIndexes: true,
      })}
      render={(f, set, { table }) => (
        <Container header={<Header variant="h2">Read/write capacity settings</Header>}>
          <CapacityFields value={f} onChange={(c) => set({ ...f, ...c })}>
            {table.indexes.some((i) => i.type === "GSI") && (
              <Checkbox checked={f.sameForIndexes} onChange={({ detail }) => set({ ...f, sameForIndexes: detail.checked })}>
                Use the same read/write capacity settings for all global secondary indexes
              </Checkbox>
            )}
          </CapacityFields>
        </Container>
      )}
      error={capacityFormError}
      value={(f) => ({ billingMode: f.mode, read: dimensionValue(f.read), write: dimensionValue(f.write), sameForIndexes: f.sameForIndexes })}
      success="The read/write capacity settings were updated successfully."
    />
  );
}
