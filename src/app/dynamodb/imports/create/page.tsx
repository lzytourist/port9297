"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Wizard from "@cloudscape-design/components/wizard";
import { KeyInput, keyError, keyLabel } from "@/components/dynamodb";
import { S3Location, s3LocationError } from "@/components/dynamodb-s3";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { capacityError, tableNameError, type KeyAttribute } from "@/lib/dynamodb";

const DELIMITERS = [
  { value: ",", label: "Comma (,)" },
  { value: "\t", label: "Tab (\\t)" },
  { value: "|", label: "Pipe (|)" },
  { value: ";", label: "Semicolon (;)" },
  { value: " ", label: "Space" },
  { value: "custom", label: "Custom delimiter character" },
];
const FORMATS = { DYNAMODB_JSON: "DynamoDB JSON", ION: "Amazon Ion", CSV: "CSV" } as const;
const COMPRESSION = { NONE: "No compression", GZIP: "GZIP", ZSTD: "ZSTD" } as const;

export default function ImportPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Imports from S3", href: "/dynamodb/imports" },
    { text: "Import from S3", href: "#" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [source, setSource] = useState("");
  const [compression, setCompression] = useState<keyof typeof COMPRESSION>("NONE");
  const [format, setFormat] = useState<keyof typeof FORMATS>("DYNAMODB_JSON");
  const [customHeader, setCustomHeader] = useState(false);
  const [header, setHeader] = useState("");
  const [delimiter, setDelimiter] = useState(",");
  const [customDelimiter, setCustomDelimiter] = useState("");
  const [table, setTable] = useState("");
  const [partitionKey, setPartitionKey] = useState<KeyAttribute>({ name: "", type: "S" });
  const [sortKey, setSortKey] = useState<KeyAttribute>({ name: "", type: "S" });
  const [mode, setMode] = useState<"PAY_PER_REQUEST" | "PROVISIONED">("PAY_PER_REQUEST");
  const [read, setRead] = useState("5");
  const [write, setWrite] = useState("5");
  const [shown, setShown] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const delim = delimiter === "custom" ? customDelimiter : delimiter;

  const stepErrors = [
    s3LocationError(source) ??
      (format === "CSV" && customHeader && !header.trim() ? "Enter the header names, separated by commas." : null) ??
      (format === "CSV" && delim.length !== 1 ? "The delimiter must be one character." : null),
    tableNameError(table) ??
      keyError(partitionKey, "Partition key") ??
      keyError(sortKey, "Sort key", true) ??
      (mode === "PROVISIONED" ? capacityError(Number(read), "Read capacity units") ?? capacityError(Number(write), "Write capacity units") : null),
    null,
  ];

  async function submit() {
    setBusy(true);
    const body = {
      source,
      compression,
      format,
      csvHeader: format === "CSV" && customHeader ? header.split(",").map((h) => h.trim()) : null,
      csvDelimiter: delim,
      table,
      partitionKey,
      sortKey: sortKey.name ? sortKey : undefined,
      billingMode: mode,
      read: Number(read),
      write: Number(write),
    };
    const done = await run(() => api("/api/dynamodb/imports", { method: "POST", body: JSON.stringify(body) }), `The import into "${table}" has started.`, {
      successPath: "/dynamodb/imports",
      inlineError: true,
    });
    setBusy(false);
    if (done.ok) {
      await Promise.all([invalidate("/api/dynamodb/imports"), invalidate("/api/dynamodb/tables")]);
      router.push("/dynamodb/imports");
    } else setError(done.error);
  }

  const errorFor = (i: number) => (shown.includes(i) ? stepErrors[i] : null);
  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/dynamodb/imports")}
      onSubmit={submit}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > step && stepErrors[step]) {
          setShown([...shown, step]);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      submitButtonText="Import"
      i18nStrings={{
        stepNumberLabel: (n) => `Step ${n}`,
        collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
        navigationAriaLabel: "Steps",
        cancelButton: "Cancel",
        previousButton: "Previous",
        nextButton: "Next",
        optional: "optional",
      }}
      steps={[
        {
          title: "Import options",
          errorText: errorFor(0),
          content: (
            <Container header={<Header variant="h2">Import options</Header>}>
              <SpaceBetween size="l">
                <S3Location label="Source S3 URL" description="The bucket and prefix of the files to import." value={source} onChange={setSource} />
                <FormField label="Import file compression">
                  <RadioGroup value={compression} onChange={({ detail }) => setCompression(detail.value as typeof compression)} items={Object.entries(COMPRESSION).map(([value, label]) => ({ value, label }))} />
                </FormField>
                <FormField label="Import file format">
                  <RadioGroup value={format} onChange={({ detail }) => setFormat(detail.value as typeof format)} items={Object.entries(FORMATS).map(([value, label]) => ({ value, label }))} />
                </FormField>
                {format === "CSV" && (
                  <SpaceBetween size="l">
                    <FormField label="CSV header">
                      <RadioGroup
                        value={customHeader ? "custom" : "first"}
                        onChange={({ detail }) => setCustomHeader(detail.value === "custom")}
                        items={[
                          { value: "first", label: "Use the first line of the file as the header" },
                          { value: "custom", label: "Customize your headers" },
                        ]}
                      />
                    </FormField>
                    {customHeader && (
                      <FormField label="Header names" description="Separate the names with commas.">
                        <Input value={header} placeholder="id,name,price" onChange={({ detail }) => setHeader(detail.value)} />
                      </FormField>
                    )}
                    <FormField label="CSV delimiter character">
                      <Select selectedOption={DELIMITERS.find((d) => d.value === delimiter)!} options={DELIMITERS} onChange={({ detail }) => setDelimiter(detail.selectedOption.value!)} />
                    </FormField>
                    {delimiter === "custom" && (
                      <FormField label="Custom delimiter character">
                        <Input value={customDelimiter} onChange={({ detail }) => setCustomDelimiter(detail.value)} />
                      </FormField>
                    )}
                  </SpaceBetween>
                )}
              </SpaceBetween>
            </Container>
          ),
        },
        {
          title: "Configure table",
          errorText: errorFor(1),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" description="Imports always create a new table. The key names and types must match the imported data.">Table details</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Table name">
                    <Input value={table} placeholder="Enter a table name" onChange={({ detail }) => setTable(detail.value)} />
                  </FormField>
                  <KeyInput label="Partition key" value={partitionKey} onChange={setPartitionKey} />
                  <KeyInput label="Sort key" optional value={sortKey} onChange={setSortKey} />
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Read/write capacity settings</Header>}>
                <SpaceBetween size="l">
                  <RadioGroup
                    value={mode}
                    onChange={({ detail }) => setMode(detail.value as typeof mode)}
                    items={[
                      { value: "PAY_PER_REQUEST", label: "On-demand" },
                      { value: "PROVISIONED", label: "Provisioned" },
                    ]}
                  />
                  {mode === "PROVISIONED" && (
                    <SpaceBetween direction="horizontal" size="l">
                      <FormField label="Read capacity units">
                        <Input type="number" value={read} onChange={({ detail }) => setRead(detail.value)} />
                      </FormField>
                      <FormField label="Write capacity units">
                        <Input type="number" value={write} onChange={({ detail }) => setWrite(detail.value)} />
                      </FormField>
                    </SpaceBetween>
                  )}
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Review and import",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Import options</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Source S3 URL">{source}</Field>
                  <Field label="Import file compression">{COMPRESSION[compression]}</Field>
                  <Field label="Import file format">{FORMATS[format]}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2">Table details</Header>}>
                <ColumnLayout columns={4} variant="text-grid">
                  <Field label="Table name">{table}</Field>
                  <Field label="Partition key">{keyLabel(partitionKey)}</Field>
                  <Field label="Sort key">{sortKey.name ? keyLabel(sortKey) : "-"}</Field>
                  <Field label="Capacity mode">{mode === "PROVISIONED" ? `Provisioned (${read} read, ${write} write)` : "On-demand"}</Field>
                </ColumnLayout>
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
