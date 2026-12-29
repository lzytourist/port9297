"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Toggle from "@cloudscape-design/components/toggle";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { acmCrumbs, AcmStatusBadge, AcmTagsTab, certHref, copyable, refreshAcm } from "@/components/acm";
import { zoneHref } from "@/components/route53";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type { CertificateDetails, DomainValidationItem } from "@/lib/acm";
import { formatDate } from "@/lib/format";

export default function CertificateDetailPage() {
  return (
    <Suspense>
      <CertificateDetailView />
    </Suspense>
  );
}

function resourceHref(arn: string): string | null {
  if (arn.includes(":cloudfront::") && arn.includes(":distribution/")) {
    const id = arn.split(":distribution/")[1];
    if (id) return `/cloudfront/distributions/distribution?id=${encodeURIComponent(id)}`;
  }
  return null;
}

function CertificateDetailView() {
  const params = useSearchParams();
  const arn = params.get("arn") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: cert, isLoading, mutate } = useApi<CertificateDetails>(
    arn ? `/api/acm/certificate?arn=${encodeURIComponent(arn)}` : null,
    {
      refreshInterval: (latest) => (latest?.status === "PENDING_VALIDATION" ? 1500 : 0),
    },
  );

  useBreadcrumbs(acmCrumbs({ text: cert?.domainName || cert?.id || "Certificate", href: certHref(arn) }));

  if (!arn) return <Alert type="warning">No certificate ARN specified.</Alert>;
  if (isLoading && !cert) return <Box padding="l">Loading certificate…</Box>;
  if (!cert) return <Alert type="error">Certificate not found.</Alert>;

  const hasDnsValidation = cert.domainValidations.some((d) => Boolean(d.cnameName && d.cnameValue));
  const hasMatchedZone = cert.domainValidations.some((d) => Boolean(d.matchedZoneId));

  const createInRoute53 = async () => {
    setBusy(true);
    const res = await run(
      () =>
        api<{ createdCount: number; zonesUpdated: string[] }>("/api/acm/certificate", {
          method: "PATCH",
          body: JSON.stringify({ arn: cert.arn, kind: "validate-route53" }),
        }),
      (v) => `Created ${v.createdCount} DNS validation record(s) in Route 53.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshAcm();
      void mutate();
    }
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={cert.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {cert.domainName || cert.id}
      </Header>

      {cert.status === "PENDING_VALIDATION" && hasDnsValidation && (
        <Alert
          type="info"
          header="Pending DNS validation"
          action={
            hasMatchedZone ? (
              <Button variant="primary" loading={busy} onClick={() => void createInRoute53()}>
                Create records in Route 53
              </Button>
            ) : (
              <Button onClick={() => router.push("/route53/hosted-zones/create")}>
                Create Route 53 hosted zone
              </Button>
            )
          }
        >
          {hasMatchedZone
            ? "Matching Route 53 hosted zone(s) found. Click Create records in Route 53 to upsert the CNAME validation records — aws-emulator will automatically issue this certificate within a few seconds."
            : "Create a Route 53 hosted zone for this domain first, or add the CNAME records below to your DNS zone."}
        </Alert>
      )}

      <Container header={<Header variant="h2">Certificate status</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Status">
            <AcmStatusBadge status={cert.status} />
          </Field>
          <Field label="Certificate ID">{copyable(cert.id, "Certificate ID")}</Field>
          <Field label="ARN">{copyable(cert.arn, "ARN")}</Field>
          <Field label="Type">{cert.type === "IMPORTED" ? "Imported" : "Amazon issued"}</Field>
          <Field label="Key algorithm">{cert.keyAlgorithm}</Field>
          <Field label="Signature algorithm">{cert.signatureAlgorithm || "-"}</Field>
          <Field label="Issuer">{cert.issuer || "-"}</Field>
          <Field label="Created at">{cert.createdAt ? formatDate(cert.createdAt) : "-"}</Field>
          <Field label="Issued / Expires">
            {cert.issuedAt ? formatDate(cert.issuedAt) : "-"} / {cert.notAfter ? formatDate(cert.notAfter) : "-"}
          </Field>
          <Field label="In use by">
            {cert.inUseBy.length ? (
              <SpaceBetween size="xxs">
                {cert.inUseBy.map((u) => {
                  const href = resourceHref(u);
                  return href ? (
                    <ConsoleLink key={u} href={href}>
                      {u}
                    </ConsoleLink>
                  ) : (
                    <Box key={u} variant="code">
                      {u}
                    </Box>
                  );
                })}
              </SpaceBetween>
            ) : (
              "Not associated with any resource"
            )}
          </Field>
          <Field label="Certificate Transparency logging">
            <Toggle
              checked={cert.transparencyLogging}
              disabled={cert.type === "IMPORTED" || busy}
              onChange={async ({ detail }) => {
                setBusy(true);
                await run(
                  () =>
                    api("/api/acm/certificate", {
                      method: "PATCH",
                      body: JSON.stringify({ arn: cert.arn, kind: "transparency", enabled: detail.checked }),
                    }),
                  "Updated Certificate Transparency logging preference.",
                );
                setBusy(false);
                void mutate();
              }}
            >
              {cert.transparencyLogging ? "Enabled" : "Disabled"}
            </Toggle>
          </Field>
        </ColumnLayout>
      </Container>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${cert.domainValidations.length})`}
            actions={
              hasDnsValidation ? (
                <Button disabled={!hasMatchedZone} loading={busy} onClick={() => void createInRoute53()}>
                  Create records in Route 53
                </Button>
              ) : undefined
            }
          >
            Domains
          </Header>
        }
      >
        <Table<DomainValidationItem>
          variant="embedded"
          items={cert.domainValidations}
          columnDefinitions={[
            { id: "domain", header: "Domain", cell: (d) => d.domainName },
            { id: "status", header: "Status", cell: (d) => <AcmStatusBadge status={d.validationStatus} /> },
            { id: "method", header: "Type", cell: (d) => d.validationMethod },
            {
              id: "cnameName",
              header: "CNAME name",
              cell: (d) => (d.cnameName ? copyable(d.cnameName, "CNAME name") : "-"),
            },
            {
              id: "cnameValue",
              header: "CNAME value",
              cell: (d) => (d.cnameValue ? copyable(d.cnameValue, "CNAME value") : "-"),
            },
            {
              id: "zone",
              header: "Route 53 hosted zone",
              cell: (d) =>
                d.matchedZoneId ? (
                  <ConsoleLink href={zoneHref(d.matchedZoneId)}>{d.matchedZoneName || d.matchedZoneId}</ConsoleLink>
                ) : (
                  <Box color="text-status-inactive">No matching zone</Box>
                ),
            },
          ]}
          empty="No domain validation records (imported certificate)."
        />
      </Container>

      <Tabs
        tabs={[
          {
            id: "pem",
            label: "Certificate PEM",
            content: (
              <Container header={<Header variant="h2">PEM-encoded certificate</Header>}>
                {cert.certificatePem ? (
                  <SpaceBetween size="m">
                    <Box variant="code">
                      <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{cert.certificatePem}</pre>
                    </Box>
                    {cert.certificateChainPem && (
                      <Box variant="code">
                        <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{cert.certificateChainPem}</pre>
                      </Box>
                    )}
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary">
                    Certificate PEM material becomes available once validation completes and the certificate is issued.
                  </Box>
                )}
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${cert.tags.length})`,
            content: <AcmTagsTab arn={cert.arn} tags={cert.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete certificate ${cert.domainName || cert.id}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () =>
              api("/api/acm/certificate", {
                method: "DELETE",
                body: JSON.stringify({ arn: cert.arn }),
              }),
            `Deleted certificate ${cert.domainName || cert.id}.`,
          );
          if (res.ok) {
            refreshAcm();
            router.push("/acm");
          }
        }}
      >
        This permanently deletes certificate <b>{cert.id}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
