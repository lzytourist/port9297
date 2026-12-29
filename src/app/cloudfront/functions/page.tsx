"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfCrumbs, fnHref, refreshCloudFront } from "@/components/cloudfront";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  cfFunctionFormError,
  SAMPLE_CF_FUNCTIONS,
  type CloudFrontFunctionItem,
} from "@/lib/cloudfront";
import { formatDate } from "@/lib/format";

export default function CloudFrontFunctionsPage() {
  useBreadcrumbs(cfCrumbs({ text: "Functions", href: "/cloudfront/functions" }));
  const router = useRouter();
  const run = useAction();

  const { data: fns = [], isLoading, mutate } = useApi<CloudFrontFunctionItem[]>("/api/cloudfront/functions");
  const [selected, setSelected] = useState<CloudFrontFunctionItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [comment, setComment] = useState(SAMPLE_CF_FUNCTIONS[0].comment);
  const [code, setCode] = useState(SAMPLE_CF_FUNCTIONS[0].code);
  const [publish, setPublish] = useState(true);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(fns, {
    filtering: {
      filteringFunction: (item, q) =>
        item.name.toLowerCase().includes(q.toLowerCase()) || item.comment.toLowerCase().includes(q.toLowerCase()),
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
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${fns.length})`}
            description="Write, test, and publish lightweight JavaScript (cloudfront-js-2.0) edge functions that run live on CloudFront requests and responses."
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
                    setComment(SAMPLE_CF_FUNCTIONS[0].comment);
                    setCode(SAMPLE_CF_FUNCTIONS[0].code);
                    setPublish(true);
                    setCreating(true);
                  }}
                >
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
            {...filterProps}
            filteringPlaceholder="Find functions by name or description"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (f) => <ConsoleLink href={fnHref(f.name)}>{f.name}</ConsoleLink> },
          {
            id: "stage",
            header: "Stage",
            cell: (f) => <Badge color={f.stage === "LIVE" ? "green" : "grey"}>{f.stage}</Badge>,
          },
          { id: "status", header: "Status", cell: (f) => f.status },
          { id: "runtime", header: "Runtime", cell: (f) => f.runtime },
          { id: "comment", header: "Description", cell: (f) => f.comment || "-" },
          {
            id: "modified",
            header: "Last modified",
            cell: (f) => (f.lastModifiedTime ? formatDate(f.lastModifiedTime) : "-"),
          },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No CloudFront Functions</b>
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create function
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create CloudFront Function"
          submitLabel="Create function"
          size="large"
          problem={cfFunctionFormError({ name, code })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api<CloudFrontFunctionItem>("/api/cloudfront/functions", {
                  method: "POST",
                  body: JSON.stringify({ name, comment, runtime: "cloudfront-js-2.0", code, publish }),
                }),
              `Created CloudFront function ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok && res.value.name) {
              setCreating(false);
              refreshCloudFront();
              router.push(fnHref(res.value.name));
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Starter template">
              <Select
                selectedOption={null}
                placeholder="Load a starter template…"
                onChange={({ detail }) => {
                  const tpl = SAMPLE_CF_FUNCTIONS.find((t) => t.id === detail.selectedOption.value);
                  if (tpl) {
                    setComment(tpl.comment);
                    setCode(tpl.code);
                  }
                }}
                options={SAMPLE_CF_FUNCTIONS.map((t) => ({ label: t.label, value: t.id }))}
              />
            </FormField>
            <FormField label="Function name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="add-security-headers" />
            </FormField>
            <FormField label="Description - optional">
              <Input value={comment} onChange={({ detail }) => setComment(detail.value)} />
            </FormField>
            <FormField label="Function code (cloudfront-js-2.0)">
              <Textarea rows={10} value={code} onChange={({ detail }) => setCode(detail.value)} />
            </FormField>
            <Checkbox checked={publish} onChange={({ detail }) => setPublish(detail.checked)}>
              Publish to LIVE immediately (required before associating with a distribution)
            </Checkbox>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete function ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/cloudfront/functions", {
                method: "DELETE",
                body: JSON.stringify({ name: active.name }),
              }),
            `Deleted CloudFront function ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCloudFront();
            void mutate();
          }
        }}
      >
        Delete CloudFront Function <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
