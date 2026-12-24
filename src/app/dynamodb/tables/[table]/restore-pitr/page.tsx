"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import DatePicker from "@cloudscape-design/components/date-picker";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import TimeInput from "@cloudscape-design/components/time-input";
import { tableCrumbs, tableHref, useTableSettings } from "@/components/dynamodb";
import { RestorePage } from "@/components/dynamodb-restore";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

export default function RestorePitrPage() {
  const { table } = useParams<{ table: string }>();
  useBreadcrumbs(tableCrumbs(table, { text: "Restore to point in time", href: "#" }));
  const { data: settings } = useTableSettings(table);
  const [latest, setLatest] = useState(true);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState(() => new Date().toISOString().slice(11, 19));
  const at = `${date}T${time}Z`;
  const pitr = settings?.pitr;
  const outside = !latest && pitr?.earliest && pitr.latest && (at < pitr.earliest.slice(0, 19) + "Z" || at > pitr.latest.slice(0, 19) + "Z");
  return (
    <RestorePage
      title="Restore table to point in time"
      back={tableHref(table, "backups")}
      sourceError={
        pitr && pitr.status !== "ENABLED"
          ? "Point-in-time recovery is off for this table."
          : !latest && Number.isNaN(Date.parse(at))
            ? "Enter a valid date and time."
            : outside
              ? "Choose a time within the recovery period."
              : null
      }
      submit={(restore) =>
        api("/api/dynamodb/backups", { method: "POST", body: JSON.stringify({ action: "restorePointInTime", source: table, time: latest ? null : at, restore }) })
      }
    >
      <Container header={<Header variant="h2">Restore date and time</Header>}>
        <SpaceBetween size="l">
          <Field label="Source table">{table}</Field>
          <Field label="Recovery period">{pitr?.earliest ? `${formatDate(pitr.earliest)} to ${formatDate(pitr.latest)}` : "-"}</Field>
          <RadioGroup
            value={latest ? "latest" : "specify"}
            onChange={({ detail }) => setLatest(detail.value === "latest")}
            items={[
              { value: "latest", label: "Latest restorable time", description: "Restore the table as it was about five minutes ago, the latest point available." },
              { value: "specify", label: "Specify date and time", description: "Times are in UTC." },
            ]}
          />
          {!latest && (
            <FormField label="Date and time (UTC)">
              <SpaceBetween direction="horizontal" size="xs">
                <DatePicker value={date} onChange={({ detail }) => setDate(detail.value)} placeholder="YYYY/MM/DD" ariaLabel="Restore date" />
                <TimeInput value={time} onChange={({ detail }) => setTime(detail.value)} format="hh:mm:ss" ariaLabel="Restore time" />
              </SpaceBetween>
            </FormField>
          )}
        </SpaceBetween>
      </Container>
    </RestorePage>
  );
}
