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
import Textarea from "@cloudscape-design/components/textarea";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { acmCrumbs, certHref, refreshAcm } from "@/components/acm";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { importCertificateError, type TagPair } from "@/lib/acm";

export default function ImportCertificatePage() {
  useBreadcrumbs(acmCrumbs({ text: "Import certificate", href: "/acm/import" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const [sampleDomain, setSampleDomain] = useState("cdn.app.local");
  const [certificatePem, setCertificatePem] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [certificateChainPem, setCertificateChainPem] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [error, setError] = useState<string | null>(null);

  const generateSample = async () => {
    setError(null);
    setBusy(true);
    const res = await run(
      () =>
        api<{ certificatePem: string; privateKeyPem: string }>("/api/acm/certificates", {
          method: "POST",
          body: JSON.stringify({
            action: "generate-self-signed",
            domainName: sampleDomain.trim() || "cdn.app.local",
          }),
        }),
      "Generated sample self-signed RSA-2048 PEM pair.",
    );
    setBusy(false);
    if (res.ok) {
      setCertificatePem(res.value.certificatePem);
      setPrivateKeyPem(res.value.privateKeyPem);
    }
  };

  const submit = async () => {
    const problem = importCertificateError({ certificatePem, privateKeyPem });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    const res = await run(
      () =>
        api<{ arn: string }>("/api/acm/certificates", {
          method: "POST",
          body: JSON.stringify({
            action: "import",
            certificatePem,
            privateKeyPem,
            certificateChainPem: certificateChainPem.trim() || undefined,
            tags: tags.filter((t) => t.key.trim()),
          }),
        }),
      "Imported certificate into ACM.",
    );
    setBusy(false);
    if (res.ok && res.value.arn) {
      refreshAcm();
      router.push(certHref(res.value.arn));
    }
  };

  return (
    <Form
      header={
        <Header
          variant="h1"
          description="Import a PEM-encoded X.509 certificate and private key, or generate a local self-signed RSA-2048 certificate in one click."
        >
          Import a certificate
        </Header>
      }
      errorText={error}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/acm")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Import
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container
          header={
            <Header
              variant="h2"
              description="Generate a valid RSA-2048 self-signed PEM pair locally so you can test CloudFront custom HTTPS certificates immediately."
            >
              Quick local self-signed generator
            </Header>
          }
        >
          <SpaceBetween direction="horizontal" size="s">
            <Input
              value={sampleDomain}
              onChange={({ detail }) => setSampleDomain(detail.value)}
              placeholder="cdn.app.local"
            />
            <Button loading={busy} onClick={() => void generateSample()}>
              Generate sample self-signed PEM
            </Button>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Certificate PEM material</Header>}>
          <SpaceBetween size="m">
            <FormField label="Certificate body" description="PEM-encoded certificate (-----BEGIN CERTIFICATE-----).">
              <Textarea
                rows={7}
                value={certificatePem}
                onChange={({ detail }) => setCertificatePem(detail.value)}
                placeholder="-----BEGIN CERTIFICATE-----"
              />
            </FormField>

            <FormField label="Certificate private key" description="Unencrypted PEM-encoded private key.">
              <Textarea
                rows={7}
                value={privateKeyPem}
                onChange={({ detail }) => setPrivateKeyPem(detail.value)}
                placeholder="-----BEGIN PRIVATE KEY-----"
              />
            </FormField>

            <FormField label="Certificate chain - optional" description="PEM-encoded intermediate/root chain.">
              <Textarea
                rows={4}
                value={certificateChainPem}
                onChange={({ detail }) => setCertificateChainPem(detail.value)}
                placeholder="-----BEGIN CERTIFICATE-----"
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
