"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { bucketHref, s3TagsError, TRANSITION_CLASSES, type LifecycleRule, type TagPair } from "@/lib/s3";

type Transition = { storageClass: string; days: string; newerVersions?: string };

interface Draft {
  id: string;
  filtered: boolean;
  prefix: string;
  tags: TagPair[];
  minSize: string;
  maxSize: string;
  acknowledged: boolean;
  actions: { current: boolean; previous: boolean; expire: boolean; deletePrevious: boolean; cleanup: boolean };
  transitions: Transition[];
  noncurrentTransitions: Transition[];
  expirationDays: string;
  noncurrentDays: string;
  noncurrentNewer: string;
  expiredDeleteMarkers: boolean;
  abortMultipart: boolean;
  abortDays: string;
}

const str = (n?: number) => (n === undefined ? "" : String(n));

function toDraft(rule?: LifecycleRule): Draft {
  return {
    id: rule?.id ?? "",
    filtered: Boolean(rule && (rule.prefix || rule.tags.length || rule.minSize !== undefined || rule.maxSize !== undefined)),
    prefix: rule?.prefix ?? "",
    tags: rule?.tags ?? [],
    minSize: str(rule?.minSize),
    maxSize: str(rule?.maxSize),
    acknowledged: Boolean(rule),
    actions: {
      current: Boolean(rule?.transitions.length),
      previous: Boolean(rule?.noncurrentTransitions.length),
      expire: rule?.expirationDays !== undefined,
      deletePrevious: Boolean(rule?.noncurrentExpiration),
      cleanup: Boolean(rule?.expiredDeleteMarkers || rule?.abortMultipartDays !== undefined),
    },
    transitions: rule?.transitions.map((t) => ({ storageClass: t.storageClass, days: String(t.days) })) ?? [],
    noncurrentTransitions:
      rule?.noncurrentTransitions.map((t) => ({ storageClass: t.storageClass, days: String(t.days), newerVersions: str(t.newerVersions) })) ?? [],
    expirationDays: str(rule?.expirationDays),
    noncurrentDays: str(rule?.noncurrentExpiration?.days),
    noncurrentNewer: str(rule?.noncurrentExpiration?.newerVersions),
    expiredDeleteMarkers: rule?.expiredDeleteMarkers ?? false,
    abortMultipart: rule?.abortMultipartDays !== undefined,
    abortDays: str(rule?.abortMultipartDays),
  };
}

const whole = (s: string, min = 1) => /^\d+$/.test(s) && Number(s) >= min;
const opt = (s: string) => (s === "" ? undefined : Number(s));

function draftError(d: Draft, others: LifecycleRule[]): string | null {
  if (!d.id) return "Enter a lifecycle rule name.";
  if (d.id.length > 255) return "Rule names can be at most 255 characters.";
  if (others.some((r) => r.id === d.id)) return "A rule with this name already exists.";
  if (d.filtered) {
    if (!d.prefix && !d.tags.length && !d.minSize && !d.maxSize) return "Add a prefix, a tag or an object size to limit the scope.";
    const tagErr = s3TagsError(d.tags, 50);
    if (tagErr) return tagErr;
    if ((d.minSize && !whole(d.minSize, 0)) || (d.maxSize && !whole(d.maxSize))) return "Object sizes must be whole numbers of bytes.";
    if (d.minSize && d.maxSize && Number(d.minSize) >= Number(d.maxSize)) return "The minimum object size must be less than the maximum.";
  } else if (!d.acknowledged) return "Acknowledge that the rule applies to all objects in the bucket.";
  if (!Object.values(d.actions).some(Boolean)) return "Choose at least one lifecycle rule action.";
  if (d.actions.current && (!d.transitions.length || d.transitions.some((t) => !whole(t.days, 0)))) return "Enter the days after object creation for each transition.";
  if (d.actions.previous && (!d.noncurrentTransitions.length || d.noncurrentTransitions.some((t) => !whole(t.days)))) return "Enter the days after objects become noncurrent for each transition.";
  for (const t of [...(d.actions.current ? d.transitions : []), ...(d.actions.previous ? d.noncurrentTransitions : [])]) {
    const min = TRANSITION_CLASSES.find((c) => c.value === t.storageClass)?.minDays ?? 0;
    if (Number(t.days) < min) return `Transitions to ${t.storageClass} need at least ${min} days.`;
  }
  if (d.actions.expire && !whole(d.expirationDays)) return "Enter the days after object creation to expire current versions.";
  if (d.actions.deletePrevious && !whole(d.noncurrentDays)) return "Enter the days after objects become noncurrent to delete them.";
  if (d.actions.cleanup && !d.expiredDeleteMarkers && !d.abortMultipart) return "Choose delete expired delete markers, incomplete multipart uploads, or both.";
  if (d.actions.cleanup && d.expiredDeleteMarkers && d.actions.expire) return "Expired object delete markers can't be deleted when current versions expire in the same rule.";
  if (d.actions.cleanup && d.abortMultipart && !whole(d.abortDays)) return "Enter the number of days for incomplete multipart uploads.";
  if (d.actions.cleanup && d.abortMultipart && d.tags.length) return "Incomplete multipart uploads can't be deleted by a rule that filters on tags.";
  return null;
}

