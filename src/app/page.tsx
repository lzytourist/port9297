"use client";

import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { regionName } from "@/lib/regions";

interface Identity {
  account: string;
  arn: string;
  userId: string;
  region: string;
}

function KeyValue({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

export default function ConsoleHome() {
  const { port, region } = useInstance();
  const { data: identity, error, isLoading } = useApi<Identity>("/api/whoami");

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Practice cloud services locally against AWS Emulator, with no account and no bill."
        >
          Console home
        </Header>
      }
    >
      <Container header={<Header variant="h2">Connected emulator</Header>}>
        {!port ? (
          <StatusIndicator type="stopped">No emulator is running.</StatusIndicator>
        ) : (
          <ColumnLayout columns={4} variant="text-grid">
            <KeyValue label="Endpoint">https://127.0.0.1:{port}</KeyValue>
            <KeyValue label="Status">
              {isLoading ? (
                <StatusIndicator type="loading">Checking</StatusIndicator>
              ) : error ? (
                <StatusIndicator type="error">{error.message}</StatusIndicator>
              ) : (
                <StatusIndicator type="success">Connected</StatusIndicator>
              )}
            </KeyValue>
            <KeyValue label="Account ID">{identity?.account ?? "-"}</KeyValue>
            <KeyValue label="Region">
              {regionName(region)} ({region})
            </KeyValue>
            <KeyValue label="Signed in as">{identity?.arn ?? "-"}</KeyValue>
          </ColumnLayout>
        )}
      </Container>
    </ContentLayout>
  );
}
