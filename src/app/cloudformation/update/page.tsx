"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Wizard from "@cloudscape-design/components/wizard";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import {
  CapabilitiesSection,
  cfnCrumbs,
  changeSetHref,
  ParametersFields,
  refreshCfn,
  stackHref,
  TemplateSourceEditor,
  type TemplateSourceState,
} from "@/components/cloudformation";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  cfnTagsError,
  changeSetNameError,
  SAMPLE_TEMPLATES,
  templateInputError,
  type CfnCapability,
  type CfnWizardOptions,
  type StackDetails,
  type StackParameterVal,
  type TagPair,
  type TemplateSummaryResult,
} from "@/lib/cloudformation";

export default function UpdateStackPage() {
  return (
    <Suspense>
      <UpdateStackLoader />
    </Suspense>
  );
}

function UpdateStackLoader() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const initialMode = params.get("mode") === "changeset" ? "changeset" : "direct";

  const { data: stack, error, isLoading } = useApi<StackDetails>(
    id ? `/api/cloudformation/stack?id=${encodeURIComponent(id)}` : null,
  );
  const { data: tplRes } = useApi<{ templateBody: string }>(
    id ? `/api/cloudformation/stack/template?id=${encodeURIComponent(id)}&stage=Original` : null,
  );
  const { data: wizardOpts } = useApi<CfnWizardOptions>("/api/cloudformation/template-summary");

  useBreadcrumbs(
    cfnCrumbs(
      "stacks",
      { text: stack?.name || "Stack", href: stackHref(id) },
      { text: initialMode === "changeset" ? "Create change set" : "Update stack", href: `/cloudformation/update?id=${encodeURIComponent(id)}` },
    ),
  );

  if (isLoading || (id && !tplRes && !error)) return <StatusIndicator type="loading">Loading stack and template</StatusIndicator>;
  if (error || !stack) {
    return (
      <Alert type="error" header="Couldn't load stack">
        {error?.message}
      </Alert>
    );
  }

  return (
    <UpdateStackWizard
      stack={stack}
      initialTemplateBody={tplRes?.templateBody ?? ""}
      initialMode={initialMode}
      wizardOpts={wizardOpts}
    />
  );
}