function toRule(d: Draft, status: LifecycleRule["status"]): LifecycleRule {
  return {
    id: d.id,
    status,
    prefix: d.filtered ? d.prefix : "",
    tags: d.filtered ? d.tags : [],
    minSize: d.filtered ? opt(d.minSize) : undefined,
    maxSize: d.filtered ? opt(d.maxSize) : undefined,
    transitions: d.actions.current ? d.transitions.map((t) => ({ storageClass: t.storageClass, days: Number(t.days) })) : [],
    noncurrentTransitions: d.actions.previous
      ? d.noncurrentTransitions.map((t) => ({ storageClass: t.storageClass, days: Number(t.days), newerVersions: opt(t.newerVersions ?? "") }))
      : [],
    expirationDays: d.actions.expire ? Number(d.expirationDays) : undefined,
    noncurrentExpiration: d.actions.deletePrevious ? { days: Number(d.noncurrentDays), newerVersions: opt(d.noncurrentNewer) } : undefined,
    expiredDeleteMarkers: d.actions.cleanup && d.expiredDeleteMarkers,
    abortMultipartDays: d.actions.cleanup && d.abortMultipart ? Number(d.abortDays) : undefined,
  };
}

export default function LifecyclePage() {
  return (
    <Suspense>
      <Lifecycle />
    </Suspense>
  );
}

function Lifecycle() {
  const { bucket } = useParams<{ bucket: string }>();
  const ruleId = useSearchParams().get("rule");
  const { data } = useApi<{ rules: LifecycleRule[] }>(`/api/s3/buckets/${bucket}/lifecycle`);
  const title = ruleId ? "Edit lifecycle rule" : "Create lifecycle rule";
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: bucket, href: bucketHref(bucket, "management") },
    { text: title, href: "#" },
  ]);
  if (!data) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  return <RuleForm bucket={bucket} rules={data.rules} ruleId={ruleId} title={title} />;
}

function TransitionList(props: { items: Transition[]; onChange: (t: Transition[]) => void; noncurrent: boolean }) {
  return (
    <SpaceBetween size="s">
      {props.items.map((t, i) => {
        const set = (patch: Partial<Transition>) => props.onChange(props.items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        const cls = TRANSITION_CLASSES.find((c) => c.value === t.storageClass);
        return (
          <SpaceBetween key={i} direction="horizontal" size="s" alignItems="end">
            <FormField label="Choose storage class transitions">
              <Select
                selectedOption={{ value: t.storageClass, label: cls?.label ?? t.storageClass }}
                options={TRANSITION_CLASSES.map((c) => ({ value: c.value, label: c.label }))}
                onChange={({ detail }) => set({ storageClass: detail.selectedOption.value! })}
              />
            </FormField>
            <FormField label={props.noncurrent ? "Days after objects become noncurrent" : "Days after object creation"}>
              <Input type="number" value={t.days} onChange={({ detail }) => set({ days: detail.value })} />
            </FormField>
            {props.noncurrent && (
              <FormField label="Number of newer versions to retain - Optional">
                <Input type="number" value={t.newerVersions ?? ""} onChange={({ detail }) => set({ newerVersions: detail.value })} />
              </FormField>
            )}
            <Button onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}>Remove</Button>
          </SpaceBetween>
        );
      })}
      <Button onClick={() => props.onChange([...props.items, { storageClass: "STANDARD_IA", days: "30" }])}>Add transition</Button>
    </SpaceBetween>
  );
}

