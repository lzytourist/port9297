"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import PropertyFilter from "@cloudscape-design/components/property-filter";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { DeleteParametersModal, parameterCrumbs } from "@/components/ssm";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DEFAULT_TIERS, parameterHref, type ParameterStoreSettings, type ParameterSummary, type PublicParameter } from "@/lib/ssm";

export default function ParameterStorePage() {
  return (
    <Suspense>
      <ParameterStore />
    </Suspense>
  );
}

function ParameterStore() {
  useBreadcrumbs(parameterCrumbs());
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") ?? "mine");
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Store configuration data and secrets as parameters that your code and AWS services read.">
        Parameter Store
      </Header>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "mine", label: "My parameters", content: <MyParameters /> },
          { id: "public", label: "Public parameters", content: <PublicParameters /> },
          { id: "settings", label: "Settings", content: <Settings /> },
        ]}
      />
    </SpaceBetween>
  );
}

const FILTERING_PROPERTIES = [
  { key: "name", propertyLabel: "Name", groupValuesLabel: "Name values", operators: [":", "=", "^"] },
  { key: "tier", propertyLabel: "Tier", groupValuesLabel: "Tier values", operators: ["="] },
  { key: "type", propertyLabel: "Type", groupValuesLabel: "Type values", operators: ["="] },
  { key: "keyId", propertyLabel: "KMS key ID", groupValuesLabel: "KMS key ID values", operators: ["=", ":"] },
  { key: "dataType", propertyLabel: "Data type", groupValuesLabel: "Data type values", operators: ["="] },
  { key: "description", propertyLabel: "Description", groupValuesLabel: "Description values", operators: [":"] },
];

function MyParameters() {
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ parameters: ParameterSummary[] }>("/api/ssm/parameters");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, propertyFilterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.parameters ?? [], {
    propertyFiltering: {
      filteringProperties: FILTERING_PROPERTIES as never,
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No parameters</b>
            <Box color="inherit">You don&apos;t have any parameters in this Region.</Box>
            <Button onClick={() => router.push("/ssm/create")}>Create parameter</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No parameters match</b></Box>,
    },
    pagination: { pageSize: 50 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "name", keepSelection: true },
  });
  const selected = collectionProps.selectedItems ?? [];
  const one = selected.length === 1 ? selected[0] : null;
  return (
    <>
      <Table
        {...collectionProps}
        selectionType="multi"
        trackBy="name"
        loading={isLoading}
        loadingText="Loading parameters"
        items={items}
        resizableColumns
        header={
          <Header
            counter={data ? (selected.length ? `(${selected.length}/${data.parameters.length})` : `(${data.parameters.length})`) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!one} onClick={() => one && router.push(parameterHref(one.name))}>
                  View details
                </Button>
                <Button disabled={!one} onClick={() => one && router.push(`/ssm/edit?name=${encodeURIComponent(one.name)}`)}>
                  Edit
                </Button>
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/ssm/create")}>
                  Create parameter
                </Button>
              </SpaceBetween>
            }
          >
            My parameters
          </Header>
        }
        filter={
          <PropertyFilter
            {...propertyFilterProps}
            countText={`${filteredItemsCount} matches`}
            filteringPlaceholder="Search parameters"
            expandToViewport
            i18nStrings={{
              filteringAriaLabel: "Search parameters",
              operatorContainsText: "Contains",
              operatorEqualsText: "Equals",
              operatorStartsWithText: "Begins with",
              clearFiltersText: "Clear filters",
              applyActionText: "Apply",
              cancelActionText: "Cancel",
              groupPropertiesText: "Properties",
              groupValuesText: "Values",
            }}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (p) => <ConsoleLink href={parameterHref(p.name)}>{p.name}</ConsoleLink> },
          { id: "tier", header: "Tier", sortingField: "tier", cell: (p) => p.tier },
          { id: "type", header: "Type", sortingField: "type", cell: (p) => p.type },
          { id: "modified", header: "Last modified", sortingField: "lastModified", cell: (p) => formatDate(p.lastModified) },
        ]}
      />
      {deleting && (
        <DeleteParametersModal
          names={selected.map((p) => p.name)}
          onDismiss={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            actions.setSelectedItems([]);
            void mutate();
          }}
        />
      )}
    </>
  );
}

