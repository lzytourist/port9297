"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import DatePicker from "@cloudscape-design/components/date-picker";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import TimeInput from "@cloudscape-design/components/time-input";
import { useTableSettings } from "@/components/dynamodb";
import { S3Location, s3LocationError } from "@/components/dynamodb-s3";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import type { TableSummary } from "@/lib/dynamodb";

/** An ISO time to the second, `offsetMs` from now. */
const isoSeconds = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().slice(0, 19) + "Z";

function DateTime({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  return (
    <FormField label={label} description="UTC">
      <SpaceBetween direction="horizontal" size="xs">
        <DatePicker value={value.slice(0, 10)} onChange={({ detail }) => onChange(`${detail.value}T${value.slice(11, 19)}Z`)} placeholder="YYYY/MM/DD" ariaLabel={`${label} date`} />
        <TimeInput value={value.slice(11, 19)} onChange={({ detail }) => onChange(`${value.slice(0, 10)}T${detail.value}Z`)} format="hh:mm:ss" ariaLabel={`${label} time`} />
      </SpaceBetween>
    </FormField>
  );
}

export default function ExportPage() {
  return (
    <Suspense>
      <ExportForm />
    </Suspense>
  );
}

function ExportForm() {
  const preset = useSearchParams().get("table");
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Exports to S3", href: "/dynamodb/exports" },
    { text: "Export table to Amazon S3", href: "#" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data } = useApi<{ tables: TableSummary[] }>("/api/dynamodb/tables");
  const [table, setTable] = useState(preset ?? "");
  const { data: settings } = useTableSettings(table || null);
  const [destination, setDestination] = useState("");
  const [type, setType] = useState<"FULL_EXPORT" | "INCREMENTAL_EXPORT">("FULL_EXPORT");
  const [current, setCurrent] = useState(true);
  const [exportTime, setExportTime] = useState(() => isoSeconds());
  const [from, setFrom] = useState(() => isoSeconds(-3600_000));
  const [to, setTo] = useState(() => isoSeconds());
  const [viewType, setViewType] = useState<"NEW_AND_OLD_IMAGES" | "NEW_IMAGE">("NEW_AND_OLD_IMAGES");
  const [format, setFormat] = useState<"DYNAMODB_JSON" | "ION">("DYNAMODB_JSON");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const pitrOff = settings && settings.pitr.status !== "ENABLED";
  const minutes = (Date.parse(to) - Date.parse(from)) / 60000;
  const problem =
    (!table ? "Choose a source table." : null) ??
    (pitrOff ? "Turn on point-in-time recovery for the table first." : null) ??
    s3LocationError(destination) ??
    (type === "INCREMENTAL_EXPORT" && !(minutes >= 15 && minutes <= 1440) ? "The export period must be from 15 minutes to 24 hours." : null);
  const back = "/dynamodb/exports";
  return (
    <ContentLayout header={<Header variant="h1">Export table to Amazon S3</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const body = { table, destination, type, exportTime: current ? null : exportTime, from, to, viewType, format };
                const done = await run(() => api("/api/dynamodb/exports", { method: "POST", body: JSON.stringify(body) }), `The export of "${table}" has started.`, {
                  successPath: back,
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await invalidate("/api/dynamodb/exports");
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Export
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Source and destination</Header>}>
            <SpaceBetween size="l">
              <FormField label="Source table">
                <Select
                  placeholder="Choose a table"
                  filteringType="auto"
                  selectedOption={table ? { value: table, label: table } : null}
                  options={(data?.tables ?? []).map((t) => ({ value: t.name, label: t.name }))}
                  onChange={({ detail }) => setTable(detail.selectedOption.value!)}
                />
              </FormField>
              {pitrOff && <Alert type="warning">Exports read from point-in-time recovery backups. Turn on point-in-time recovery on the table&apos;s Backups tab first.</Alert>}
              <S3Location label="Destination S3 bucket" value={destination} onChange={setDestination} />
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Export settings</Header>}>
            <SpaceBetween size="l">
              <Tiles
                value={type}
                onChange={({ detail }) => setType(detail.value as typeof type)}
                items={[
                  { value: "FULL_EXPORT", label: "Full export", description: "Export the whole table, as it was at one point in time." },
                  { value: "INCREMENTAL_EXPORT", label: "Incremental export", description: "Export only the items that changed during a period." },
                ]}
              />
              {type === "FULL_EXPORT" ? (
                <SpaceBetween size="m">
                  <RadioGroup
                    value={current ? "current" : "specific"}
                    onChange={({ detail }) => setCurrent(detail.value === "current")}
                    items={[
                      { value: "current", label: "Current time" },
                      { value: "specific", label: "Export from a specific point in time" },
                    ]}
                  />
                  {!current && <DateTime label="Point in time" value={exportTime} onChange={setExportTime} />}
                </SpaceBetween>
              ) : (
                <SpaceBetween size="m">
                  <DateTime label="Export period start" value={from} onChange={setFrom} />
                  <DateTime label="Export period end" value={to} onChange={setTo} />
                  <FormField label="Export view type">
                    <RadioGroup
                      value={viewType}
                      onChange={({ detail }) => setViewType(detail.value as typeof viewType)}
                      items={[
                        { value: "NEW_AND_OLD_IMAGES", label: "New and old images" },
                        { value: "NEW_IMAGE", label: "New images only" },
                      ]}
                    />
                  </FormField>
                </SpaceBetween>
              )}
              <FormField label="Exported file format">
                <RadioGroup
                  value={format}
                  onChange={({ detail }) => setFormat(detail.value as typeof format)}
                  items={[
                    { value: "DYNAMODB_JSON", label: "DynamoDB JSON" },
                    { value: "ION", label: "Amazon Ion" },
                  ]}
                />
              </FormField>
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