function UpdateStackWizard(props: {
  stack: StackDetails;
  initialTemplateBody: string;
  initialMode: "direct" | "changeset";
  wizardOpts?: CfnWizardOptions;
}) {
  const router = useRouter();
  const run = useAction();
  const { stack } = props;

  const [step, setStep] = useState(0);
  const [loadingNext, setLoadingNext] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 1
  const [templateChoice, setTemplateChoice] = useState<"existing" | "replace">("replace");
  const [tpl, setTpl] = useState<TemplateSourceState>({
    source: "inline",
    sampleId: SAMPLE_TEMPLATES[0].id,
    templateBody: props.initialTemplateBody,
    templateUrl: "",
  });
  const [summary, setSummary] = useState<TemplateSummaryResult | null>(null);

  // Step 2
  const [paramValues, setParamValues] = useState<Record<string, StackParameterVal>>(() => {
    const init: Record<string, StackParameterVal> = {};
    for (const p of stack.parameters) {
      init[p.key] = { key: p.key, value: p.value, usePreviousValue: true };
    }
    return init;
  });

  // Step 3
  const [tags, setTags] = useState<TagPair[]>(stack.tags);
  const [capabilities, setCapabilities] = useState<CfnCapability[]>(stack.capabilities as CfnCapability[]);

  // Step 4: direct update vs change set
  const [submitMode, setSubmitMode] = useState<"direct" | "changeset">(props.initialMode);
  const [changeSetName, setChangeSetName] = useState(`${stack.name}-update`);
  const [changeSetDescription, setChangeSetDescription] = useState("");

  async function handleNavigate(requestedIndex: number) {
    setStepError(null);
    setError(null);

    if (requestedIndex < step) {
      setStep(requestedIndex);
      return;
    }

    if (step === 0) {
      const useExisting = templateChoice === "existing";
      if (!useExisting) {
        const tplErr = templateInputError(tpl);
        if (tplErr) {
          setStepError(tplErr);
          return;
        }
      }
      setLoadingNext(true);
      const inspectBody = useExisting
        ? { templateBody: props.initialTemplateBody }
        : tpl.source === "s3"
          ? { templateUrl: tpl.templateUrl }
          : { templateBody: tpl.templateBody };
      const res = await run(
        () => api<TemplateSummaryResult>("/api/cloudformation/template-summary", { method: "POST", body: JSON.stringify(inspectBody) }),
        undefined,
        { inlineError: true },
      );
      setLoadingNext(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSummary(res.value);
      setParamValues((prev) => {
        const next: Record<string, StackParameterVal> = {};
        for (const p of res.value.parameters) {
          const existing = stack.parameters.find((x) => x.key === p.key);
          next[p.key] = prev[p.key] ?? {
            key: p.key,
            value: existing?.value ?? p.defaultValue ?? "",
            usePreviousValue: Boolean(existing),
          };
        }
        return next;
      });
      setStep(1);
      return;
    }

    if (step === 1) {
      for (const p of summary?.parameters ?? []) {
        const cur = paramValues[p.key];
        if (!cur?.usePreviousValue && !cur?.value && p.defaultValue === undefined) {
          setStepError(`Enter a value for parameter "${p.key}" or select "Use previous value".`);
          return;
        }
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      const tagErr = cfnTagsError(tags);
      if (tagErr) {
        setStepError(tagErr);
        return;
      }
      setStep(3);
      return;
    }

    setStep(requestedIndex);
  }

  async function handleSubmit() {
    setStepError(null);
    setError(null);

    if (submitMode === "changeset") {
      const csErr = changeSetNameError(changeSetName.trim());
      if (csErr) {
        setStepError(csErr);
        return;
      }
    }

    const requiredCaps = summary?.capabilities ?? [];
    const missingCaps = requiredCaps.filter((c) => !capabilities.includes(c as CfnCapability));
    if (missingCaps.length > 0) {
      setStepError(`Acknowledge required capabilities before submitting: ${missingCaps.join(", ")}.`);
      return;
    }

    const parameters = (summary?.parameters ?? []).map((p) => {
      const cur = paramValues[p.key];
      return cur?.usePreviousValue
        ? { key: p.key, value: "", usePreviousValue: true }
        : { key: p.key, value: cur?.value ?? p.defaultValue ?? "" };
    });

    const usePreviousTemplate = templateChoice === "existing";
    const templatePayload = usePreviousTemplate
      ? { usePreviousTemplate: true }
      : tpl.source === "s3"
        ? { usePreviousTemplate: false, templateUrl: tpl.templateUrl }
        : { usePreviousTemplate: false, templateBody: tpl.templateBody };

    setSubmitting(true);
    if (submitMode === "changeset") {
      const res = await run(
        () =>
          api<{ id: string; stackId: string }>("/api/cloudformation/change-sets", {
            method: "POST",
            body: JSON.stringify({
              stackName: stack.id,
              changeSetName: changeSetName.trim(),
              changeSetType: "UPDATE",
              description: changeSetDescription.trim() || undefined,
              ...templatePayload,
              parameters,
              capabilities,
              notificationArns: stack.notificationArns,
              tags,
            }),
          }),
        `Change set ${changeSetName.trim()} created.`,
        { inlineError: true, successPath: "/cloudformation/change-set" },
      );
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await refreshCfn();
      router.push(changeSetHref(res.value.stackId, res.value.id));
      return;
    }

    const res = await run(
      () =>
        api<{ stackId: string }>("/api/cloudformation/stack", {
          method: "PUT",
          body: JSON.stringify({
            id: stack.id,
            ...templatePayload,
            parameters,
            capabilities,
            notificationArns: stack.notificationArns,
            tags,
          }),
        }),
      `Updating stack ${stack.name}.`,
      { inlineError: true, successPath: "/cloudformation/stack" },
    );
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshCfn();
    router.push(stackHref(stack.id, "events"));
  }

  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={loadingNext || submitting}
      onNavigate={({ detail }) => void handleNavigate(detail.requestedStepIndex)}
      onCancel={() => router.push(stackHref(stack.id))}
      onSubmit={() => void handleSubmit()}
      submitButtonText={submitMode === "changeset" ? "Create change set" : "Update stack"}
      i18nStrings={{
        stepNumberLabel: (n) => `Step ${n}`,
        collapsedStepsLabel: (n, total) => `Step ${n} of ${total}`,
        cancelButton: "Cancel",
        previousButton: "Previous",
        nextButton: "Next",
        optional: "optional",
      }}
      steps={[
        {
          title: "Prepare template",
          description: `Update stack ${stack.name} using the existing template or a new template.`,
          errorText: step === 0 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="m">
              <ActionErrorAlert error={error} />
              <Container header={<Header variant="h2">Prerequisite - Prepare template</Header>}>
                <SpaceBetween size="m">
                  <RadioGroup
                    value={templateChoice}
                    onChange={({ detail }) => setTemplateChoice(detail.value as "existing" | "replace")}
                    items={[
                      { value: "existing", label: "Use existing template", description: "Update parameters or tags without changing the template." },
                      { value: "replace", label: "Replace existing template", description: "Edit the current template inline, upload a file, or specify an S3 URL." },
                    ]}
                  />
                  {templateChoice === "replace" && (
                    <TemplateSourceEditor value={tpl} onChange={setTpl} options={props.wizardOpts} />
                  )}
                </SpaceBetween>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Specify stack details",
          errorText: step === 1 ? (stepError ?? undefined) : undefined,
          content: (
            <Container header={<Header variant="h2">Parameters</Header>}>
              <ParametersFields
                defs={summary?.parameters ?? []}
                values={paramValues}
                onChange={setParamValues}
                allowUsePrevious
              />
            </Container>
          ),
        },
        {
          title: "Configure stack options",
          isOptional: true,
          errorText: step === 2 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Tags</Header>}>
                <S3TagsEditor tags={tags} onChange={setTags} max={50} />
              </Container>
              <Container header={<Header variant="h2">Capabilities</Header>}>
                <CapabilitiesSection
                  required={summary?.capabilities ?? []}
                  reason={summary?.capabilitiesReason}
                  selected={capabilities}
                  onChange={setCapabilities}
                />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Review and submit",
          errorText: step === 3 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <ActionErrorAlert error={error} />
              <Container header={<Header variant="h2">Execution method</Header>}>
                <SpaceBetween size="m">
                  <RadioGroup
                    value={submitMode}
                    onChange={({ detail }) => setSubmitMode(detail.value as "direct" | "changeset")}
                    items={[
                      { value: "changeset", label: "Create a change set (recommended)", description: "Preview exact resource additions, modifications, and replacements before executing." },
                      { value: "direct", label: "Submit direct stack update", description: "Apply the update to the stack immediately." },
                    ]}
                  />
                  {submitMode === "changeset" && (
                    <ColumnLayout columns={2}>
                      <FormField label="Change set name">
                        <Input value={changeSetName} onChange={({ detail }) => setChangeSetName(detail.value)} />
                      </FormField>
                      <FormField label="Description (optional)">
                        <Input value={changeSetDescription} onChange={({ detail }) => setChangeSetDescription(detail.value)} />
                      </FormField>
                    </ColumnLayout>
                  )}
                </SpaceBetween>
              </Container>

              <Container header={<Header variant="h2">Summary</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Stack name">{stack.name}</Field>
                  <Field label="Template">{templateChoice === "existing" ? "Use existing template" : "Replace template"}</Field>
                  <Field label="Capabilities">{capabilities.length ? capabilities.join(", ") : "None"}</Field>
                </ColumnLayout>
              </Container>

              {(summary?.parameters.length ?? 0) > 0 && (
                <Table
                  items={summary?.parameters ?? []}
                  header={<Header variant="h2">Parameters</Header>}
                  columnDefinitions={[
                    { id: "key", header: "Key", cell: (p) => p.key },
                    {
                      id: "val",
                      header: "Value",
                      cell: (p) => {
                        const cur = paramValues[p.key];
                        if (cur?.usePreviousValue) return "(Use previous value)";
                        return p.noEcho ? "********" : (cur?.value ?? p.defaultValue ?? "-");
                      },
                    },
                  ]}
                />
              )}

              <Container header={<Header variant="h2">Capabilities</Header>}>
                <CapabilitiesSection
                  required={summary?.capabilities ?? []}
                  reason={summary?.capabilitiesReason}
                  selected={capabilities}
                  onChange={setCapabilities}
                />
              </Container>
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
