"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { DeleteFunctionModal } from "@/components/lambda-function";
import { formatDate } from "@/lib/format";
import { functionHref, runtimeLabel, type FunctionSummary } from "@/lib/lambda";

export default function FunctionsPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
  ]);
  const router = useRouter();
  const { data, error, isLoading, mutate } = useApi<{ functions: FunctionSummary[] }>("/api/lambda/functions");
  const [selected, setSelected] = useState<FunctionSummary[]>([]);
  const [filter, setFilter] = useState("");
  const [deleting, setDeleting] = useState(false);
  const needle = filter.toLowerCase();
  const items = (data?.functions ?? []).filter(
    (f) => !needle || [f.name, f.description, f.runtime ?? "", f.packageType].some((x) => x.toLowerCase().includes(needle)),
  );
  const one = selected[0];

  return (
    <>
      <Table
        variant="full-page"
        loading={isLoading}
        loadingText="Loading functions"
        items={items}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.functions.length})` : undefined}
            description="Each function runs your code in response to events. Choose a function to edit its code, test it and configure it."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!one}
                  items={[
                    { id: "view", text: "View details" },
                    { id: "test", text: "Test" },
                    { id: "delete", text: "Delete" },
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "delete") setDeleting(true);
                    else router.push(functionHref(one.name, detail.id === "test" ? "test" : undefined));
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/lambda/create")}>
                  Create function
                </Button>
              </SpaceBetween>
            }
          >
            Functions
          </Header>
        }
        filter={
          <TextFilter
            filteringText={filter}
            filteringPlaceholder="Filter by attributes or search by keyword"
            onChange={({ detail }) => setFilter(detail.filteringText)}
            countText={`${items.length} matches`}
          />
        }
        columnDefinitions={[
          { id: "name", header: "Function name", cell: (f) => <ConsoleLink href={functionHref(f.name)}>{f.name}</ConsoleLink>, sortingField: "name" },
          { id: "description", header: "Description", cell: (f) => f.description || "-" },
          { id: "package", header: "Package type", cell: (f) => f.packageType },
          { id: "runtime", header: "Runtime", cell: (f) => runtimeLabel(f.runtime) },
          { id: "modified", header: "Last modified", cell: (f) => formatDate(f.lastModified) },
        ]}
        empty={
          error ? (
            <Box textAlign="center" color="text-status-error">
              {error.message}
            </Box>
          ) : (
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xs">
                <b>No functions</b>
                <Box color="inherit">You don&apos;t have any functions.</Box>
                <Button onClick={() => router.push("/lambda/create")}>Create function</Button>
              </SpaceBetween>
            </Box>
          )
        }
      />
      {deleting && one && (
        <DeleteFunctionModal
          name={one.name}
          onDismiss={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            setSelected([]);
            void mutate();
          }}
        />
      )}
    </>
  );
}
