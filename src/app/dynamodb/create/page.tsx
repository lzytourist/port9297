"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tiles from "@cloudscape-design/components/tiles";
import {
  capacityFormError,
  CapacityFields,
  defaultDimension,
  dimensionValue,
  EncryptionFields,
  encryptionFormError,
  IndexFields,
  indexFormError,
  indexValue,
  KeyInput,
  keyError,
  keyLabel,
  newIndexForm,
  type CapacityForm,
  type EncryptionForm,
  type IndexForm,
} from "@/components/dynamodb";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { PROJECTIONS, TABLE_CLASSES, tableNameError, tagsError, type KeyAttribute, type TableClass } from "@/lib/dynamodb";

interface IndexRow extends IndexForm {
  type: "Global" | "Local";
}

const DEFAULTS: { setting: string; value: string; editable: string }[] = [
  { setting: "Table class", value: "DynamoDB Standard", editable: "Yes" },
  { setting: "Capacity mode", value: "On-demand", editable: "Yes" },
  { setting: "Local secondary indexes", value: "-", editable: "No" },
  { setting: "Global secondary indexes", value: "-", editable: "Yes" },
  { setting: "Encryption key management", value: "Owned by Amazon DynamoDB", editable: "Yes" },
  { setting: "Deletion protection", value: "Off", editable: "Yes" },
  { setting: "Tags", value: "-", editable: "Yes" },
];

