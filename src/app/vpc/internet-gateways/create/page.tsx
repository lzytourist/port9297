"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { usePageChrome, ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { tagsError, type TagPair } from "@/lib/vpc";

export default function CreateInternetGatewayPage() {
  useBreadcrumbs(vpcCrumbs("internet-gateways", { text: "Create internet gateway", href: "/vpc/internet-gateways/create" }));
  const router = useRouter();
  const run = useAction();
  const { flash } = usePageChrome();
  const [name, setName] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = name.length > 256 ? "The name can have up to 256 characters." : tagsError(tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(() => api<{ id: string }>("/api/vpc/internet-gateways", { method: "POST", body: JSON.stringify({ name, tags }) }), undefined, { inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    const id = r.value.id;
    flash(
      {
        type: "success",
        content: `The following internet gateway was created: ${id}${name ? ` - ${name}` : ""}. You can now attach to a VPC to enable the VPC to communicate with the internet.`,
        action: <Button onClick={() => router.push(`/vpc/internet-gateways/attach?id=${id}`)}>Attach to a VPC</Button>,
      },
      { path: "/vpc/internet-gateways" },
    );
    router.push("/vpc/internet-gateways");
  };
  return (
    <Form
      header={<Header variant="h1" description="An internet gateway is a virtual router that connects a VPC to the internet. To create a new internet gateway specify the name for the gateway below.">Create internet gateway</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/internet-gateways")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create internet gateway
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Internet gateway settings</Header>}>
          <FormField label="Name tag" description="Creates a tag with a key of 'Name' and a value that you specify.">
            <Input value={name} placeholder="my-internet-gateway-01" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
        </Container>
        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS - 1} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
