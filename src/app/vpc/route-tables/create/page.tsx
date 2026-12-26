"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, routeTableHref, VpcSelect, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { tagsError, type TagPair } from "@/lib/vpc";

export default function CreateRouteTablePage() {
  return (
    <Suspense>
      <CreateRouteTable />
    </Suspense>
  );
}

function CreateRouteTable() {
  useBreadcrumbs(vpcCrumbs("route-tables", { text: "Create route table", href: "/vpc/route-tables/create" }));
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [vpcId, setVpcId] = useState(useSearchParams().get("vpc") ?? "");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = !vpcId ? "Choose a VPC." : name.length > 256 ? "The name can have up to 256 characters." : tagsError(tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(() => api<{ id: string }>("/api/vpc/route-tables", { method: "POST", body: JSON.stringify({ name, vpcId, tags }) }), (x) => `Route table ${x.id}${name ? ` / ${name}` : ""} was created successfully.`, { inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push(routeTableHref(r.value.id));
  };
  return (
    <Form
      header={<Header variant="h1" description="A route table specifies how packets are forwarded between the subnets within your VPC, the internet, and your VPN connection.">Create route table</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/route-tables")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create route table
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Route table settings</Header>}>
          <SpaceBetween size="m">
            <FormField label={<>Name - <i>optional</i></>} description="Create a tag with a key of 'Name' and a value that you specify.">
              <Input value={name} placeholder="my-route-table-01" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="VPC" description="The VPC to use for this route table." errorText={touched && !vpcId ? "Choose a VPC." : undefined}>
              <VpcSelect value={vpcId} onChange={setVpcId} invalid={touched && !vpcId} />
            </FormField>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS - 1} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
