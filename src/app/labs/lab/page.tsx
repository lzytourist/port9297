"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Header from "@cloudscape-design/components/header";
import ProgressBar from "@cloudscape-design/components/progress-bar";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { GUIDED_LABS, type LabVerificationResult } from "@/lib/platform";

function GuidedLabDetailView() {
  const searchParams = useSearchParams();
  const labId = searchParams.get("id") ?? "";
  const router = useRouter();
  const run = useAction();

  const lab = GUIDED_LABS.find((l) => l.id === labId);
  useBreadcrumbs([
    { text: "Guided labs", href: "/labs" },
    { text: lab?.title ?? "Lab", href: `/labs/lab?id=${encodeURIComponent(labId)}` },
  ]);

  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<LabVerificationResult | null>(null);

  if (!lab) {
    return (
      <Alert type="error" header="Lab not found">
        Return to <Button variant="inline-link" onClick={() => router.push("/labs")}>Guided labs</Button>.
      </Alert>
    );
  }

  const handleVerify = async () => {
    setVerifying(true);
    const res = await run(
      () =>
        api<LabVerificationResult>("/api/labs", {
          method: "POST",
          body: JSON.stringify({ labId: lab.id }),
        }),
      (r) =>
        r.completed
          ? `Lab completed! All ${r.totalCount} steps passed.`
          : `Verified: ${r.passedCount} of ${r.totalCount} steps passed.`,
    );
    setVerifying(false);
    if (res.ok) setResult(res.value);
  };

  const pct = result ? Math.round((result.passedCount / Math.max(1, result.totalCount)) * 100) : 0;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={lab.summary}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => router.push("/labs")}>All labs</Button>
              <Button variant="primary" loading={verifying} onClick={() => void handleVerify()}>
                Verify progress
              </Button>
            </SpaceBetween>
          }
        >
          {lab.title}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container
          header={
            <Header
              variant="h2"
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Badge color={lab.difficulty === "Beginner" ? "green" : "blue"}>{lab.difficulty}</Badge>
                  {lab.services.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </SpaceBetween>
              }
            >
              Progress
            </Header>
          }
        >
          <ProgressBar
            value={pct}
            status={result?.completed ? "success" : "in-progress"}
            additionalInfo={
              result
                ? `${result.passedCount} of ${result.totalCount} steps verified`
                : "Complete the steps below, then click Verify progress to check live resources in your emulator."
            }
          />
        </Container>

        {result?.completed && (
          <Alert type="success" header="Congratulations — Lab complete!">
            Every step in <b>{lab.title}</b> passed live verification against your local emulator. You can save this
            architecture in <Button variant="inline-link" onClick={() => router.push("/snapshots")}>State snapshots</Button>.
          </Alert>
        )}

        {lab.steps.map((step, idx) => {
          const st = result?.steps.find((x) => x.id === step.id);
          return (
            <Container
              key={step.id}
              header={
                <Header
                  variant="h2"
                  actions={
                    <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                      {st ? (
                        <StatusIndicator type={st.passed ? "success" : "pending"}>
                          {st.passed ? "Passed" : "Not yet complete"}
                        </StatusIndicator>
                      ) : (
                        <StatusIndicator type="pending">Unchecked</StatusIndicator>
                      )}
                      <Button onClick={() => router.push(step.consoleHref)}>{step.consoleLabel}</Button>
                    </SpaceBetween>
                  }
                >
                  Step {idx + 1}: {step.title}
                </Header>
              }
            >
              <SpaceBetween size="m">
                <Box variant="p">{step.instructions}</Box>

                {st && (
                  <Alert type={st.passed ? "success" : "warning"}>
                    {st.detail}
                  </Alert>
                )}

                <Alert type="info" header={`Concept: ${step.conceptTitle}`}>
                  {step.conceptExplanation}
                </Alert>

                <ExpandableSection headerText="Show AWS CLI hint">
                  <Box variant="code">
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{step.cliHint}</pre>
                  </Box>
                </ExpandableSection>
              </SpaceBetween>
            </Container>
          );
        })}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function GuidedLabPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading lab</StatusIndicator>}>
      <GuidedLabDetailView />
    </Suspense>
  );
}
