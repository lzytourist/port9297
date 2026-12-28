"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { CwTagsModal } from "@/components/cloudwatch-alarms";
import { cwCrumbs, streamHref } from "@/components/cloudwatch";
import { StreamState } from "@/components/cloudwatch-streams";
import { TagsTable } from "@/components/ec2";
import { firehoseHref } from "@/components/kinesis";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { OUTPUT_FORMATS, type TagPair } from "@/lib/cloudwatch";
import { firehoseNameFromArn } from "@/lib/kinesis";
import type { MetricStream } from "@/server/services/cloudwatch";

function StreamDetails() {
  const params = useSearchParams();
  const router = useRouter();
  const name = params.get("name") ?? "";
  useBreadcrumbs(cwCrumbs("streams", { text: name, href: streamHref(name) }));
  const run = useAction();
  const { data: s, error, mutate } = useApi<MetricStream & { tags: TagPair[] }>(name ? `/api/cloudwatch/stream?name=${encodeURIComponent(name)}` : null);
  const [deleting, setDeleting] = useState(false);
  const [tagging, setTagging] = useState(false);
  if (error) return <Alert type="error" header="Couldn't load the metric stream">{error.message}</Alert>;
  if (!s) return <Spinner size="large" />;
  const act = async (action: "start" | "stop" | "delete") => {
    const r = await run(() => api("/api/cloudwatch/streams", { method: "PUT", body: JSON.stringify({ names: [s.name], action }) }), `${{ start: "Started", stop: "Stopped", delete: "Deleted" }[action]} ${s.name}.`, action === "delete" ? { successPath: "/cloudwatch/metrics/streams" } : undefined);
    if (!r.ok) return;
    await invalidate("/api/cloudwatch/streams");
    if (action === "delete") router.push("/cloudwatch/metrics/streams");
    else await mutate();
  };
  const filters = s.include.length ? s.include : s.exclude;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => act(s.state === "running" ? "stop" : "start")}>{s.state === "running" ? "Stop" : "Start"}</Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
            <Button variant="primary" onClick={() => router.push(`/cloudwatch/metrics/streams/create?edit=${encodeURIComponent(s.name)}`)}>
              Edit
            </Button>
          </SpaceBetween>
        }
      >
        {s.name}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <KeyValuePairs
          columns={3}
          items={[
            { label: "State", value: <StreamState state={s.state} /> },
            { label: "Output format", value: OUTPUT_FORMATS.find((f) => f.value === s.outputFormat)?.label ?? s.outputFormat },
            {
              label: "Firehose stream",
              value: (
                <ConsoleLink href={firehoseHref(firehoseNameFromArn(s.firehoseArn))}>
                  <Box variant="code" fontSize="body-s" tagOverride="span">
                    {s.firehoseArn}
                  </Box>
                </ConsoleLink>
              ),
            },
            { label: "Service role", value: s.roleArn ?? "-" },
            { label: "ARN", value: <Box variant="code" fontSize="body-s">{s.arn}</Box> },
            { label: "Created", value: s.created ? formatDate(s.created) : "-" },
            { label: "Last updated", value: s.updated ? formatDate(s.updated) : "-" },
            { label: "Source account metrics", value: s.includeLinkedAccounts ? "Included" : "Not included" },
          ]}
        />
      </Container>
      <Container header={<Header variant="h2">Metrics to be streamed</Header>}>
        {filters.length ? (
          <SpaceBetween size="xs">
            <Box>{s.include.length ? "Only these namespaces:" : "Everything except these namespaces:"}</Box>
            {filters.map((f) => (
              <Box key={f.namespace}>
                <b>{f.namespace}</b>
                {f.metrics.length ? `: ${f.metrics.join(", ")}` : " (all metrics)"}
              </Box>
            ))}
          </SpaceBetween>
        ) : (
          <Box>All metrics</Box>
        )}
      </Container>
      <Container header={<Header variant="h2">Additional statistics</Header>}>
        {s.statistics.length ? s.statistics.map((x) => <Box key={`${x.namespace}/${x.metricName}`}>{x.namespace} {x.metricName}: {x.stats.join(", ")}</Box>) : <Box color="text-body-secondary">None. The stream sends Minimum, Maximum, SampleCount and Sum.</Box>}
      </Container>
      <TagsTable tags={s.tags} onManage={() => setTagging(true)} />
      <ConfirmModal visible={deleting} title="Delete metric stream" confirmLabel="Delete" confirmPhrase="delete" onDismiss={() => setDeleting(false)} onConfirm={async () => { await act("delete"); setDeleting(false); }}>
        <Box>Delete <b>{s.name}</b>? To confirm, type <i>delete</i>.</Box>
      </ConfirmModal>
      {tagging && <CwTagsModal arn={s.arn} tags={s.tags} onDismiss={() => setTagging(false)} onSaved={() => mutate()} />}
    </SpaceBetween>
  );
}

export default function StreamPage() {
  return (
    <Suspense>
      <StreamDetails />
    </Suspense>
  );
}
