"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { refreshSes, sesCrumbs } from "@/components/ses";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  suppressionFormError,
  type SesAccountSummary,
  type SuppressedDestinationItem,
  type SuppressionReason,
} from "@/lib/ses";

interface SuppressionResponse {
  account: SesAccountSummary;
  items: SuppressedDestinationItem[];
}

export default function SesSuppressionListPage() {
  useBreadcrumbs(sesCrumbs({ text: "Suppression list", href: "/ses/suppression-list" }));
  const run = useAction();

  const [reasonFilter, setReasonFilter] = useState<string>("");
  const queryUrl = reasonFilter ? `/api/ses/suppression?reason=${encodeURIComponent(reasonFilter)}` : "/api/ses/suppression";
  const { data, isLoading, mutate } = useApi<SuppressionResponse>(queryUrl);

  const entries = data?.items ?? [];
  const account = data?.account;
  const inSandbox = Boolean(account && !account.productionAccessEnabled);

  const [selected, setSelected] = useState<SuppressedDestinationItem[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);

  const [emailAddress, setEmailAddress] = useState("");
  const [reason, setReason] = useState<SuppressionReason>("BOUNCE");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(entries, {
    filtering: {
      filteringFunction: (item, q) =>
        item.emailAddress.toLowerCase().includes(q.toLowerCase()) ||
        item.reason.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const exitSandbox = async () => {
    setBusy(true);
    const res = await run(
      () =>
        api("/api/ses/account", {
          method: "PATCH",
          body: JSON.stringify({ kind: "exit-sandbox" }),
        }),
      "Production access enabled for Amazon SES.",
    );
    setBusy(false);
    if (res.ok) {
      refreshSes();
      void mutate();
    }
  };

  const openAdd = () => {
    setEmailAddress("");
    setReason("BOUNCE");
    setAddOpen(true);
  };

  return (
    <SpaceBetween size="l">
      {inSandbox && (
        <Alert
          type="warning"
          header="Account is in the SES sandbox"
          action={
            <Button loading={busy} onClick={() => void exitSandbox()}>
              Enable production access
            </Button>
          }
        >
          Amazon SES blocks adding addresses to the account-level suppression list while your account is still in the
          sandbox. Enable production access to manage suppressed destinations.
        </Alert>
      )}

      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="emailAddress"
        header={
          <Header
            variant="h1"
            counter={`(${entries.length})`}
            description="Recipient addresses automatically skipped due to hard bounces or spam complaints."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Select
                  selectedOption={
                    [
                      { value: "", label: "All reasons" },
                      { value: "BOUNCE", label: "BOUNCE" },
                      { value: "COMPLAINT", label: "COMPLAINT" },
                    ].find((o) => o.value === reasonFilter) ?? { value: "", label: "All reasons" }
                  }
                  options={[
                    { value: "", label: "All reasons" },
                    { value: "BOUNCE", label: "BOUNCE" },
                    { value: "COMPLAINT", label: "COMPLAINT" },
                  ]}
                  onChange={({ detail }) => setReasonFilter(detail.selectedOption.value ?? "")}
                />
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmRemove(true)}>
                  Remove
                </Button>
                <Button variant="primary" disabled={inSandbox} onClick={openAdd}>
                  Add suppressed address
                </Button>
              </SpaceBetween>
            }
          >
            Suppression list
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find email addresses"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No suppressed addresses</b>
            <Box variant="p" color="text-body-secondary">
              Add bounced or complained email addresses to prevent future delivery attempts.
            </Box>
          </Box>
        }
        columnDefinitions={[
          { id: "email", header: "Email address", cell: (s) => <b>{s.emailAddress}</b> },
          { id: "reason", header: "Reason", cell: (s) => s.reason },
          {
            id: "updated",
            header: "Last updated",
            cell: (s) => (s.lastUpdateTime ? formatDate(s.lastUpdateTime) : "-"),
          },
        ]}
      />

      {addOpen && (
        <FormModal
          title="Add suppressed destination"
          submitLabel="Add to suppression list"
          problem={suppressionFormError({ emailAddress, reason })}
          onDismiss={() => setAddOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/ses/suppression", {
                  method: "POST",
                  body: JSON.stringify({ emailAddress, reason }),
                }),
              `Added ${emailAddress.trim()} to the suppression list.`,
              { inlineError: true },
            );
            if (res.ok) {
              setAddOpen(false);
              refreshSes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Email address">
              <Input
                value={emailAddress}
                placeholder="bounced@example.com"
                onChange={({ detail }) => setEmailAddress(detail.value)}
              />
            </FormField>
            <FormField label="Reason">
              <RadioGroup
                value={reason}
                onChange={({ detail }) => setReason(detail.value as SuppressionReason)}
                items={[
                  { value: "BOUNCE", label: "BOUNCE", description: "Hard bounce — recipient mailbox could not accept mail." },
                  { value: "COMPLAINT", label: "COMPLAINT", description: "Recipient marked email as spam." },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmRemove && active && (
        <ConfirmModal
          visible
          title="Remove from suppression list"
          confirmLabel="Remove"
          onDismiss={() => setConfirmRemove(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(`/api/ses/suppression?email=${encodeURIComponent(active.emailAddress)}`, {
                  method: "DELETE",
                }),
              `Removed ${active.emailAddress} from the suppression list.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmRemove(false);
              refreshSes();
              void mutate();
            }
          }}
        >
          Remove <b>{active.emailAddress}</b> from the account-level suppression list?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
