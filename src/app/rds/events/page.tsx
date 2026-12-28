"use client";

import { useState } from "react";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { rdsCrumbs, RdsEventsTable } from "@/components/rds";
import type { RdsEvent } from "@/lib/rds";

const DURATIONS = [
  { value: "60", label: "Last 1 hour" },
  { value: "1440", label: "Last 24 hours" },
  { value: "10080", label: "Last 7 days" },
  { value: "20160", label: "Last 14 days" },
];

const SOURCE_TYPES = [
  { value: "", label: "All source types" },
  { value: "db-instance", label: "DB instance" },
  { value: "db-cluster", label: "DB cluster" },
  { value: "db-snapshot", label: "DB snapshot" },
  { value: "db-cluster-snapshot", label: "DB cluster snapshot" },
  { value: "db-parameter-group", label: "DB parameter group" },
];

export default function RdsEventsPage() {
  useBreadcrumbs(rdsCrumbs("events"));
  const [duration, setDuration] = useState("1440");
  const [sourceType, setSourceType] = useState("");
  const qs = new URLSearchParams({ duration, ...(sourceType ? { sourceType } : {}) });
  const { data, isLoading, mutate } = useApi<{ events: RdsEvent[] }>(`/api/rds/events?${qs.toString()}`);

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Inspect recent operational and lifecycle events for Aurora and RDS resources.">
        Events
      </Header>
      <Container>
        <ColumnLayout columns={2}>
          <FormField label="Time range">
            <Select
              selectedOption={DURATIONS.find((d) => d.value === duration) ?? DURATIONS[1]}
              options={DURATIONS}
              onChange={({ detail }) => setDuration(detail.selectedOption.value ?? "1440")}
            />
          </FormField>
          <FormField label="Source type">
            <Select
              selectedOption={SOURCE_TYPES.find((s) => s.value === sourceType) ?? SOURCE_TYPES[0]}
              options={SOURCE_TYPES}
              onChange={({ detail }) => setSourceType(detail.selectedOption.value ?? "")}
            />
          </FormField>
        </ColumnLayout>
      </Container>
      <RdsEventsTable title="Events" events={data?.events ?? []} loading={isLoading} onRefresh={() => mutate()} />
    </SpaceBetween>
  );
}
