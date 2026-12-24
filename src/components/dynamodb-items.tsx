"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Toggle from "@cloudscape-design/components/toggle";
import CodeEditor from "@/components/CodeEditor";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  ATTRIBUTE_TYPES,
  fromFormAttribute,
  formToItem,
  itemError,
  itemToForm,
  itemToPlain,
  newFormAttribute,
  plainToItem,
  type AttributeType,
  type FormAttribute,
  type Item,
  type KeyAttribute,
  type TableSummary,
} from "@/lib/dynamodb";

export const exploreHref = (table: string) => `/dynamodb/explore?table=${encodeURIComponent(table)}`;

const typeLabel = (t: AttributeType) => ATTRIBUTE_TYPES.find((x) => x.value === t)!.label;

// ---------- Form view ----------

function ValueEditor({ attr, onChange, disabled }: { attr: FormAttribute; onChange: (a: FormAttribute) => void; disabled?: boolean }) {
  switch (attr.type) {
    case "S":
    case "N":
    case "B":
      return (
        <Input
          value={attr.text}
          ariaLabel={`Value of ${attr.name || "element"}`}
          placeholder={attr.type === "B" ? "Base64-encoded value" : attr.type === "N" ? "Enter a number" : "Enter a value"}
          inputMode={attr.type === "N" ? "decimal" : undefined}
          onChange={({ detail }) => onChange({ ...attr, text: detail.value })}
          disabled={disabled}
        />
      );
    case "BOOL":
      return (
        <Select
          ariaLabel={`Value of ${attr.name || "element"}`}
          selectedOption={{ value: String(attr.bool), label: String(attr.bool) }}
          options={[
            { value: "true", label: "true" },
            { value: "false", label: "false" },
          ]}
          onChange={({ detail }) => onChange({ ...attr, bool: detail.selectedOption.value === "true" })}
        />
      );
    case "NULL":
      return <Box color="text-body-secondary">null</Box>;
    case "SS":
    case "NS":
    case "BS":
      return (
        <Textarea
          rows={Math.max(2, attr.items.length)}
          ariaLabel={`Values of ${attr.name || "element"}`}
          placeholder="One value per line"
          value={attr.items.join("\n")}
          onChange={({ detail }) => onChange({ ...attr, items: detail.value.split("\n") })}
        />
      );
    default:
      return <Box color="text-body-secondary">{attr.type === "L" ? `${attr.children.length} elements` : `${attr.children.length} attributes`}</Box>;
  }
}

function AddAttribute({ label, onAdd }: { label: string; onAdd: (t: AttributeType) => void }) {
  return (
    <ButtonDropdown items={ATTRIBUTE_TYPES.map((t) => ({ id: t.value, text: t.label }))} onItemClick={({ detail }) => onAdd(detail.id as AttributeType)}>
      {label}
    </ButtonDropdown>
  );
}

/** Rows of attributes (named, for an item or map) or elements (unnamed, for a list), nested for L and M. */
function AttributeRows(props: { attrs: FormAttribute[]; onChange: (a: FormAttribute[]) => void; named: boolean; keys?: KeyAttribute[]; depth: number }) {
  const set = (i: number, a: FormAttribute) => props.onChange(props.attrs.map((x, j) => (j === i ? a : x)));
  return (
    <SpaceBetween size="xs">
      {props.attrs.map((a, i) => {
        const isKey = props.depth === 0 && Boolean(props.keys?.some((k) => k.name === a.name));
        const nested = a.type === "L" || a.type === "M";
        return (
          <div key={i} style={{ marginLeft: props.depth * 24 }}>
            <SpaceBetween size="xs">
              <Grid gridDefinition={[{ colspan: 3 }, { colspan: 6 }, { colspan: 2 }, { colspan: 1 }]}>
                {props.named ? (
                  <Input value={a.name} readOnly={isKey} ariaLabel="Attribute name" placeholder="Attribute name" onChange={({ detail }) => set(i, { ...a, name: detail.value })} />
                ) : (
                  <Box color="text-body-secondary" padding={{ top: "xxs" }}>
                    {i}
                  </Box>
                )}
                <ValueEditor attr={a} onChange={(x) => set(i, x)} />
                <Box padding={{ top: "xxs" }}>
                  {typeLabel(a.type)}
                  {isKey && (
                    <Box variant="small" display="block" color="text-body-secondary">
                      {props.keys![0].name === a.name ? "Partition key" : "Sort key"}
                    </Box>
                  )}
                </Box>
                {!isKey && <Button iconName="remove" variant="icon" ariaLabel={`Remove ${a.name || `element ${i}`}`} onClick={() => props.onChange(props.attrs.filter((_, j) => j !== i))} />}
              </Grid>
              {nested && (
                <div style={{ marginLeft: 24 }}>
                  <SpaceBetween size="xs">
                    <AttributeRows attrs={a.children} onChange={(children) => set(i, { ...a, children })} named={a.type === "M"} depth={props.depth + 1} />
                    <AddAttribute label={a.type === "M" ? "Insert a field" : "Insert an element"} onAdd={(t) => set(i, { ...a, children: [...a.children, newFormAttribute(t)] })} />
                  </SpaceBetween>
                </div>
              )}
            </SpaceBetween>
          </div>
        );
      })}
    </SpaceBetween>
  );
}

// ---------- The page ----------

const keysOf = (t: TableSummary) => [t.partitionKey!, ...(t.sortKey ? [t.sortKey] : [])];

/** The item as written so far, without validation, for switching to the JSON view. */
const looseItem = (attrs: FormAttribute[]): Item => Object.fromEntries(attrs.filter((a) => a.name).map((a) => [a.name, fromFormAttribute(a)])) as Item;

