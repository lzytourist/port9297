"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { createKeyPair, DEFAULT_KEY_PAIR, ec2Crumbs, KeyPairFields } from "@/components/ec2";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { keyPairNameError, MAX_TAGS, tagsError } from "@/lib/ec2";

export default function CreateKeyPairPage() {
  useBreadcrumbs(ec2Crumbs("key-pairs", { text: "Create key pair", href: "/ec2/key-pairs/create" }));
  const router = useRouter();
  const run = useAction();
  const [f, setF] = useState(DEFAULT_KEY_PAIR);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = keyPairNameError(f.name) ?? tagsError(f.tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await createKeyPair(run, f, "/ec2/key-pairs");
    setBusy(false);
    if (r.ok) {
      await invalidate("/api/ec2/dashboard");
      router.push("/ec2/key-pairs");
    } else setFailure(r.error);
  };
  return (
    <Form
      header={<Header variant="h1" description="A key pair, consisting of a private key and a public key, is a set of security credentials that you use to prove your identity when connecting to an instance.">Create key pair</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/key-pairs")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create key pair
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Key pair</Header>}>
          <KeyPairFields value={f} set={setF} touched={touched} />
        </Container>
        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={MAX_TAGS} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
