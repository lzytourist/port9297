"use client";

import Badge from "@cloudscape-design/components/badge";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { mutate } from "swr";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  consoleHrefForTargetArn,
  pipeStateIndicator,
  schedulerStateIndicator,
  serviceLabelForArn,
  shortNameForArn,
  type ConnectableResourceGroup,
} from "@/lib/scheduler-pipes";

export function scheduleHref(groupName: string, name: string): string {
  return `/events/schedules/schedule?group=${encodeURIComponent(groupName)}&name=${encodeURIComponent(name)}`;
}

export function pipeHref(name: string): string {
  return `/events/pipes/pipe?name=${encodeURIComponent(name)}`;
}

export function refreshSchedulerPipes() {
  void mutate((key) => {
    const p = Array.isArray(key) ? key[0] : key;
    return typeof p === "string" && (p.startsWith("/api/events/") || p.startsWith("/api/overview"));
  });
}

export function copyable(value: string, label: string) {
  return (
    <CopyToClipboard
      variant="inline"
      textToCopy={value}
      copyButtonAriaLabel={`Copy ${label}`}
      copySuccessText={`${label} copied`}
      copyErrorText={`Failed to copy ${label}`}
    />
  );
}

export function SchedulerStateBadge({ state }: { state: string }) {
  const ind = schedulerStateIndicator(state);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function PipeStateBadge({ state }: { state: string }) {
  const ind = pipeStateIndicator(state);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function TargetArnLink({ arn }: { arn?: string }) {
  if (!arn) return <span>-</span>;
  const href = consoleHrefForTargetArn(arn);
  const svc = serviceLabelForArn(arn);
  const name = shortNameForArn(arn);
  return (
    <SpaceBetween direction="horizontal" size="xxs" alignItems="center">
      <Badge>{svc}</Badge>
      {href ? <ConsoleLink href={href}>{name}</ConsoleLink> : <span>{name}</span>}
    </SpaceBetween>
  );
}

export function targetSelectOptions(resources?: ConnectableResourceGroup) {
  if (!resources) return [];
  const groups = [
    { label: "SQS queues", items: resources.queues },
    { label: "SNS topics", items: resources.topics },
    { label: "Lambda functions", items: resources.functions },
    { label: "Step Functions state machines", items: resources.stateMachines },
    { label: "EventBridge event buses", items: resources.eventBuses },
    { label: "Kinesis data streams", items: resources.kinesisStreams },
    { label: "Data Firehose delivery streams", items: resources.firehoseStreams },
  ];
  return groups
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      label: g.label,
      options: g.items.map((item) => ({ value: item.arn, label: item.name, description: item.arn })),
    }));
}

export function pipeSourceSelectOptions(resources?: ConnectableResourceGroup) {
  if (!resources) return [];
  const groups = [
    { label: "SQS queues", items: resources.queues },
    { label: "Kinesis data streams", items: resources.kinesisStreams },
    { label: "DynamoDB streams", items: resources.dynamoStreams },
  ];
  return groups
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      label: g.label,
      options: g.items.map((item) => ({ value: item.arn, label: item.name, description: item.arn })),
    }));
}
