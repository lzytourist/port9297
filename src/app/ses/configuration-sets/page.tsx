"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect, { type MultiselectProps } from "@cloudscape-design/components/multiselect";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { configSetHref, refreshSes, sesCrumbs } from "@/components/ses";
import { api } from "@/lib/api";
import { s3TagsError } from "@/lib/s3";
import {
  configSetFormError,
  SUPPRESSION_REASONS,
  type ConfigurationSetItem,
  type TagPair,
} from "@/lib/ses";

const SUPPRESSION_OPTIONS: MultiselectProps.Option[] = SUPPRESSION_REASONS.map((r) => ({
  value: r,
  label: r,
}));

export default function SesConfigurationSetsPage() {
  useBreadcrumbs(sesCrumbs({ text: "Configuration sets", href: "/ses/configuration-sets" }));
  const run = useAction();

  const { data: sets = [], isLoading, mutate } = useApi<ConfigurationSetItem[]>("/api/ses/configuration-sets");
  const [selected, setSelected] = useState<ConfigurationSetItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [sendingEnabled, setSendingEnabled] = useState(true);
  const [reputationMetricsEnabled, setReputationMetricsEnabled] = useState(true);
  const [suppressionSelected, setSuppressionSelected] = useState<readonly MultiselectProps.Option[]>(SUPPRESSION_OPTIONS);
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(sets, {
    filtering: {
      filteringFunction: (item, q) => item.name.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const createProblem = configSetFormError(name) ?? s3TagsError(tags, 50);

  const openCreate = () => {
    setName("");
    setSendingEnabled(true);
    setReputationMetricsEnabled(true);
    setSuppressionSelected(SUPPRESSION_OPTIONS);
    setTags([]);
    setCreateOpen(true);
  };

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${sets.length})`}
            description="Groups of rules applied to emails you send, including event publishing destinations and suppression overrides."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create configuration set
                </Button>
              </SpaceBetween>
            }
          >
            Configuration sets
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find configuration sets"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No configuration sets</b>
            <Box variant="p" color="text-body-secondary">
              Create a configuration set to track email events via SNS, EventBridge, or Data Firehose.
            </Box>
            <Button onClick={openCreate}>Create configuration set</Button>
          </Box>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Configuration set name",
            cell: (item) => <ConsoleLink href={configSetHref(item.name)}>{item.name}</ConsoleLink>,
          },
          {
            id: "sending",
            header: "Sending",
            cell: (item) => (
              <StatusIndicator type={item.sendingEnabled ? "success" : "stopped"}>
                {item.sendingEnabled ? "Enabled" : "Disabled"}
              </StatusIndicator>
            ),
          },
          {
            id: "reputation",
            header: "Reputation metrics",
            cell: (item) => (item.reputationMetricsEnabled ? "Enabled" : "Disabled"),
          },
          {
            id: "destinations",
            header: "Event destinations",
            cell: (item) => item.eventDestinations.length,
          },
          {
            id: "suppression",
            header: "Suppression reasons",
            cell: (item) => (item.suppressionReasons.length ? item.suppressionReasons.join(", ") : "Account default"),
          },
        ]}
      />

      {createOpen && (
        <FormModal
          title="Create configuration set"
          submitLabel="Create configuration set"
          size="large"
          problem={createProblem}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/ses/configuration-sets", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create",
                    name,
                    sendingEnabled,
                    reputationMetricsEnabled,
                    suppressionReasons: suppressionSelected.map((o) => o.value).filter(Boolean),
                    tags,
                  }),
                }),
              `Created configuration set ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshSes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField
              label="Configuration set name"
              constraintText="1–64 characters: letters, numbers, hyphens, underscores."
            >
              <Input value={name} placeholder="transactional-events" onChange={({ detail }) => setName(detail.value)} />
            </FormField>

            <Checkbox checked={sendingEnabled} onChange={({ detail }) => setSendingEnabled(detail.checked)}>
              Enable email sending for this configuration set
            </Checkbox>

            <Checkbox
              checked={reputationMetricsEnabled}
              onChange={({ detail }) => setReputationMetricsEnabled(detail.checked)}
            >
              Publish bounce and complaint reputation metrics to CloudWatch
            </Checkbox>

            <FormField label="Suppression list reasons - optional">
              <Multiselect
                selectedOptions={suppressionSelected}
                options={SUPPRESSION_OPTIONS}
                placeholder="Choose suppression reasons"
                onChange={({ detail }) => setSuppressionSelected(detail.selectedOptions)}
              />
            </FormField>

            <FormField label="Tags - optional">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete configuration set"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(`/api/ses/configuration-sets?name=${encodeURIComponent(active.name)}`, {
                  method: "DELETE",
                }),
              `Deleted configuration set ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSes();
              void mutate();
            }
          }}
        >
          Delete configuration set <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