function RuleForm(props: { bucket: string; rules: LifecycleRule[]; ruleId: string | null; title: string }) {
  const router = useRouter();
  const run = useAction();
  const existing = props.rules.find((r) => r.id === props.ruleId);
  const [d, setD] = useState<Draft>(() => toDraft(existing));
  const [status, setStatus] = useState<LifecycleRule["status"]>(existing?.status ?? "Enabled");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = bucketHref(props.bucket, "management");
  const others = props.rules.filter((r) => r.id !== props.ruleId);
  const problem = draftError(d, others);
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  const setAction = (k: keyof Draft["actions"], v: boolean) =>
    setD((cur) => ({
      ...cur,
      actions: { ...cur.actions, [k]: v },
      transitions: k === "current" && v && !cur.transitions.length ? [{ storageClass: "STANDARD_IA", days: "30" }] : cur.transitions,
      noncurrentTransitions:
        k === "previous" && v && !cur.noncurrentTransitions.length ? [{ storageClass: "STANDARD_IA", days: "30" }] : cur.noncurrentTransitions,
    }));

  useEffect(() => {
    if (props.ruleId && !existing) router.replace(back);
  }, [props.ruleId, existing, router, back]);

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Use lifecycle rules to define actions you want Amazon S3 to take during an object's lifetime.">
          {props.title}
        </Header>
      }
    >
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const rule = toRule(d, status);
                const next = existing ? props.rules.map((r) => (r.id === existing.id ? rule : r)) : [...props.rules, rule];
                const done = await run(
                  () => api(`/api/s3/buckets/${props.bucket}/lifecycle`, { method: "PUT", body: JSON.stringify({ rules: next }) }),
                  existing ? `Successfully edited lifecycle rule "${d.id}".` : `Successfully created lifecycle rule "${d.id}".`,
                  { successPath: `/s3/buckets/${props.bucket}`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${props.bucket}/lifecycle`);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              {existing ? "Save changes" : "Create rule"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Alert type="info">
            AWS Emulator stores lifecycle rules but doesn&apos;t run them: objects aren&apos;t transitioned or expired.
          </Alert>
          <Container header={<Header variant="h2">Lifecycle rule configuration</Header>}>
            <SpaceBetween size="l">
              <FormField label="Lifecycle rule name" constraintText="Up to 255 characters">
                <Input value={d.id} disabled={!!existing} onChange={({ detail }) => set({ id: detail.value })} />
              </FormField>
              {existing && (
                <FormField label="Status">
                  <RadioGroup
                    value={status}
                    onChange={({ detail }) => setStatus(detail.value as LifecycleRule["status"])}
                    items={[
                      { value: "Enabled", label: "Enabled" },
                      { value: "Disabled", label: "Disabled" },
                    ]}
                  />
                </FormField>
              )}
              <FormField label="Choose a rule scope">
                <RadioGroup
                  value={d.filtered ? "filtered" : "all"}
                  onChange={({ detail }) => set({ filtered: detail.value === "filtered" })}
                  items={[
                    { value: "filtered", label: "Limit the scope of this rule using one or more filters" },
                    { value: "all", label: "Apply to all objects in the bucket" },
                  ]}
                />
              </FormField>
              {d.filtered ? (
                <SpaceBetween size="m">
                  <FormField label="Prefix" description="Add a filter to limit the scope of this rule to a single prefix.">
                    <Input value={d.prefix} placeholder="Enter prefix" onChange={({ detail }) => set({ prefix: detail.value })} />
                  </FormField>
                  <FormField label="Object tags" description="You can limit the scope of this rule to the key/value pairs added below.">
                    <S3TagsEditor tags={d.tags} onChange={(tags) => set({ tags })} max={50} />
                  </FormField>
                  <FormField label="Object size" description="Limit the scope of this rule by object size, in bytes.">
                    <SpaceBetween direction="horizontal" size="s">
                      <FormField label="Minimum object size">
                        <Input type="number" value={d.minSize} onChange={({ detail }) => set({ minSize: detail.value })} />
                      </FormField>
                      <FormField label="Maximum object size">
                        <Input type="number" value={d.maxSize} onChange={({ detail }) => set({ maxSize: detail.value })} />
                      </FormField>
                    </SpaceBetween>
                  </FormField>
                </SpaceBetween>
              ) : (
                <Alert type="warning" header="Apply to all objects in the bucket">
                  <Checkbox checked={d.acknowledged} onChange={({ detail }) => set({ acknowledged: detail.checked })}>
                    I acknowledge that this rule will apply to all objects in the bucket.
                  </Checkbox>
                </Alert>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Choose the actions you want this rule to perform.">Lifecycle rule actions</Header>}>
            <SpaceBetween size="xs">
              <Checkbox checked={d.actions.current} onChange={({ detail }) => setAction("current", detail.checked)}>
                Transition current versions of objects between storage classes
              </Checkbox>
              <Checkbox checked={d.actions.previous} onChange={({ detail }) => setAction("previous", detail.checked)}>
                Transition noncurrent versions of objects between storage classes
              </Checkbox>
              <Checkbox checked={d.actions.expire} onChange={({ detail }) => setAction("expire", detail.checked)}>
                Expire current versions of objects
              </Checkbox>
              <Checkbox checked={d.actions.deletePrevious} onChange={({ detail }) => setAction("deletePrevious", detail.checked)}>
                Permanently delete noncurrent versions of objects
              </Checkbox>
              <Checkbox checked={d.actions.cleanup} onChange={({ detail }) => setAction("cleanup", detail.checked)}>
                Delete expired object delete markers or incomplete multipart uploads
              </Checkbox>
            </SpaceBetween>
          </Container>
          {d.actions.current && (
            <Container header={<Header variant="h2">Transition current versions of objects between storage classes</Header>}>
              <TransitionList items={d.transitions} onChange={(transitions) => set({ transitions })} noncurrent={false} />
            </Container>
          )}
          {d.actions.previous && (
            <Container header={<Header variant="h2">Transition noncurrent versions of objects between storage classes</Header>}>
              <TransitionList items={d.noncurrentTransitions} onChange={(noncurrentTransitions) => set({ noncurrentTransitions })} noncurrent />
            </Container>
          )}
          {d.actions.expire && (
            <Container header={<Header variant="h2">Expire current versions of objects</Header>}>
              <FormField label="Days after object creation">
                <Input type="number" value={d.expirationDays} onChange={({ detail }) => set({ expirationDays: detail.value })} />
              </FormField>
            </Container>
          )}
          {d.actions.deletePrevious && (
            <Container header={<Header variant="h2">Permanently delete noncurrent versions of objects</Header>}>
              <SpaceBetween direction="horizontal" size="s">
                <FormField label="Days after objects become noncurrent">
                  <Input type="number" value={d.noncurrentDays} onChange={({ detail }) => set({ noncurrentDays: detail.value })} />
                </FormField>
                <FormField label="Number of newer versions to retain - Optional">
                  <Input type="number" value={d.noncurrentNewer} onChange={({ detail }) => set({ noncurrentNewer: detail.value })} />
                </FormField>
              </SpaceBetween>
            </Container>
          )}
          {d.actions.cleanup && (
            <Container header={<Header variant="h2">Delete expired object delete markers or incomplete multipart uploads</Header>}>
              <SpaceBetween size="m">
                <Checkbox checked={d.expiredDeleteMarkers} onChange={({ detail }) => set({ expiredDeleteMarkers: detail.checked })}>
                  Delete expired object delete markers
                </Checkbox>
                <Checkbox checked={d.abortMultipart} onChange={({ detail }) => set({ abortMultipart: detail.checked })}>
                  Delete incomplete multipart uploads
                </Checkbox>
                {d.abortMultipart && (
                  <FormField label="Number of days">
                    <Input type="number" value={d.abortDays} onChange={({ detail }) => set({ abortDays: detail.value })} />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
          )}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
