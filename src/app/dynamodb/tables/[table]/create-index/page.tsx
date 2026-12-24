"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import {
  CapacityFields,
  capacityFormError,
  defaultDimension,
  dimensionValue,
  IndexFields,
  indexFormError,
  indexValue,
  newIndexForm,
  TableEditPage,
  type CapacityForm,
  type IndexForm,
} from "@/components/dynamodb";

type Form = IndexForm & { capacity: CapacityForm };

export default function CreateIndexPage() {
  return (
    <TableEditPage<Form>
      title="Create global secondary index"
      setting="createIndex"
      tab="indexes"
      saveLabel="Create index"
      initial={({ table }) => ({
        ...newIndexForm(),
        capacity: { mode: "PROVISIONED", read: { ...defaultDimension(table.readCapacity ?? 5), autoScaling: false }, write: { ...defaultDimension(table.writeCapacity ?? 5), autoScaling: false } },
      })}
      render={(f, set, { table }) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="You can query an index by its partition key, and optionally its sort key.">Index details</Header>}>
            <IndexFields value={f} onChange={(i) => set({ ...f, ...i })} />
          </Container>
          {table.billingMode === "PROVISIONED" && (
            <Container header={<Header variant="h2" description="A global index has its own provisioned capacity.">Index capacity</Header>}>
              {/* The capacity mode follows the table's: only the units are chosen here. */}
              <CapacityFields value={f.capacity} onChange={(capacity) => set({ ...f, capacity: { ...capacity, mode: "PROVISIONED" } })} />
            </Container>
          )}
        </SpaceBetween>
      )}
      error={(f, { table }) =>
        indexFormError(f, false) ??
        (table.indexes.some((i) => i.name === f.name) ? "The table already has an index with this name." : null) ??
        (table.billingMode === "PROVISIONED" ? capacityFormError(f.capacity) : null)
      }
      value={(f) => ({ ...indexValue(f), read: dimensionValue(f.capacity.read), write: dimensionValue(f.capacity.write) })}
      success="The index is being created. It can take a while to fill in, depending on the table's size."
    />
  );
}
