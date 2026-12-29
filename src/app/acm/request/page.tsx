"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { acmCrumbs, certHref, refreshAcm } from "@/components/acm";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  ACM_KEY_ALGORITHMS,
  requestCertificateError,
  type AcmKeyAlgorithm,
  type AcmValidationMethod,
  type TagPair,
} from "@/lib/acm";

export default function RequestCertificatePage() {
  useBreadcrumbs(acmCrumbs({ text: "Request certificate", href: "/acm/request" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const [domainName, setDomainName] = useState("");
  const [sans, setSans] = useState<string[]>([]);
  const [validationMethod, setValidationMethod] = useState<AcmValidationMethod>("DNS");
  const [keyAlgorithm, setKeyAlgorithm] = useState<AcmKeyAlgorithm>("RSA_2048");
  const [transparencyLogging, setTransparencyLogging] = useState(true);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const cleanSans = sans.map((s) => s.trim()).filter(Boolean);
    const problem = requestCertificateError({ domainName, subjectAlternativeNames: cleanSans });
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
            action: "request",
            domainName: domainName.trim(),
            subjectAlternativeNames: cleanSans,
            validationMethod,
            keyAlgorithm,
            transparencyLogging,
            tags: tags.filter((t) => t.key.trim()),
          }),
        }),
      `Requested certificate for ${domainName.trim()}.`,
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
          description="Request a public SSL/TLS certificate. Choose DNS validation to automatically issue the certificate using a matching Route 53 hosted zone."
        >
          Request public certificate
        </Header>
      }
      errorText={error}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/acm")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Request
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Domain names</Header>}>
          <SpaceBetween size="m">
            <FormField
              label="Fully qualified domain name"
              description="Enter a domain name such as cdn.example.com or a wildcard such as *.example.com."
            >
              <Input
                value={domainName}
                onChange={({ detail }) => setDomainName(detail.value)}
                placeholder="cdn.example.com"
              />
            </FormField>

            {sans.map((san, idx) => (
              <FormField key={idx} label={`Additional domain name ${idx + 1}`}>
                <SpaceBetween direction="horizontal" size="xs">
                  <Input
                    value={san}
                    onChange={({ detail }) => setSans((prev) => prev.map((v, i) => (i === idx ? detail.value : v)))}
                    placeholder="*.example.com"
                  />
                  <Button onClick={() => setSans((prev) => prev.filter((_, i) => i !== idx))}>Remove</Button>
                </SpaceBetween>
              </FormField>
            ))}

            <Button iconName="add-plus" onClick={() => setSans((prev) => [...prev, ""])}>
              Add another name to this certificate
            </Button>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Validation method</Header>}>
          <SpaceBetween size="m">
            <RadioGroup
              value={validationMethod}
              onChange={({ detail }) => setValidationMethod(detail.value as AcmValidationMethod)}
              items={[
                {
                  value: "DNS",
                  label: "DNS validation - recommended",
                  description:
                    "Adds CNAME validation records to your Route 53 hosted zone. aws-emulator verifies them automatically and issues the certificate.",
                },
                {
                  value: "EMAIL",
                  label: "Email validation",
                  description: "Uses email-based validation metadata (remains pending validation unless validated).",
                },
              ]}
            />
            {validationMethod === "DNS" && (
              <Alert type="info">
                After requesting, open the certificate detail page and click <b>Create records in Route 53</b> to upsert
                the CNAME records and issue the certificate automatically.
              </Alert>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Key algorithm & options</Header>}>
          <SpaceBetween size="m">
            <FormField label="Key algorithm">
              <Select
                selectedOption={{ label: keyAlgorithm, value: keyAlgorithm }}
                onChange={({ detail }) => setKeyAlgorithm((detail.selectedOption.value as AcmKeyAlgorithm) ?? "RSA_2048")}
                options={ACM_KEY_ALGORITHMS.map((alg) => ({ label: alg, value: alg }))}
              />
            </FormField>
            <Checkbox
              checked={transparencyLogging}
              onChange={({ detail }) => setTransparencyLogging(detail.checked)}
            >
              Enable Certificate Transparency logging
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
