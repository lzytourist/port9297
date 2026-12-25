"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { detailsHref, groupCrumbs, refreshGroup } from "@/components/logs";
import { TestPattern } from "@/components/logs-events";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { filterNameError } from "@/lib/logs";

/** Log formats offered to help write the pattern, with an example pattern each. */
const LOG_FORMATS = [
  { value: "other", label: "Other", example: "" },
  { value: "json", label: "JSON", example: '{ $.level = "error" }' },
  { value: "space", label: "Space Delimited", example: "[ip, user, username, timestamp, request, status_code = 5*, bytes]" },
  { value: "vpc", label: "Amazon VPC Flow Logs", example: "[version, account_id, interface_id, srcaddr, dstaddr, srcport, dstport, protocol, packets, bytes, start, end, action = REJECT, log_status]" },
  { value: "cloudtrail", label: "AWS CloudTrail", example: '{ $.errorCode = "AccessDenied" }' },
];

export default function SubscriptionFilterPage() {
  return (
    <Suspense>
      <SubscriptionFilter />
    </Suspense>
  );
}

interface Option {
  name: string;
  arn: string;
}

function SubscriptionFilter() {
  const params = useSearchParams();
  const group = params.get("name") ?? "";
  const kinesis = params.get("type") === "kinesis";
  const title = kinesis ? "Create Kinesis subscription filter" : "Create Lambda subscription filter";
  useBreadcrumbs(groupCrumbs(group, { text: title, href: "#" }));
  const router = useRouter();
  const run = useAction();
  const functions = useApi<{ functions: Option[] }>(kinesis ? null : "/api/lambda/functions");
  const streams = useApi<{ streams: Option[] }>(kinesis ? "/api/dynamodb/resources?type=kinesis" : null);
  const roles = useApi<{ roles: Option[] }>(kinesis ? "/api/iam/roles" : null);
  const [destination, setDestination] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [distribution, setDistribution] = useState<"ByLogStream" | "Random">("ByLogStream");
  const [format, setFormat] = useState("other");
  const [pattern, setPattern] = useState("");
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = detailsHref(group, "subscription-filters");
  const targets = kinesis ? (streams.data?.streams ?? []) : (functions.data?.functions ?? []);
  const problem =
    (!destination ? (kinesis ? "Choose a Kinesis data stream." : "Choose a Lambda function.") : null) ??
    (kinesis && !roleArn ? "Choose the IAM role that lets CloudWatch Logs write to the stream." : null) ??
    filterNameError(name, "Subscription filter name");
  const option = (o: Option) => ({ value: o.arn, label: o.name, description: o.arn });
  return (
    <ContentLayout header={<Header variant="h1">{title}</Header>}>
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
                const filter = { name, pattern, destinationArn: destination, roleArn: kinesis ? roleArn : undefined, distribution: kinesis ? distribution : undefined };
                const done = await run(() => api("/api/logs/subscription-filters", { method: "POST", body: JSON.stringify({ group, filter }) }), `The subscription filter ${name} was created. Matching events now stream to the destination.`, {
                  successPath: "/logs/groups/details",
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshGroup(group);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Start streaming
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Choose destination</Header>}>
            <SpaceBetween size="l">
              <FormField label={kinesis ? "Kinesis data stream" : "Lambda function"}>
                <Select
                  statusType={(kinesis ? streams.isLoading : functions.isLoading) ? "loading" : "finished"}
                  placeholder={kinesis ? "Choose a data stream" : "Choose a function"}
                  empty={kinesis ? "No Kinesis data streams" : "No Lambda functions"}
                  filteringType="auto"
                  selectedOption={targets.find((o) => o.arn === destination) ? option(targets.find((o) => o.arn === destination)!) : null}
                  options={targets.map(option)}
                  onChange={({ detail }) => setDestination(detail.selectedOption.value!)}
                />
              </FormField>
              {kinesis ? (
                <SpaceBetween size="l">
                  <FormField label="Select an existing role" description="CloudWatch Logs assumes this role to put records into the stream. Its trust policy must allow logs.amazonaws.com.">
                    <Select
                      statusType={roles.isLoading ? "loading" : "finished"}
                      placeholder="Choose a role"
                      filteringType="auto"
                      selectedOption={roles.data?.roles.find((r) => r.arn === roleArn) ? option(roles.data.roles.find((r) => r.arn === roleArn)!) : null}
                      options={(roles.data?.roles ?? []).map(option)}
                      onChange={({ detail }) => setRoleArn(detail.selectedOption.value!)}
                    />
                  </FormField>
                  <FormField label="Distribution method" description="How log events are spread across the stream's shards.">
                    <RadioGroup
                      value={distribution}
                      onChange={({ detail }) => setDistribution(detail.value as typeof distribution)}
                      items={[
                        { value: "ByLogStream", label: "By log stream", description: "Events from one log stream go to the same shard." },
                        { value: "Random", label: "Random", description: "Events are spread evenly across shards." },
                      ]}
                    />
                  </FormField>
                </SpaceBetween>
              ) : (
                <Alert type="info">CloudWatch Logs needs permission to invoke the function. The console adds that permission to the function&apos;s resource-based policy for you.</Alert>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Configure log format and filters</Header>}>
            <SpaceBetween size="l">
              <FormField label="Log format" description="Choosing a format suggests a pattern for it.">
                <Select
                  selectedOption={LOG_FORMATS.find((x) => x.value === format)!}
                  options={LOG_FORMATS}
                  onChange={({ detail }) => {
                    const f = LOG_FORMATS.find((x) => x.value === detail.selectedOption.value)!;
                    setFormat(f.value);
                    if (f.example && !pattern) setPattern(f.example);
                  }}
                />
              </FormField>
              <FormField label="Subscription filter pattern" description="Only matching events are delivered. Leave empty to deliver every event.">
                <Input value={pattern} placeholder="For example: ERROR" onChange={({ detail }) => setPattern(detail.value)} />
              </FormField>
              <FormField label="Subscription filter name" constraintText="Up to 512 characters. Can't contain : or *.">
                <Input value={name} placeholder="Enter a name" onChange={({ detail }) => setName(detail.value)} />
              </FormField>
            </SpaceBetween>
          </Container>
          <TestPattern group={group} pattern={pattern} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
