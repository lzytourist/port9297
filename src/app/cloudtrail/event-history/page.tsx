"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { ctCrumbs, EventDetailModal } from "@/components/cloudtrail";
import {
  LOOKUP_ATTRIBUTE_KEYS,
  type CloudTrailEventItem,
  type LookupAttributeKey,
} from "@/lib/cloudtrail";
import { formatDate } from "@/lib/format";

export default function EventHistoryPage() {
  useBreadcrumbs(ctCrumbs({ text: "Event history", href: "/cloudtrail/event-history" }));

  const [attrKey, setAttrKey] = useState<LookupAttributeKey | "">("");
  const [attrVal, setAttrVal] = useState("");
  const [appliedKey, setAppliedKey] = useState<string>("");
  const [appliedVal, setAppliedVal] = useState<string>("");
  const [inspectEvent, setInspectEvent] = useState<CloudTrailEventItem | null>(null);

  const qs = new URLSearchParams({ maxResults: "50" });
  if (appliedKey && appliedVal) {
    qs.set("attributeKey", appliedKey);
    qs.set("attributeValue", appliedVal);
  }
  const { data: events = [], isLoading, mutate } = useApi<CloudTrailEventItem[]>(`/api/cloudtrail/events?${qs.toString()}`);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(events, {
    filtering: {
      filteringFunction: (e, q) => {
        const s = q.toLowerCase();
        return (
          e.eventName.toLowerCase().includes(s) ||
          e.eventSource.toLowerCase().includes(s) ||
          e.username.toLowerCase().includes(s) ||
          e.resources.some((r) => (r.resourceName ?? "").toLowerCase().includes(s))
        );
      },
    },
    pagination: { pageSize: 25 },
  });

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Lookup attributes (server-side filter)</Header>}>
        <ColumnLayout columns={3}>
          <FormField label="Attribute">
            <Select
              selectedOption={attrKey ? { label: attrKey, value: attrKey } : { label: "All events (no filter)", value: "" }}
              onChange={({ detail }) => setAttrKey((detail.selectedOption.value as LookupAttributeKey | "") ?? "")}
              options={[
                { label: "All events (no filter)", value: "" },
                ...LOOKUP_ATTRIBUTE_KEYS.map((k) => ({ label: k, value: k })),
              ]}
            />
          </FormField>
          <FormField label="Value" description="Example: CreateBucket, s3.amazonaws.com, false">
            <Input
              value={attrVal}
              disabled={!attrKey}
              onChange={({ detail }) => setAttrVal(detail.value)}
              onKeyDown={({ detail }) => {
                if (detail.key === "Enter") {
                  setAppliedKey(attrKey);
                  setAppliedVal(attrVal.trim());
                }
              }}
              placeholder={attrKey === "ReadOnly" ? "false" : "Enter lookup value"}
            />
          </FormField>
          <FormField label="Actions">
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="primary"
                onClick={() => {
                  setAppliedKey(attrKey);
                  setAppliedVal(attrVal.trim());
                }}
              >
                Lookup events
              </Button>
              <Button
                onClick={() => {
                  setAttrKey("");
                  setAttrVal("");
                  setAppliedKey("");
                  setAppliedVal("");
                }}
              >
                Clear
              </Button>
            </SpaceBetween>
          </FormField>
        </ColumnLayout>
      </Container>

      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        trackBy="eventId"
        header={
          <Header
            variant="h1"
            counter={`(${events.length})`}
            description="Live CloudTrail LookupEvents management activity recorded by aws-emulator. Click any event name to inspect the full JSON record."
            actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />}
          >
            Event history
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Filter loaded events by name, source, user, or resource"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Event name",
            cell: (e) => (
              <Button variant="inline-link" onClick={() => setInspectEvent(e)}>
                {e.eventName}
              </Button>
            ),
          },
          { id: "time", header: "Event time", cell: (e) => (e.eventTime ? formatDate(e.eventTime) : "-") },
          { id: "user", header: "User name", cell: (e) => e.username },
          { id: "source", header: "Event source", cell: (e) => e.eventSource },
          {
            id: "resources",
            header: "Resources",
            cell: (e) =>
              e.resources.length
                ? e.resources.map((r, i) => (
                    <div key={`${r.resourceName ?? i}`}>
                      {r.consoleHref ? (
                        <ConsoleLink href={r.consoleHref}>
                          {r.resourceName || r.resourceType}
                        </ConsoleLink>
                      ) : (
                        `${r.resourceType ?? ""} ${r.resourceName ?? ""}`.trim()
                      )}
                    </div>
                  ))
                : "-",
          },
          { id: "ro", header: "Read-only", cell: (e) => (e.readOnly ? "true" : "false") },
        ]}
        empty={<Box textAlign="center">No matching events.</Box>}
      />

      <EventDetailModal event={inspectEvent} onDismiss={() => setInspectEvent(null)} />
    </SpaceBetween>
  );
}