function PublicParameters() {
  const services = useApi<{ services: string[] }>("/api/ssm/public");
  const [service, setService] = useState<string | null>(null);
  const list = useApi<{ parameters: PublicParameter[] }>(service ? `/api/ssm/public?service=${encodeURIComponent(service)}` : null);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(list.data?.parameters ?? [], {
    filtering: {
      filteringFunction: (p, text) => p.name.toLowerCase().includes(text.toLowerCase()) || p.value.toLowerCase().includes(text.toLowerCase()),
      empty: <Box textAlign="center" color="inherit"><b>{service ? "No public parameters" : "Select a service to see its public parameters"}</b></Box>,
      noMatch: <Box textAlign="center" color="inherit"><b>No parameters match</b></Box>,
    },
    pagination: { pageSize: 50 },
  });
  return (
    <SpaceBetween size="m">
      <FormField label="Service" description="Public parameters are published by AWS services, such as the latest AMI IDs and the list of Regions.">
        <Select
          placeholder="Select a service"
          filteringType="auto"
          statusType={services.isLoading ? "loading" : "finished"}
          loadingText="Listing the services"
          selectedOption={service ? { value: service, label: service } : null}
          options={(services.data?.services ?? []).map((s) => ({ value: s, label: s }))}
          onChange={({ detail }) => setService(detail.selectedOption.value!)}
        />
      </FormField>
      <Table
        {...collectionProps}
        loading={list.isLoading}
        loadingText="Loading public parameters"
        items={items}
        wrapLines
        header={<Header counter={list.data ? `(${list.data.parameters.length})` : undefined}>Public parameters</Header>}
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter by name or value" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (p) => p.name },
          { id: "type", header: "Type", cell: (p) => p.type },
          { id: "value", header: "Value", cell: (p) => p.value },
        ]}
      />
    </SpaceBetween>
  );
}

function Settings() {
  const run = useAction();
  const { data, mutate } = useApi<ParameterStoreSettings>("/api/ssm/settings");
  const [modal, setModal] = useState<"tier" | "throughput" | null>(null);
  const [tier, setTier] = useState("Standard");
  const [high, setHigh] = useState(false);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (body: object, message: string) => {
    setBusy(true);
    const r = await run(() => api("/api/ssm/settings", { method: "PUT", body: JSON.stringify(body) }), message);
    setBusy(false);
    if (r.ok) {
      setModal(null);
      await mutate();
    }
  };
  const footer = (onSave: () => void, disabled = false) => (
    <Box float="right">
      <SpaceBetween direction="horizontal" size="xs">
        <Button variant="link" onClick={() => setModal(null)}>
          Cancel
        </Button>
        <Button variant="primary" loading={busy} disabled={disabled} onClick={onSave}>
          Save settings
        </Button>
      </SpaceBetween>
    </Box>
  );
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description="The tier new parameters get when a request doesn't name one."
            actions={
              <Button
                onClick={() => {
                  setTier(data?.defaultTier ?? "Standard");
                  setModal("tier");
                }}
              >
                Change default tier
              </Button>
            }
          >
            Parameter tiers
          </Header>
        }
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={2} variant="text-grid">
            <Field label="Default tier">{data?.defaultTier ?? "-"}</Field>
            <Field label="Status">{data?.defaultTierStatus === "Customized" ? "Changed from the default" : "Default"}</Field>
          </ColumnLayout>
          {data && data.defaultTier !== "Standard" && (
            <Alert type="info">The emulator saves this setting but doesn&apos;t apply it: parameters created without a tier are still Standard.</Alert>
          )}
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="How many API requests per second Parameter Store accepts."
            actions={
              <Button
                onClick={() => {
                  setHigh(!!data?.highThroughput);
                  setAccept(false);
                  setModal("throughput");
                }}
              >
                Manage settings
              </Button>
            }
          >
            Parameter throughput
          </Header>
        }
      >
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Throughput limit">{data ? (data.highThroughput ? "Higher throughput limit" : "Default limit") : "-"}</Field>
          <Field label="GetParameter, GetParameters and GetParametersByPath">{data ? (data.highThroughput ? "Up to 10,000 transactions per second" : "40 transactions per second, shared") : "-"}</Field>
        </ColumnLayout>
      </Container>
      {modal === "tier" && (
        <Modal visible header="Change default tier" onDismiss={() => setModal(null)} footer={footer(() => save({ defaultTier: tier }, `The default parameter tier is now ${tier}.`))}>
          <RadioGroup value={tier} onChange={({ detail }) => setTier(detail.value)} items={DEFAULT_TIERS.map((t) => ({ ...t }))} />
        </Modal>
      )}
      {modal === "throughput" && (
        <Modal
          visible
          header="Parameter throughput"
          onDismiss={() => setModal(null)}
          footer={footer(() => save({ highThroughput: high }, high ? "Higher throughput is turned on." : "Throughput is back to the default limit."), high && !data?.highThroughput && !accept)}
        >
          <SpaceBetween size="m">
            <RadioGroup
              value={high ? "high" : "default"}
              onChange={({ detail }) => setHigh(detail.value === "high")}
              items={[
                { value: "default", label: "Default limit", description: "No additional charge." },
                { value: "high", label: "Higher throughput limit", description: "Charges apply for each API interaction." },
              ]}
            />
            {high && !data?.highThroughput && (
              <Checkbox checked={accept} onChange={({ detail }) => setAccept(detail.checked)}>
                I approve the change and accept that charges apply.
              </Checkbox>
            )}
          </SpaceBetween>
        </Modal>
      )}
    </SpaceBetween>
  );
}
