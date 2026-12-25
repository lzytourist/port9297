"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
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
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Textarea from "@cloudscape-design/components/textarea";
import CodeEditor from "@/components/CodeEditor";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { topicCrumbs, topicPath, useTopic } from "@/components/sns";
import { api } from "@/lib/api";
import { CUSTOM_PAYLOAD_TEMPLATE, defaultPublishInput, publishError, topicHref, utf8Size, type PublishAttributeType, type PublishInput, type TopicDetails } from "@/lib/sns";

export default function PublishPage() {
  const name = decodeURIComponent(useParams<{ topic: string }>().topic);
  const { data, error } = useTopic(name);
  useBreadcrumbs(topicCrumbs(name, { text: "Publish message", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the topic">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading topic</StatusIndicator>;
  return <Publish topic={data} />;
}

function Publish({ topic }: { topic: TopicDetails }) {
  const router = useRouter();
  const run = useAction();
  const [m, setM] = useState<PublishInput>(defaultPublishInput);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const fifo = topic.type === "fifo";
  const contentBased = topic.attributes.ContentBasedDeduplication === "true";
  const problem = publishError(m, { type: topic.type, contentBasedDeduplication: contentBased });
  const setAttr = (i: number, patch: Partial<PublishInput["attributes"][number]>) => setM({ ...m, attributes: m.attributes.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  return (
    <ContentLayout header={<Header variant="h1">Publish message to topic</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(topicHref(topic.name))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () => api<{ messageId: string }>(topicPath(topic.name, "publish"), { method: "POST", body: JSON.stringify({ message: m }) }),
                  (r) => `Message published to topic ${topic.name} successfully. Message ID: ${r.messageId}`,
                  { successPath: topicHref(topic.name), inlineError: true },
                );
                setBusy(false);
                if (done.ok) router.push(topicHref(topic.name));
                else setError(done.error);
              }}
            >
              Publish message
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Message details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Topic ARN">
                <Input value={topic.arn} readOnly />
              </FormField>
              <FormField label="Subject - optional" description="Used as the subject line of email notifications." constraintText="Up to 100 printable characters, without line breaks.">
                <Input value={m.subject} placeholder="Enter a subject" onChange={({ detail }) => setM({ ...m, subject: detail.value })} />
              </FormField>
              <FormField
                label={fifo ? "Message group ID" : "Message group ID - optional"}
                description={fifo ? "Messages in the same group are delivered in order." : "Forwarded only to Amazon SQS FIFO subscriptions."}
                constraintText="Up to 128 characters."
              >
                <Input value={m.groupId} placeholder="Enter a message group ID" onChange={({ detail }) => setM({ ...m, groupId: detail.value })} />
              </FormField>
              {fifo && (
                <FormField
                  label={contentBased ? "Message deduplication ID - optional" : "Message deduplication ID"}
                  description={contentBased ? "The topic uses content-based deduplication, so this is optional." : "Messages with the same ID sent within 5 minutes are delivered once."}
                  constraintText="Up to 128 characters."
                >
                  <Input value={m.deduplicationId} placeholder="Enter a message deduplication ID" onChange={({ detail }) => setM({ ...m, deduplicationId: detail.value })} />
                </FormField>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Message body</Header>}>
            <SpaceBetween size="l">
              <FormField label="Message structure">
                <RadioGroup
                  value={m.bodyMode}
                  onChange={({ detail }) => {
                    const bodyMode = detail.value as PublishInput["bodyMode"];
                    setM({ ...m, bodyMode, body: bodyMode === "custom" && !m.body ? CUSTOM_PAYLOAD_TEMPLATE : m.body });
                  }}
                  items={[
                    { value: "identical", label: "Identical payload for all delivery protocols", description: "The same message is sent to every subscription." },
                    { value: "custom", label: "Custom payload for each delivery protocol", description: "A JSON object with a message for each protocol, and a default for the rest." },
                  ]}
                />
              </FormField>
              {m.bodyMode === "identical" ? (
                <FormField label="Message body to send to the endpoint" constraintText={`${utf8Size(m.body)} bytes. Up to 256 KiB, with the attributes.`}>
                  <Textarea value={m.body} rows={8} placeholder="Enter the message" onChange={({ detail }) => setM({ ...m, body: detail.value })} />
                </FormField>
              ) : (
                <FormField label="Message body to send to the endpoint" description="The JSON object needs a default key.">
                  <CodeEditor ariaLabel="Message body to send to the endpoint" value={m.body} onChange={(body) => setM({ ...m, body })} rows={12} />
                </FormField>
              )}
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Typed metadata that subscription filter policies can match.">Message attributes</Header>}>
            <AttributeEditor
              items={m.attributes}
              addButtonText="Add attribute"
              removeButtonText="Remove"
              disableAddButton={m.attributes.length >= 10}
              onAddButtonClick={() => setM({ ...m, attributes: [...m.attributes, { name: "", type: "String", value: "" }] })}
              onRemoveButtonClick={({ detail }) => setM({ ...m, attributes: m.attributes.filter((_, i) => i !== detail.itemIndex) })}
              empty="This message has no attributes."
              definition={[
                {
                  label: "Type",
                  control: (a, i) => (
                    <Select
                      selectedOption={{ value: a.type, label: a.type }}
                      options={(["String", "String.Array", "Number", "Binary"] as PublishAttributeType[]).map((t) => ({ value: t, label: t }))}
                      onChange={({ detail }) => setAttr(i, { type: detail.selectedOption.value as PublishAttributeType })}
                    />
                  ),
                },
                { label: "Name", control: (a, i) => <Input value={a.name} placeholder="Enter name" onChange={({ detail }) => setAttr(i, { name: detail.value })} /> },
                {
                  label: "Value",
                  control: (a, i) => (
                    <Input
                      value={a.value}
                      placeholder={a.type === "String.Array" ? '["soccer", "rugby"]' : a.type === "Binary" ? "Base64-encoded value" : "Enter value"}
                      onChange={({ detail }) => setAttr(i, { value: detail.value })}
                    />
                  ),
                },
              ]}
            />
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
