"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { refreshVpc, vpcCrumbs } from "@/components/vpc";
import { api } from "@/lib/api";
import { MAX_TAGS } from "@/lib/ec2";
import { tagsError, type TagPair } from "@/lib/vpc";

export default function AllocateElasticIpPage() {
  useBreadcrumbs(vpcCrumbs("elastic-ips", { text: "Allocate Elastic IP address", href: "/vpc/elastic-ips/allocate" }));
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const [tags, setTags] = useState<TagPair[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = tagsError(tags);
  const submit = async () => {
    if (problem) return;
    setBusy(true);
    const r = await run(() => api<{ allocationId: string; publicIp: string }>("/api/vpc/addresses", { method: "POST", body: JSON.stringify({ tags }) }), (x) => `Elastic IP address allocated successfully. Elastic IP address ${x.publicIp}`, { successPath: "/vpc/elastic-ips", inlineError: true });
    setBusy(false);
    if (!r.ok) return setFailure(r.error);
    await refreshVpc();
    router.push("/vpc/elastic-ips");
  };
  return (
    <Form
      header={<Header variant="h1" description="Allocate an Elastic IP address by selecting the public IPv4 address pool from which the public IP address is to be allocated.">Allocate Elastic IP address</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/vpc/elastic-ips")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Allocate
          </Button>
        </SpaceBetween>
      }
      errorText={problem ?? undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Elastic IP address settings</Header>}>
          <SpaceBetween size="l">
            <FormField label="Network border group">
              <Select selectedOption={{ value: region, label: region }} options={[{ value: region, label: region }]} onChange={() => undefined} />
            </FormField>
            <FormField label="Public IPv4 address pool">
              <RadioGroup
                value="amazon"
                onChange={() => undefined}
                items={[
                  { value: "amazon", label: "Amazon's pool of IPv4 addresses" },
                  { value: "byoip", label: "Public IPv4 address that you bring to your AWS account", disabled: true, description: "Option disabled because no pools found." },
                  { value: "coip", label: "Customer-owned pool of IPv4 addresses", disabled: true, description: "Option disabled because no customer owned pools found." },
                  { value: "ipam", label: "Allocate using an IPv4 IPAM pool", disabled: true, description: "IPAM isn't available in the emulator." },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
