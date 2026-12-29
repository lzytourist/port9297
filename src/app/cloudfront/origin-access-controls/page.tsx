"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfCrumbs, copyable, refreshCloudFront } from "@/components/cloudfront";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { oacFormError, type OriginAccessControlItem } from "@/lib/cloudfront";

export default function OriginAccessControlsPage() {
  useBreadcrumbs(cfCrumbs({ text: "Origin access", href: "/cloudfront/origin-access-controls" }));
  const run = useAction();

  const { data: oacs = [], isLoading, mutate } = useApi<OriginAccessControlItem[]>(
    "/api/cloudfront/origin-access-controls",
  );
  const [selected, setSelected] = useState<OriginAccessControlItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [originType, setOriginType] = useState<"s3" | "lambda">("s3");
  const [signingBehavior, setSigningBehavior] = useState<"always" | "never" | "no-override">("always");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(oacs, {
    filtering: {
      filteringFunction: (item, q) =>
        item.name.toLowerCase().includes(q.toLowerCase()) || item.id.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="id"
        header={
          <Header
            variant="h1"
            counter={`(${oacs.length})`}
            description="Sign requests from CloudFront to private S3 origins using SigV4."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setName("");
                    setDescription("");
                    setCreating(true);
                  }}
                >
                  Create control setting
                </Button>
              </SpaceBetween>
            }
          >
            Origin access controls
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find origin access controls"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (o) => <b>{o.name}</b> },
          { id: "id", header: "ID", cell: (o) => copyable(o.id, "OAC ID") },
          { id: "originType", header: "Origin type", cell: (o) => o.originType },
          { id: "protocol", header: "Signing protocol", cell: (o) => o.signingProtocol },
          { id: "behavior", header: "Signing behavior", cell: (o) => o.signingBehavior },
          { id: "description", header: "Description", cell: (o) => o.description || "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No origin access controls</b>
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create control setting
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create origin access control"
          submitLabel="Create"
          problem={oacFormError({ name })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/cloudfront/origin-access-controls", {
                  method: "POST",
                  body: JSON.stringify({ name, description, originType, signingBehavior }),
                }),
              `Created origin access control ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshCloudFront();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="my-s3-oac" />
            </FormField>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
            <FormField label="Origin type">
              <Select
                selectedOption={{ label: originType, value: originType }}
                onChange={({ detail }) => setOriginType((detail.selectedOption.value as "s3" | "lambda") ?? "s3")}
                options={[
                  { label: "S3", value: "s3" },
                  { label: "Lambda Function URL", value: "lambda" },
                ]}
              />
            </FormField>
            <FormField label="Signing behavior">
              <Select
                selectedOption={{ label: signingBehavior, value: signingBehavior }}
                onChange={({ detail }) =>
                  setSigningBehavior((detail.selectedOption.value as "always" | "never" | "no-override") ?? "always")
                }
                options={[
                  { label: "Sign requests (recommended)", value: "always" },
                  { label: "Do not override authorization header", value: "no-override" },
                  { label: "Do not sign requests", value: "never" },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete origin access control ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/cloudfront/origin-access-controls", {
                method: "DELETE",
                body: JSON.stringify({ id: active.id }),
              }),
            `Deleted origin access control ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCloudFront();
            void mutate();
          }
        }}
      >
        Delete origin access control <b>{active?.name}</b> ({active?.id})?
      </ConfirmModal>
    </SpaceBetween>
  );
}
