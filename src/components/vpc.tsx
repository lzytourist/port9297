"use client";

import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table, { type TableProps } from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { invalidate, useApi } from "@/components/InstanceProvider";
import type { Vpc } from "@/lib/vpc";

// ---------- Navigation and data ----------

type Section = "vpcs" | "subnets" | "route-tables" | "internet-gateways" | "nat-gateways" | "elastic-ips";
const SECTIONS: Record<Section, { text: string; href: string }> = {
  vpcs: { text: "Your VPCs", href: "/vpc/vpcs" },
  subnets: { text: "Subnets", href: "/vpc/subnets" },
  "route-tables": { text: "Route tables", href: "/vpc/route-tables" },
  "internet-gateways": { text: "Internet gateways", href: "/vpc/internet-gateways" },
  "nat-gateways": { text: "NAT gateways", href: "/vpc/nat-gateways" },
  "elastic-ips": { text: "Elastic IP addresses", href: "/vpc/elastic-ips" },
};

export function vpcCrumbs(section?: Section, ...pages: { text: string; href: string }[]) {
  return [{ text: "VPC", href: "/vpc" }, ...(section ? [SECTIONS[section]] : []), ...pages];
}

export const vpcHref = (id: string) => `/vpc/vpcs/vpc?id=${encodeURIComponent(id)}`;
export const subnetHref = (id: string) => `/vpc/subnets/subnet?id=${encodeURIComponent(id)}`;
export const routeTableHref = (id: string, tab?: string) => `/vpc/route-tables/route-table?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

/** Marks every VPC list stale: a change to one resource often shows on the others' pages. */
export async function refreshVpc() {
  await Promise.all(
    ["/api/vpc/vpcs", "/api/vpc/vpc", "/api/vpc/subnets", "/api/vpc/route-tables", "/api/vpc/route-table", "/api/vpc/internet-gateways", "/api/vpc/nat-gateways", "/api/vpc/addresses", "/api/vpc/dashboard", "/api/ec2/network", "/api/ec2/instances", "/api/ec2/instance"].map(invalidate),
  );
}

export function useVpcs() {
  return useApi<{ vpcs: Vpc[] }>("/api/vpc/vpcs");
}

export const vpcLabel = (v: Pick<Vpc, "id" | "name">) => `${v.id}${v.name ? ` (${v.name})` : ""}`;

export function VpcSelect({ value, onChange, invalid }: { value: string; onChange: (id: string) => void; invalid?: boolean }) {
  const { data, isLoading } = useVpcs();
  const options = (data?.vpcs ?? []).map((v) => ({ value: v.id, label: vpcLabel(v), description: `${v.cidr}${v.isDefault ? "   (default)" : ""}` }));
  return (
    <Select
      selectedOption={options.find((o) => o.value === value) ?? null}
      options={options}
      placeholder="Select a VPC"
      filteringType="auto"
      invalid={invalid}
      statusType={isLoading ? "loading" : "finished"}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      ariaLabel="VPC"
    />
  );
}

export function State({ state }: { state: string }) {
  const type = ["available", "attached", "associated", "active"].includes(state) ? "success" : ["pending", "deleting", "attaching", "detaching"].includes(state) ? "in-progress" : ["failed", "blackhole"].includes(state) ? "error" : "stopped";
  return <StatusIndicator type={type}>{state ? state[0].toUpperCase() + state.slice(1) : "-"}</StatusIndicator>;
}

// ---------- Resource tables ----------

/** A full-page list in the console's style: filter, selection, refresh, actions and a primary button. */
export function ResourceTable<T>(props: {
  title: string;
  items: T[] | undefined;
  loading: boolean;
  trackBy: keyof T & string;
  columns: TableProps.ColumnDefinition<T>[];
  /** The text the filter searches. */
  text: (item: T) => string[];
  noun: string;
  selection?: "single" | "multi";
  onRefresh: () => void;
  actions?: (selected: T[], clear: () => void) => React.ReactNode;
  empty?: React.ReactNode;
}) {
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(props.items ?? [], {
    filtering: {
      filteringFunction: (item, q) => props.text(item).some((v) => v.toLowerCase().includes(q.toLowerCase())),
      empty: props.empty ?? <Box textAlign="center" color="inherit"><b>No {props.noun}s</b></Box>,
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: {},
    selection: { trackBy: props.trackBy, keepSelection: false },
  });
  // The selection keeps the rows as they were picked: show their current state.
  const selected = (collectionProps.selectedItems ?? []).map((s) => props.items?.find((i) => i[props.trackBy] === s[props.trackBy]) ?? s);
  const total = props.items?.length;
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={props.loading}
      loadingText={`Loading ${props.noun}s`}
      items={items}
      selectionType={props.selection ?? "single"}
      trackBy={props.trackBy}
      ariaLabels={{ itemSelectionLabel: (_, i) => String(i[props.trackBy]), allItemsSelectionLabel: () => `Select all ${props.noun}s`, selectionGroupLabel: props.title }}
      resizableColumns
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={total === undefined ? undefined : selected.length ? `(${selected.length}/${total})` : `(${total})`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={props.onRefresh} />
              {props.actions?.(selected, () => actions.setSelectedItems([]))}
            </SpaceBetween>
          }
        >
          {props.title}
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder={`Find ${props.noun}s by attribute or tag`} countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={props.columns}
    />
  );
}

// ---------- Delete VPC ----------

export function Blockers({ items }: { items: { type: string; id: string; name: string }[] }) {
  return (
    <Alert type="error" header="This VPC can't be deleted yet">
      <SpaceBetween size="xxs">
        <Box>Terminate or delete these resources first:</Box>
        {items.map((b) => (
          <Box key={b.id}>
            {b.type}: {b.id}
            {b.name ? ` (${b.name})` : ""}
          </Box>
        ))}
      </SpaceBetween>
    </Alert>
  );
}