function emptyItem(table: TableSummary): FormAttribute[] {
  return keysOf(table).map((k) => newFormAttribute(k.type, k.name));
}

/**
 * "Create item" and "Edit item": a Form view of attribute rows and a JSON view, with
 * "View DynamoDB JSON" to switch between plain JSON and typed DynamoDB JSON.
 */
export function ItemEditorPage({ table, mode, original }: { table: TableSummary; mode: "create" | "edit"; original?: Item }) {
  const router = useRouter();
  const run = useAction();
  const keys = keysOf(table);
  const [view, setView] = useState<"form" | "json">("form");
  const [attrs, setAttrs] = useState<FormAttribute[]>(() => (original ? sortKeysFirst(itemToForm(original), keys) : emptyItem(table)));
  const [ddbJson, setDdbJson] = useState(true);
  const [text, setText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = exploreHref(table.name);

  const toText = (item: Item, typed: boolean) => JSON.stringify(typed ? item : itemToPlain(item), null, 2);
  const parseText = (value: string, typed: boolean): Item => {
    const parsed = JSON.parse(value);
    return typed ? (parsed as Item) : plainToItem(parsed);
  };

  /** The item to save, or an error. */
  function current(): { item: Item } | { error: string } {
    if (view === "form") return formToItem(attrs, keys);
    try {
      const item = parseText(text, ddbJson);
      const problem = itemError(item, keys);
      return problem ? { error: problem } : { item };
    } catch (e) {
      return { error: `The JSON isn't valid: ${(e as Error).message}` };
    }
  }
  const result = current();
  const problem = "error" in result ? result.error : null;

  function switchView(next: "form" | "json") {
    if (next === view) return;
    if (next === "json") {
      setText(toText(looseItem(attrs), ddbJson));
      setJsonError(null);
      setView("json");
      return;
    }
    try {
      setAttrs(sortKeysFirst(itemToForm(parseText(text, ddbJson)), keys));
      setView("form");
    } catch (e) {
      setJsonError(`Fix the JSON before switching to the form: ${(e as Error).message}`);
    }
  }

  function toggleDdb(typed: boolean) {
    try {
      setText(toText(parseText(text, ddbJson), typed));
      setDdbJson(typed);
      setJsonError(null);
    } catch (e) {
      setJsonError(`Fix the JSON first: ${(e as Error).message}`);
    }
  }

  async function save() {
    setTouched(true);
    if ("error" in result) return;
    setBusy(true);
    const originalKey = original ? Object.fromEntries(keys.map((k) => [k.name, original[k.name]])) : undefined;
    const done = await run(
      () =>
        api(`/api/dynamodb/tables/${table.name}/items`, {
          method: "PUT",
          body: JSON.stringify({ item: result.item, mode: mode === "edit" ? "replace" : "create", originalKey: mode === "edit" ? originalKey : undefined }),
        }),
      mode === "edit" ? "The item has been saved successfully." : "The item has been saved successfully.",
      { successPath: "/dynamodb/explore", inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate(`/api/dynamodb/tables/${table.name}`);
      router.push(back);
    } else setError(done.error);
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={`You can add, remove, or edit the attributes of an item. ${mode === "create" ? "Items need their key attributes." : ""}`}
          actions={<SegmentedControl selectedId={view} onChange={({ detail }) => switchView(detail.selectedId as "form" | "json")} label="Editor view" options={[{ id: "form", text: "Form" }, { id: "json", text: "JSON view" }]} />}
        >
          {mode === "create" ? "Create item" : "Edit item"}
        </Header>
      }
    >
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={save}>
              {mode === "create" ? "Create item" : "Save and close"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {view === "form" ? (
            <Container
              header={
                <Header variant="h2" actions={<AddAttribute label="Add new attribute" onAdd={(t) => setAttrs([...attrs, newFormAttribute(t)])} />}>
                  Attributes
                </Header>
              }
            >
              <SpaceBetween size="s">
                <Grid gridDefinition={[{ colspan: 3 }, { colspan: 6 }, { colspan: 2 }, { colspan: 1 }]}>
                  <Box variant="awsui-key-label">Attribute name</Box>
                  <Box variant="awsui-key-label">Value</Box>
                  <Box variant="awsui-key-label">Type</Box>
                  <span />
                </Grid>
                <AttributeRows attrs={attrs} onChange={setAttrs} named keys={keys} depth={0} />
              </SpaceBetween>
            </Container>
          ) : (
            <Container
              header={
                <Header variant="h2" actions={<Toggle checked={ddbJson} onChange={({ detail }) => toggleDdb(detail.checked)}>View DynamoDB JSON</Toggle>}>
                  Attributes
                </Header>
              }
            >
              <SpaceBetween size="s">
                {!ddbJson && (
                  <Alert type="info">
                    Plain JSON has no sets or binary values: sets show as lists, and text is saved as String. Turn on View DynamoDB JSON to keep exact types.
                  </Alert>
                )}
                <CodeEditor ariaLabel="Item JSON" value={text} onChange={setText} rows={20} />
                {jsonError && <Box color="text-status-error">{jsonError}</Box>}
              </SpaceBetween>
            </Container>
          )}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

function sortKeysFirst(attrs: FormAttribute[], keys: KeyAttribute[]): FormAttribute[] {
  const rank = (a: FormAttribute) => {
    const i = keys.findIndex((k) => k.name === a.name);
    return i === -1 ? keys.length : i;
  };
  return [...attrs].sort((a, b) => rank(a) - rank(b));
}

/** Downloads text as a file, for "Download results to CSV". */
export function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
