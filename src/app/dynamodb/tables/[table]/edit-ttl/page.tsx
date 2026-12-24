"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import DatePicker from "@cloudscape-design/components/date-picker";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import TimeInput from "@cloudscape-design/components/time-input";
import { TableEditPage } from "@/components/dynamodb";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import type { Item } from "@/lib/dynamodb";

/** "Preview": shows items whose TTL attribute would have expired by the chosen time. */
function Preview({ table, attribute }: { table: string; attribute: string }) {
  const run = useAction();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("00:00:00");
  const [result, setResult] = useState<{ expired: number; total: number } | null>(null);
  return (
    <ExpandableSection headerText="Preview" headerDescription="Simulate a date and time to see which items would have expired by then.">
      <SpaceBetween size="m">
        <SpaceBetween direction="horizontal" size="xs">
          <DatePicker value={date} onChange={({ detail }) => setDate(detail.value)} placeholder="YYYY/MM/DD" ariaLabel="Simulated date" />
          <TimeInput value={time} onChange={({ detail }) => setTime(detail.value)} format="hh:mm:ss" ariaLabel="Simulated time" />
          <Button
            disabled={!attribute}
            onClick={async () => {
              const epoch = Math.floor(Date.parse(`${date}T${time}Z`) / 1000);
              const done = await run(
                () =>
                  api<{ items: Item[]; count: number; scannedCount: number }>(`/api/dynamodb/tables/${table}/items/explore`, {
                    method: "POST",
                    body: JSON.stringify({ mode: "scan", limit: 1000, filters: [{ attribute, type: "N", condition: "<=", value: String(epoch) }] }),
                  }),
                undefined,
              );
              if (done.ok) setResult({ expired: done.value.count, total: done.value.scannedCount });
            }}
          >
            Run preview
          </Button>
        </SpaceBetween>
        {result && (
          <Box>
            {result.expired} of the first {result.total} items have a {attribute} value at or before that time, so they would have expired. Items without a
            numeric {attribute} never expire.
          </Box>
        )}
      </SpaceBetween>
    </ExpandableSection>
  );
}

export default function EditTtlPage() {
  return (
    <TableEditPage<string>
      title="Turn on Time to Live (TTL)"
      setting="ttl"
      tab="settings"
      saveLabel="Turn on TTL"
      initial={({ settings }) => settings.ttl.attribute ?? ""}
      render={(attribute, set, { table }) => (
        <Container header={<Header variant="h2">TTL settings</Header>}>
          <SpaceBetween size="l">
            <FormField
              label="TTL attribute name"
              description="The name of the attribute that holds each item's expiration time, as a Unix epoch time in seconds. The name is case sensitive."
            >
              <Input value={attribute} placeholder="Enter the attribute name" onChange={({ detail }) => set(detail.value)} />
            </FormField>
            <Preview table={table.name} attribute={attribute} />
          </SpaceBetween>
        </Container>
      )}
      error={(a) => (!a ? "Enter the TTL attribute name." : null)}
      value={(attribute) => ({ enabled: true, attribute })}
      success="Time to Live is being turned on. It can take up to an hour to apply to all items."
    />
  );
}
