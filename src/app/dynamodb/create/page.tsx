"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { invalidate } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { attributeNameError, KEY_TYPES, tableNameError, type KeyType } from "@/lib/dynamodb";

function KeyField(props: {
  label: string;
  description: string;
  name: string;
  type: KeyType;
  placeholder: string;
  optional?: boolean;
  error?: string | null;
  onName: (name: string) => void;
  onType: (type: KeyType) => void;
}) {
  return (
    <FormField
      label={props.optional ? <>{props.label} <i>- optional</i></> : props.label}
      description={props.description}
      errorText={props.error}
    >
      <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
        <Input value={props.name} placeholder={props.placeholder} onChange={({ detail }) => props.onName(detail.value)} />
        <Select
          ariaLabel={`${props.label} type`}
          selectedOption={{ value: props.type, label: KEY_TYPES.find((t) => t.value === props.type)?.label }}
          onChange={({ detail }) => props.onType(detail.selectedOption.value as KeyType)}
          options={KEY_TYPES.map((t) => ({ value: t.value, label: t.label }))}
        />
      </Grid>
    </FormField>
  );
}

export default function CreateTablePage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
    { text: "Create table", href: "/dynamodb/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [pkName, setPkName] = useState("");
  const [pkType, setPkType] = useState<KeyType>("S");
  const [skName, setSkName] = useState("");
  const [skType, setSkType] = useState<KeyType>("S");
  const [mode, setMode] = useState("PAY_PER_REQUEST");
  const [rcu, setRcu] = useState("5");
  const [wcu, setWcu] = useState("5");
  const [touched, setTouched] = useState(false);
  const [creating, setCreating] = useState(false);

  const capacityError = (v: string) => (/^\d+$/.test(v) && +v >= 1 && +v <= 40000 ? null : "Enter 1 to 40000.");
  const errors = {
    name: tableNameError(name),
    pk: attributeNameError(pkName),
    sk: skName && skName === pkName ? "Use a different name from the partition key." : null,
    rcu: mode === "PROVISIONED" ? capacityError(rcu) : null,
    wcu: mode === "PROVISIONED" ? capacityError(wcu) : null,
  };
  const invalid = Object.values(errors).some(Boolean);

  async function create() {
    setTouched(true);
    if (invalid) return;
    setCreating(true);
    const created = await run(
      () =>
        api("/api/dynamodb/tables", {
          method: "POST",
          body: JSON.stringify({
            name,
            partitionKey: { name: pkName, type: pkType },
            sortKey: skName ? { name: skName, type: skType } : undefined,
            billingMode: mode,
            readCapacity: mode === "PROVISIONED" ? +rcu : undefined,
            writeCapacity: mode === "PROVISIONED" ? +wcu : undefined,
          }),
        }),
      `Created table "${name}".`,
      { successPath: "/dynamodb" },
    );
    setCreating(false);
    if (created.ok) {
      await invalidate("/api/dynamodb/tables");
      router.push("/dynamodb");
    }
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="DynamoDB is a NoSQL database: you only define the primary key up front.">
          Create table
        </Header>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" onClick={() => router.push("/dynamodb")}>
                Cancel
              </Button>
              <Button variant="primary" loading={creating}>
                Create table
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Table details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Table name"
                  description="This will be used to identify your table."
                  constraintText="3 to 255 characters: letters, numbers, underscores (_), hyphens (-) and dots (.)."
                  errorText={touched ? errors.name : undefined}
                >
                  <Input value={name} placeholder="Movies" autoFocus onChange={({ detail }) => setName(detail.value)} />
                </FormField>
                <KeyField
                  label="Partition key"
                  description="Part of the primary key. DynamoDB uses it to spread items across storage."
                  name={pkName}
                  type={pkType}
                  placeholder="Enter the partition key name"
                  error={touched ? errors.pk : undefined}
                  onName={setPkName}
                  onType={setPkType}
                />
                <KeyField
                  label="Sort key"
                  optional
                  description="A second part of the primary key. Items with the same partition key are sorted by it."
                  name={skName}
                  type={skType}
                  placeholder="Enter the sort key name"
                  error={touched ? errors.sk : undefined}
                  onName={setSkName}
                  onType={setSkType}
                />
              </SpaceBetween>
            </Container>
            <Container header={<Header variant="h2">Read/write capacity settings</Header>}>
              <SpaceBetween size="l">
                <FormField label="Capacity mode">
                  <Tiles
                    value={mode}
                    onChange={({ detail }) => setMode(detail.value)}
                    items={[
                      {
                        value: "PAY_PER_REQUEST",
                        label: "On-demand",
                        description: "Pay per request. Good for unpredictable or new workloads.",
                      },
                      {
                        value: "PROVISIONED",
                        label: "Provisioned",
                        description: "Set how many reads and writes per second the table handles.",
                      },
                    ]}
                  />
                </FormField>
                {mode === "PROVISIONED" && (
                  <ColumnLayout columns={2}>
                    <FormField label="Read capacity units" errorText={touched ? errors.rcu : undefined}>
                      <Input value={rcu} inputMode="numeric" onChange={({ detail }) => setRcu(detail.value)} />
                    </FormField>
                    <FormField label="Write capacity units" errorText={touched ? errors.wcu : undefined}>
                      <Input value={wcu} inputMode="numeric" onChange={({ detail }) => setWcu(detail.value)} />
                    </FormField>
                  </ColumnLayout>
                )}
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Form>
      </form>
    </ContentLayout>
  );
}
