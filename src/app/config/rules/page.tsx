"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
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
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfgCrumbs, ComplianceBadge, refreshConfig, ruleHref } from "@/components/aws-config";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  configRuleFormError,
  MANAGED_CONFIG_RULES,
  type ConfigRuleItem,
} from "@/lib/aws-config";

export default function ConfigRulesPage() {
  useBreadcrumbs(cfgCrumbs({ text: "Rules", href: "/config/rules" }));
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: rules = [], isLoading, mutate } = useApi<ConfigRuleItem[]>("/api/config/rules");
  const { data: opts } = useApi<{ functions: { name: string; arn: string }[] }>("/api/config/rules?options=1");

  const [selected, setSelected] = useState<ConfigRuleItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [owner, setOwner] = useState<"AWS" | "CUSTOM_LAMBDA">("AWS");
  const [sourceId, setSourceId] = useState(MANAGED_CONFIG_RULES[0].sourceIdentifier);
  const [ruleName, setRuleName] = useState(MANAGED_CONFIG_RULES[0].defaultName);
  const [description, setDescription] = useState(MANAGED_CONFIG_RULES[0].description);
  const [scopeText, setScopeText] = useState(MANAGED_CONFIG_RULES[0].scopeResourceTypes.join(", "));
  const [paramsJson, setParamsJson] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(rules, {
    filtering: {
      filteringFunction: (r, q) =>
        r.name.toLowerCase().includes(q.toLowerCase()) || r.sourceIdentifier.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];

  const selectManagedRule = (id: string) => {
    setSourceId(id);
    const spec = MANAGED_CONFIG_RULES.find((m) => m.sourceIdentifier === id);
    if (spec) {
      setRuleName(spec.defaultName);
      setDescription(spec.description);
      setScopeText(spec.scopeResourceTypes.join(", "));
      setParamsJson(spec.defaultParameters ?? "");
    }
  };

  const reEvaluate = async () => {
    if (!active) return;
    setBusy(true);
    await run(
      () =>
        api("/api/config/rules", {
          method: "PATCH",
          body: JSON.stringify({ names: [active.name] }),
        }),
      `Re-evaluation started for ${active.name}.`,
    );
    setBusy(false);
    void mutate();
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
            counter={`(${rules.length})`}
            description="Evaluate live emulator resources against AWS Managed Config Rules or custom AWS Lambda rules."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} loading={busy} onClick={() => void reEvaluate()}>
                  Re-evaluate
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setOwner("AWS");
                    selectManagedRule(MANAGED_CONFIG_RULES[0].sourceIdentifier);
                    setAdding(true);
                  }}
                >
                  Add rule
                </Button>
              </SpaceBetween>
            }
          >
            Rules
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find Config rules"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Rule name", cell: (r) => <ConsoleLink href={ruleHref(r.name)}>{r.name}</ConsoleLink> },
          { id: "comp", header: "Compliance", cell: (r) => <ComplianceBadge complianceType={r.complianceType} /> },
          { id: "noncomp", header: "Noncompliant resources", cell: (r) => r.nonCompliantCount },
          { id: "owner", header: "Owner", cell: (r) => (r.owner === "AWS" ? "AWS Managed" : "Custom Lambda") },
          { id: "source", header: "Source identifier", cell: (r) => r.sourceIdentifier },
          { id: "scope", header: "Scope", cell: (r) => r.scopeResourceTypes.join(", ") || "All" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No Config rules</b>
              <Button variant="primary" onClick={() => setAdding(true)}>
                Add rule
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {adding && (
        <FormModal
          title="Add AWS Config rule"
          submitLabel="Add rule"
          size="large"
          problem={configRuleFormError({
            name: ruleName,
            owner,
            sourceIdentifier: sourceId,
            inputParameters: paramsJson,
          })}
          onDismiss={() => setAdding(false)}
          onSubmit={async (runModal) => {
            const scopeResourceTypes = scopeText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            const res = await runModal(
              () =>
                api("/api/config/rules", {
                  method: "POST",
                  body: JSON.stringify({
                    name: ruleName,
                    description,
                    owner,
                    sourceIdentifier: sourceId,
                    scopeResourceTypes,
                    inputParameters: paramsJson.trim() || undefined,
                  }),
                }),
              `Added Config rule ${ruleName.trim()} and started evaluation.`,
              { inlineError: true },
            );
            if (res.ok) {
              setAdding(false);
              refreshConfig();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Rule type">
              <RadioGroup
                value={owner}
                onChange={({ detail }) => {
                  const next = detail.value as "AWS" | "CUSTOM_LAMBDA";
                  setOwner(next);
                  if (next === "AWS") selectManagedRule(MANAGED_CONFIG_RULES[0].sourceIdentifier);
                  else {
                    setSourceId(opts?.functions[0]?.arn ?? "");
                    setRuleName("custom-lambda-rule");
                    setDescription("Evaluates resources with a custom Lambda function");
                    setScopeText("AWS::S3::Bucket");
                    setParamsJson("");
                  }
                }}
                items={[
                  { value: "AWS", label: "Add AWS managed rule" },
                  { value: "CUSTOM_LAMBDA", label: "Create custom Lambda rule" },
                ]}
              />
            </FormField>

            {owner === "AWS" ? (
              <FormField label="AWS managed rule">
                <Select
                  selectedOption={
                    MANAGED_CONFIG_RULES.find((m) => m.sourceIdentifier === sourceId)
                      ? { label: sourceId, value: sourceId }
                      : null
                  }
                  onChange={({ detail }) => selectManagedRule(detail.selectedOption.value ?? "")}
                  options={MANAGED_CONFIG_RULES.map((m) => ({
                    label: m.sourceIdentifier,
                    value: m.sourceIdentifier,
                    description: m.description,
                  }))}
                />
              </FormField>
            ) : (
              <FormField label="Lambda function ARN">
                <Select
                  selectedOption={
                    sourceId
                      ? { label: opts?.functions.find((f) => f.arn === sourceId)?.name ?? sourceId, value: sourceId }
                      : null
                  }
                  onChange={({ detail }) => setSourceId(detail.selectedOption.value ?? "")}
                  options={(opts?.functions ?? []).map((f) => ({ label: f.name, value: f.arn, description: f.arn }))}
                  placeholder="Select a Lambda function"
                  empty="No Lambda functions found."
                />
              </FormField>
            )}

            <FormField label="Rule name">
              <Input value={ruleName} onChange={({ detail }) => setRuleName(detail.value)} />
            </FormField>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
            <FormField label="Scope resource types (comma-separated)">
              <Input value={scopeText} onChange={({ detail }) => setScopeText(detail.value)} placeholder="AWS::S3::Bucket" />
            </FormField>
            <FormField label="Input parameters JSON - optional" description='Example for REQUIRED_TAGS: {"tag1Key":"Env"}'>
              <Textarea rows={3} value={paramsJson} onChange={({ detail }) => setParamsJson(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete Config rule ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () => api("/api/config/rules", { method: "DELETE", body: JSON.stringify({ name: active.name }) }),
            `Deleted Config rule ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshConfig();
            void mutate();
          }
        }}
      >
        Delete AWS Config rule <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
