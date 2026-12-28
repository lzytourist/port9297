"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Wizard from "@cloudscape-design/components/wizard";
import CodeEditor from "@/components/CodeEditor";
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
  stackNameError,
  stackPolicyError,
  templateInputError,
  type CfnCapability,
  type CfnWizardOptions,
  type StackOnFailure,
  type StackParameterVal,
  type TagPair,
  type TemplateSummaryResult,
} from "@/lib/cloudformation";

export default function CreateStackPage() {
  return (
    <Suspense>
      <CreateStackWizard />
    </Suspense>
  );
}

function CreateStackWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const isChangeSetMode = params.get("mode") === "changeset";
  const run = useAction();

  useBreadcrumbs(
    cfnCrumbs("stacks", {
      text: isChangeSetMode ? "Create change set" : "Create stack",
      href: isChangeSetMode ? "/cloudformation/create?mode=changeset" : "/cloudformation/create",
    }),
  );

  const { data: wizardOpts } = useApi<CfnWizardOptions>("/api/cloudformation/template-summary");

  const [step, setStep] = useState(0);
  const [loadingNext, setLoadingNext] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 1: Template
  const [tpl, setTpl] = useState<TemplateSourceState>({
    source: "sample",
    sampleId: SAMPLE_TEMPLATES[0].id,
    templateBody: SAMPLE_TEMPLATES[0].body,
    templateUrl: "",
  });
  const [summary, setSummary] = useState<TemplateSummaryResult | null>(null);

  // Step 2: Stack details & parameters
  const [stackName, setStackName] = useState("my-stack");
  const [changeSetName, setChangeSetName] = useState("initial-change-set");
  const [changeSetDescription, setChangeSetDescription] = useState("");
  const [paramValues, setParamValues] = useState<Record<string, StackParameterVal>>({});

  // Step 3: Stack options
  const [tags, setTags] = useState<TagPair[]>([]);
  const [roleArn, setRoleArn] = useState("");
  const [onFailure, setOnFailure] = useState<StackOnFailure>("ROLLBACK");
  const [terminationProtection, setTerminationProtection] = useState(false);
  const [timeoutStr, setTimeoutStr] = useState("");
  const [notificationArns, setNotificationArns] = useState<string[]>([]);
  const [stackPolicyBody, setStackPolicyBody] = useState("");
  const [capabilities, setCapabilities] = useState<CfnCapability[]>([]);

  async function handleNavigate(requestedIndex: number) {
    setStepError(null);
    setError(null);

    if (requestedIndex < step) {
      setStep(requestedIndex);
      return;
    }

    if (step === 0) {
      const tplErr = templateInputError(tpl);
      if (tplErr) {
        setStepError(tplErr);
        return;
      }
      setLoadingNext(true);
      const res = await run(
        () =>
          api<TemplateSummaryResult>("/api/cloudformation/template-summary", {
            method: "POST",
            body: JSON.stringify(
              tpl.source === "s3" ? { templateUrl: tpl.templateUrl } : { templateBody: tpl.templateBody },
            ),
          }),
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
          next[p.key] = prev[p.key] ?? { key: p.key, value: p.defaultValue ?? "" };
        }
        return next;
      });
      setStep(1);
      return;
    }

    if (step === 1) {
      const nameErr = stackNameError(stackName.trim());
      if (nameErr) {
        setStepError(nameErr);
        return;
      }
      if (isChangeSetMode) {
        const csErr = changeSetNameError(changeSetName.trim());
        if (csErr) {
          setStepError(csErr);
          return;
        }
      }
      for (const p of summary?.parameters ?? []) {
        const val = paramValues[p.key]?.value ?? "";
        if (!val && p.defaultValue === undefined) {
          setStepError(`Enter a value for parameter "${p.key}".`);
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
      const polErr = stackPolicyError(stackPolicyBody);
      if (polErr) {
        setStepError(polErr);
        return;
      }
      if (timeoutStr.trim()) {
        const n = Number(timeoutStr);
        if (!Number.isInteger(n) || n < 1 || n > 1440) {
          setStepError("Timeout must be a whole number between 1 and 1440 minutes.");
          return;
        }
      }
      setStep(3);
      return;
    }

    setStep(requestedIndex);
  }

  async function handleSubmit() {
    setStepError(null);
    setError(null);

    const requiredCaps = summary?.capabilities ?? [];
    const missingCaps = requiredCaps.filter((c) => !capabilities.includes(c as CfnCapability));
    if (missingCaps.length > 0) {
      setStepError(`Acknowledge required capabilities before submitting: ${missingCaps.join(", ")}.`);
      return;
    }

    const parameters = (summary?.parameters ?? []).map((p) => ({
      key: p.key,
      value: paramValues[p.key]?.value ?? p.defaultValue ?? "",
    }));
    const templatePayload = tpl.source === "s3" ? { templateUrl: tpl.templateUrl } : { templateBody: tpl.templateBody };

    setSubmitting(true);
    if (isChangeSetMode) {
      const res = await run(
        () =>
          api<{ id: string; stackId: string }>("/api/cloudformation/change-sets", {
            method: "POST",
            body: JSON.stringify({
              stackName: stackName.trim(),
              changeSetName: changeSetName.trim(),
              changeSetType: "CREATE",
              description: changeSetDescription.trim() || undefined,
              ...templatePayload,
              parameters,
              capabilities,
              roleArn: roleArn || undefined,
              notificationArns,
              tags,
            }),
          }),
        `Change set ${changeSetName.trim()} created for ${stackName.trim()}.`,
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
        api<{ stackId: string }>("/api/cloudformation/stacks", {
          method: "POST",
          body: JSON.stringify({
            stackName: stackName.trim(),
            ...templatePayload,
            parameters,
            capabilities,
            onFailure,
            terminationProtection,
            timeoutInMinutes: timeoutStr.trim() ? Number(timeoutStr) : undefined,
            roleArn: roleArn || undefined,
            notificationArns,
            stackPolicyBody: stackPolicyBody.trim() || undefined,
            tags,
          }),
        }),
      `Creating stack ${stackName.trim()}.`,
      { inlineError: true, successPath: "/cloudformation/stack" },
    );
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshCfn();
    router.push(stackHref(res.value.stackId, "events"));
  }

  const roleOptions = [
    { value: "", label: "Default (use current credentials)" },
    ...(wizardOpts?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn })),
  ];
  const topicOptions = (wizardOpts?.topics ?? []).map((t) => ({ value: t.arn, label: t.name, description: t.arn }));

  return (
    <Wizard
      activeStepIndex={step}
      isLoadingNextStep={loadingNext || submitting}
      onNavigate={({ detail }) => void handleNavigate(detail.requestedStepIndex)}
      onCancel={() => router.push("/cloudformation")}
      onSubmit={() => void handleSubmit()}
      submitButtonText={isChangeSetMode ? "Create change set" : "Submit"}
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
          title: "Specify template",
          description: "Choose a starter template, paste YAML/JSON, upload a file, or reference an S3 URL.",
          errorText: step === 0 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="m">
              <ActionErrorAlert error={error} />
              <Container header={<Header variant="h2">Template</Header>}>
                <TemplateSourceEditor value={tpl} onChange={setTpl} options={wizardOpts} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Specify stack details",
          description: "Name your stack and supply values for template parameters.",
          errorText: step === 1 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <ActionErrorAlert error={error} />
              <Container header={<Header variant="h2">Stack name</Header>}>
                <SpaceBetween size="m">
                  <FormField label="Stack name" description="Letters, digits, and hyphens; must start with a letter.">
                    <Input value={stackName} onChange={({ detail }) => setStackName(detail.value)} />
                  </FormField>
                  {isChangeSetMode && (
                    <ColumnLayout columns={2}>
                      <FormField label="Change set name">
                        <Input value={changeSetName} onChange={({ detail }) => setChangeSetName(detail.value)} />
                      </FormField>
                      <FormField label="Change set description (optional)">
                        <Input value={changeSetDescription} onChange={({ detail }) => setChangeSetDescription(detail.value)} />
                      </FormField>
                    </ColumnLayout>
                  )}
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Parameters</Header>}>
                <ParametersFields defs={summary?.parameters ?? []} values={paramValues} onChange={setParamValues} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure stack options",
          description: "Tags, permissions, failure behavior, notifications, and IAM capabilities.",
          isOptional: true,
          errorText: step === 2 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Tags</Header>}>
                <S3TagsEditor tags={tags} onChange={setTags} max={50} />
              </Container>

              <Container header={<Header variant="h2">Permissions & stack failure options</Header>}>
                <SpaceBetween size="m">
                  <FormField label="IAM execution role (optional)">
                    <Select
                      selectedOption={roleOptions.find((o) => o.value === roleArn) ?? roleOptions[0]}
                      options={roleOptions}
                      onChange={({ detail }) => setRoleArn(detail.selectedOption.value ?? "")}
                    />
                  </FormField>
                  {!isChangeSetMode && (
                    <>
                      <FormField label="Behavior on provisioning failure">
                        <RadioGroup
                          value={onFailure}
                          onChange={({ detail }) => setOnFailure(detail.value as StackOnFailure)}
                          items={[
                            { value: "ROLLBACK", label: "Roll back all stack resources", description: "Deletes all newly created resources if creation fails." },
                            { value: "DO_NOTHING", label: "Preserve successfully provisioned resources", description: "Keeps resources created so far for debugging." },
                            { value: "DELETE", label: "Delete stack on failure", description: "Deletes the entire stack if creation fails." },
                          ]}
                        />
                      </FormField>
                      <FormField label="Termination protection">
                        <RadioGroup
                          value={terminationProtection ? "on" : "off"}
                          onChange={({ detail }) => setTerminationProtection(detail.value === "on")}
                          items={[
                            { value: "off", label: "Deactivated" },
                            { value: "on", label: "Activated" },
                          ]}
                        />
                      </FormField>
                      <FormField label="Timeout (minutes, optional)" description="1 to 1440 minutes.">
                        <Input type="number" value={timeoutStr} placeholder="Optional" onChange={({ detail }) => setTimeoutStr(detail.value)} />
                      </FormField>
                    </>
                  )}
                </SpaceBetween>
              </Container>

              <ExpandableSection variant="container" headerText="Notification options & stack policy">
                <SpaceBetween size="m">
                  <FormField label="SNS notification topics (optional)">
                    <Multiselect
                      selectedOptions={topicOptions.filter((o) => notificationArns.includes(o.value))}
                      options={topicOptions}
                      placeholder="Select SNS topics"
                      empty="No SNS topics created yet"
                      onChange={({ detail }) =>
                        setNotificationArns(detail.selectedOptions.map((o) => o.value!).filter(Boolean))
                      }
                    />
                  </FormField>
                  {!isChangeSetMode && (
                    <FormField label="Stack policy JSON (optional)">
                      <CodeEditor ariaLabel="Stack policy JSON" value={stackPolicyBody} onChange={setStackPolicyBody} rows={8} />
                    </FormField>
                  )}
                </SpaceBetween>
              </ExpandableSection>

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
          title: isChangeSetMode ? "Review and create change set" : "Review and create",
          errorText: step === 3 ? (stepError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <ActionErrorAlert error={error} />
              <Container header={<Header variant="h2">Stack summary</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Stack name">{stackName}</Field>
                  <Field label="Description">{summary?.description || "-"}</Field>
                  <Field label="Template source">{tpl.source === "s3" ? tpl.templateUrl : tpl.source}</Field>
                  {isChangeSetMode && <Field label="Change set name">{changeSetName}</Field>}
                  {!isChangeSetMode && <Field label="On failure">{onFailure}</Field>}
                  {!isChangeSetMode && <Field label="Termination protection">{terminationProtection ? "Activated" : "Deactivated"}</Field>}
                </ColumnLayout>
              </Container>

              {(summary?.resources.length ?? 0) > 0 && (
                <Table
                  items={summary?.resources ?? []}
                  header={<Header variant="h2" counter={`(${summary?.resources.length ?? 0})`}>Resources in template</Header>}
                  columnDefinitions={[
                    { id: "logical", header: "Logical ID", cell: (r) => r.logicalId },
                    { id: "type", header: "Resource type", cell: (r) => r.type },
                  ]}
                />
              )}

              {(summary?.parameters.length ?? 0) > 0 && (
                <Table
                  items={summary?.parameters ?? []}
                  header={<Header variant="h2" counter={`(${summary?.parameters.length ?? 0})`}>Parameters</Header>}
                  columnDefinitions={[
                    { id: "key", header: "Key", cell: (p) => p.key },
                    {
                      id: "value",
                      header: "Value",
                      cell: (p) => (p.noEcho ? "********" : (paramValues[p.key]?.value ?? p.defaultValue ?? "-")),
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
              {!summary?.capabilities.length && (
                <Box color="text-body-secondary">No IAM or macro capabilities are required for this template.</Box>
              )}
              {(summary?.capabilities.length ?? 0) > 0 &&
                summary!.capabilities.some((c) => !capabilities.includes(c as CfnCapability)) && (
                  <Alert type="warning">
                    Acknowledge the required capabilities above before clicking {isChangeSetMode ? "Create change set" : "Submit"}.
                  </Alert>
                )}
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