export default function CreateTablePage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
    { text: "Create table", href: "/dynamodb/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [partitionKey, setPartitionKey] = useState<KeyAttribute>({ name: "", type: "S" });
  const [sortKey, setSortKey] = useState<KeyAttribute>({ name: "", type: "S" });
  const [custom, setCustom] = useState(false);
  const [tableClass, setTableClass] = useState<TableClass>("STANDARD");
  const [capacity, setCapacity] = useState<CapacityForm>({ mode: "PAY_PER_REQUEST", read: defaultDimension(), write: defaultDimension() });
  const [indexes, setIndexes] = useState<IndexRow[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<IndexRow[]>([]);
  const [indexModal, setIndexModal] = useState<"Global" | "Local" | null>(null);
  const [encryption, setEncryption] = useState<EncryptionForm>({ type: "OWNED", keyArn: "" });
  const [protection, setProtection] = useState(false);
  const [tags, setTags] = useState<{ key: string; value: string }[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const problem =
    tableNameError(name) ??
    keyError(partitionKey, "Partition key") ??
    keyError(sortKey, "Sort key", true) ??
    (sortKey.name && sortKey.name === partitionKey.name ? "The sort key needs a different name from the partition key." : null) ??
    (custom ? capacityFormError(capacity) ?? encryptionFormError(encryption) : null) ??
    (custom && indexes.some((i) => i.type === "Local") && !sortKey.name ? "Local secondary indexes need a table with a sort key." : null) ??
    tagsError(tags);

  async function create() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const body = {
      name,
      partitionKey,
      sortKey: sortKey.name ? sortKey : undefined,
      tags,
      ...(custom
        ? {
            tableClass,
            billingMode: capacity.mode,
            read: dimensionValue(capacity.read),
            write: dimensionValue(capacity.write),
            globalIndexes: indexes.filter((i) => i.type === "Global").map(indexValue),
            localIndexes: indexes.filter((i) => i.type === "Local").map(indexValue),
            encryption,
            deletionProtection: protection,
          }
        : {}),
    };
    const done = await run(
      () => api("/api/dynamodb/tables", { method: "POST", body: JSON.stringify(body) }),
      `The ${name} table was created successfully.`,
      { successPath: "/dynamodb", inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/dynamodb/tables");
      router.push("/dynamodb");
    } else setError(done.error);
  }

  return (
    <ContentLayout header={<Header variant="h1">Create table</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/dynamodb")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create table
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2" description="DynamoDB is a schemaless database that requires only a table name and a primary key when you create the table.">Table details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Table name" description="This will be used to identify your table." constraintText="Between 3 and 255 characters, containing only letters, numbers, underscores (_), hyphens (-), and periods (.).">
                <Input value={name} placeholder="Enter a table name" onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <KeyInput
                label="Partition key"
                description="The partition key is part of the table's primary key. It is a hash value that is used to retrieve items from your table and allocate data across hosts for scalability and availability."
                value={partitionKey}
                onChange={setPartitionKey}
                placeholder="Enter the partition key name"
              />
              <KeyInput
                label="Sort key"
                optional
                description="You can use a sort key as the second part of a table's primary key. The sort key allows you to sort or search among all items sharing the same partition key."
                value={sortKey}
                onChange={setSortKey}
                placeholder="Enter the sort key name"
              />
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2">Table settings</Header>}>
            <Tiles
              value={custom ? "custom" : "default"}
              onChange={({ detail }) => setCustom(detail.value === "custom")}
              items={[
                { value: "default", label: "Default settings", description: "The fastest way to create your table. You can modify most of these settings after your table has been created." },
                { value: "custom", label: "Customize settings", description: "Use these advanced features to make DynamoDB work better for your needs." },
              ]}
            />
          </Container>

          {!custom && (
            <Table
              header={<Header variant="h2" description="These are the default settings for your new table. You can change some of these settings after creating the table.">Default table settings</Header>}
              items={DEFAULTS}
              columnDefinitions={[
                { id: "setting", header: "Setting", cell: (r) => r.setting },
                { id: "value", header: "Value", cell: (r) => r.value },
                { id: "editable", header: "Editable after creation", cell: (r) => r.editable },
              ]}
            />
          )}

          {custom && (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Table class</Header>}>
                <RadioGroup
                  value={tableClass}
                  onChange={({ detail }) => setTableClass(detail.value as TableClass)}
                  items={TABLE_CLASSES.map((c) => ({
                    ...c,
                    description:
                      c.value === "STANDARD"
                        ? "The default general-purpose table class. Recommended for the vast majority of tables that store frequently accessed data, with throughput (reads and writes) as the dominant table cost."
                        : "Recommended for tables that store infrequently accessed data, with storage as the dominant table cost.",
                  }))}
                />
              </Container>
              <Container header={<Header variant="h2">Read/write capacity settings</Header>}>
                <CapacityFields value={capacity} onChange={setCapacity} />
              </Container>
              <Table
                header={
                  <Header
                    variant="h2"
                    counter={`(${indexes.length})`}
                    description="Secondary indexes allow you to query on attributes other than the table's primary key."
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button disabled={!selectedIndex.length} onClick={() => setIndexes(indexes.filter((i) => i !== selectedIndex[0]))}>
                          Delete
                        </Button>
                        <Button disabled={!sortKey.name} onClick={() => setIndexModal("Local")}>
                          Create local index
                        </Button>
                        <Button onClick={() => setIndexModal("Global")}>Create global index</Button>
                      </SpaceBetween>
                    }
                  >
                    Secondary indexes
                  </Header>
                }
                selectionType="single"
                selectedItems={selectedIndex}
                onSelectionChange={({ detail }) => setSelectedIndex(detail.selectedItems)}
                items={indexes}
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (i) => i.name },
                  { id: "type", header: "Type", cell: (i) => i.type },
                  { id: "pk", header: "Partition key", cell: (i) => (i.type === "Local" ? keyLabel(partitionKey) : keyLabel(i.partitionKey)) },
                  { id: "sk", header: "Sort key", cell: (i) => (i.sortKey.name ? keyLabel(i.sortKey) : "-") },
                  { id: "projection", header: "Projected attributes", cell: (i) => (i.projection === "INCLUDE" ? i.nonKeyAttributes.join(", ") : PROJECTIONS.find((p) => p.value === i.projection)?.label) },
                ]}
                empty={<Box textAlign="center" color="inherit">No secondary indexes</Box>}
              />
              <Container header={<Header variant="h2" description="All user data stored in DynamoDB is fully encrypted at rest.">Encryption at rest</Header>}>
                <EncryptionFields value={encryption} onChange={setEncryption} />
              </Container>
              <Container header={<Header variant="h2" description="Protects the table from being deleted unintentionally. While this setting is on, you can't delete the table.">Deletion protection</Header>}>
                <Checkbox checked={protection} onChange={({ detail }) => setProtection(detail.checked)}>
                  Turn on deletion protection
                </Checkbox>
              </Container>
            </SpaceBetween>
          )}

          <Container header={<Header variant="h2" description="Tags are pairs of keys and optional values that you can assign to AWS resources.">Tags</Header>}>
            <S3TagsEditor tags={tags} onChange={setTags} max={50} />
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
      {indexModal && (
        <IndexModal
          type={indexModal}
          tablePartitionKey={partitionKey}
          taken={indexes.map((i) => i.name)}
          onDismiss={() => setIndexModal(null)}
          onCreate={(f) => {
            setIndexes([...indexes, { ...f, type: indexModal }]);
            setIndexModal(null);
          }}
        />
      )}
    </ContentLayout>
  );
}

function IndexModal(props: { type: "Global" | "Local"; tablePartitionKey: KeyAttribute; taken: string[]; onDismiss: () => void; onCreate: (f: IndexForm) => void }) {
  const [form, setForm] = useState(newIndexForm);
  const [touched, setTouched] = useState(false);
  const local = props.type === "Local";
  const problem = indexFormError(form, local) ?? (props.taken.includes(form.name) ? "Another index already has this name." : null);
  return (
    <Modal
      visible
      size="large"
      header={local ? "Create local index" : "Create global index"}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setTouched(true);
                if (!problem) props.onCreate(form);
              }}
            >
              Create index
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <IndexFields value={form} onChange={setForm} local={local} tablePartitionKey={props.tablePartitionKey} />
        {touched && problem && <Box color="text-status-error">{problem}</Box>}
      </SpaceBetween>
    </Modal>
  );
}
