"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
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
import {
  identityHref,
  refreshSes,
  SendTestEmailModal,
  sesCrumbs,
  SesVerificationBadge,
} from "@/components/ses";
import { matchHostedZoneForDomain } from "@/lib/acm";
import { api } from "@/lib/api";
import { s3TagsError } from "@/lib/s3";
import {
  identityFormError,
  type EmailIdentitySummary,
  type TagPair,
} from "@/lib/ses";

interface IdentityOptions {
  configurationSets: { name: string }[];
  hostedZones: { id: string; name: string; privateZone?: boolean }[];
}

export default function SesIdentitiesPage() {
  useBreadcrumbs(sesCrumbs({ text: "Identities", href: "/ses/identities" }));
  const run = useAction();

  const { data: identities = [], isLoading, mutate } = useApi<EmailIdentitySummary[]>("/api/ses/identities", {
    refreshInterval: (list) => (list?.some((i) => i.verificationStatus === "PENDING") ? 2000 : 0),
  });
  const { data: options } = useApi<IdentityOptions>("/api/ses/identities?options=1");

  const [selected, setSelected] = useState<EmailIdentitySummary[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Create form state
  const [kind, setKind] = useState<"DOMAIN" | "EMAIL_ADDRESS">("DOMAIN");
  const [identity, setIdentity] = useState("");
  const [configurationSetName, setConfigurationSetName] = useState("");
  const [publishDkim, setPublishDkim] = useState(true);
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(identities, {
    filtering: {
      filteringFunction: (item, q) =>
        item.identity.toLowerCase().includes(q.toLowerCase()) ||
        item.identityType.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const matchedZone =
    kind === "DOMAIN" && identity.trim()
      ? matchHostedZoneForDomain(identity.trim(), options?.hostedZones ?? [])
      : null;

  const createProblem = identityFormError({ identity, kind }) ?? s3TagsError(tags, 50);

  const openCreate = () => {
    setKind("DOMAIN");
    setIdentity("");
    setConfigurationSetName("");
    setPublishDkim(true);
    setTags([]);
    setCreateOpen(true);
  };

  const configSetOptions = [
    { value: "", label: "None" },
    ...(options?.configurationSets ?? []).map((c) => ({ value: c.name, label: c.name })),
  ];

  const defaultFrom = active
    ? active.identityType === "DOMAIN"
      ? `noreply@${active.identity}`
      : active.identity
    : "";

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="identity"
        header={
          <Header
            variant="h1"
            counter={`(${identities.length})`}
            description="Domain and email address identities verified for sending through Amazon SES."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setSendOpen(true)}>
                  Send test email
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create identity
                </Button>
              </SpaceBetween>
            }
          >
            Identities
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find identities"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No identities</b>
            <Box variant="p" color="text-body-secondary">
              Create a domain or email address identity to verify it for sending.
            </Box>
            <Button onClick={openCreate}>Create identity</Button>
          </Box>
        }
        columnDefinitions={[
          {
            id: "identity",
            header: "Identity",
            cell: (item) => <ConsoleLink href={identityHref(item.identity)}>{item.identity}</ConsoleLink>,
          },
          {
            id: "type",
            header: "Identity type",
            cell: (item) => (item.identityType === "DOMAIN" ? "Domain" : "Email address"),
          },
          {
            id: "status",
            header: "Identity status",
            cell: (item) => <SesVerificationBadge status={item.verificationStatus} />,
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
        ]}
      />

      {createOpen && (
        <FormModal
          title="Create identity"
          submitLabel="Create identity"
          size="large"
          problem={createProblem}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api<{ publishedDkimCount: number }>("/api/ses/identities", {
                  method: "POST",
                  body: JSON.stringify({
                    identity,
                    kind,
                    configurationSetName: configurationSetName || undefined,
                    publishDkimToRoute53: kind === "DOMAIN" && Boolean(matchedZone) && publishDkim,
                    tags,
                  }),
                }),
              (r) =>
                r.publishedDkimCount > 0
                  ? `Created identity ${identity.trim()} and published ${r.publishedDkimCount} Easy DKIM records to Route 53.`
                  : `Created identity ${identity.trim()}.`,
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
            <FormField label="Identity type">
              <RadioGroup
                value={kind}
                onChange={({ detail }) => setKind(detail.value as "DOMAIN" | "EMAIL_ADDRESS")}
                items={[
                  {
                    value: "DOMAIN",
                    label: "Domain",
                    description: "Verify an entire domain with Easy DKIM CNAME records so any address on it can send.",
                  },
                  {
                    value: "EMAIL_ADDRESS",
                    label: "Email address",
                    description: "Verify a single sender email address.",
                  },
                ]}
              />
            </FormField>

            <FormField
              label={kind === "DOMAIN" ? "Domain" : "Email address"}
              description={
                kind === "DOMAIN"
                  ? "Enter a domain name such as mail.example.com."
                  : "Enter an email address such as noreply@example.com."
              }
            >
              <Input
                value={identity}
                placeholder={kind === "DOMAIN" ? "mail.example.com" : "noreply@example.com"}
                onChange={({ detail }) => setIdentity(detail.value)}
              />
            </FormField>

            {kind === "DOMAIN" && matchedZone && (
              <Checkbox checked={publishDkim} onChange={({ detail }) => setPublishDkim(detail.checked)}>
                Publish the 3 Easy DKIM CNAME records automatically to matching Route 53 hosted zone{" "}
                <b>{matchedZone.name}</b> ({matchedZone.id})
              </Checkbox>
            )}

            <FormField label="Default configuration set - optional">
              <Select
                selectedOption={configSetOptions.find((o) => o.value === configurationSetName) ?? configSetOptions[0]}
                options={configSetOptions}
                onChange={({ detail }) => setConfigurationSetName(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <FormField label="Tags - optional">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {sendOpen && (
        <SendTestEmailModal
          defaultFrom={defaultFrom}
          onDismiss={() => setSendOpen(false)}
        />
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete identity"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(`/api/ses/identity?identity=${encodeURIComponent(active.identity)}`, {
                  method: "DELETE",
                }),
              `Deleted identity ${active.identity}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSes();
              void mutate();
            }
          }}
        >
          Delete identity <b>{active.identity}</b>? You will no longer be able to send email from this identity until it
          is verified again.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
