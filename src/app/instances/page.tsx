"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { useInstance, type EmulatorInstance } from "@/components/InstanceProvider";
import { api, ApiRequestError } from "@/lib/api";

export default function InstancesPage() {
  const router = useRouter();
  const { instances, instancesLoading, port: activePort, selectPort, refreshInstances } = useInstance();
  const [selected, setSelected] = useState<EmulatorInstance[]>([]);
  const [startOpen, setStartOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = selected[0] ? instances.find((i) => i.port === selected[0].port) : undefined;

  async function stop(instance: EmulatorInstance) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/instances/${instance.port}`, { method: "DELETE" });
      setSelected([]);
      await refreshInstances();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="AWS Emulator keeps everything in memory. Stopping an emulator deletes all of its resources."
        >
          Emulators
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error && (
          <Alert type="error" dismissible onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}
        <Table
          loading={instancesLoading}
          loadingText="Looking for emulators"
          items={instances}
          trackBy="port"
          selectionType="single"
          selectedItems={current ? [current] : []}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
          header={
            <Header
              counter={`(${instances.length})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button
                    disabled={!current || current.status !== "running" || current.port === activePort}
                    onClick={() => current && selectPort(current.port)}
                  >
                    Use this emulator
                  </Button>
                  <Button
                    disabled={!current?.managed || busy}
                    loading={busy}
                    onClick={() => current && stop(current)}
                  >
                    Stop
                  </Button>
                  <Button onClick={() => router.push("/snapshots")}>
                    Snapshots &amp; reset
                  </Button>
                  <Button variant="primary" onClick={() => setStartOpen(true)}>
                    Start emulator
                  </Button>
                </SpaceBetween>
              }
            >
              Emulators
            </Header>
          }
          columnDefinitions={[
            {
              id: "port",
              header: "Port",
              cell: (i) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <span>{i.port}</span>
                  {i.port === activePort && <StatusIndicator type="info">In use</StatusIndicator>}
                </SpaceBetween>
              ),
            },
            { id: "endpoint", header: "Endpoint", cell: (i) => i.endpoint },
            {
              id: "status",
              header: "Status",
              cell: (i) =>
                i.status === "running" ? (
                  <StatusIndicator type="success">Running</StatusIndicator>
                ) : (
                  <StatusIndicator type="stopped">Not responding</StatusIndicator>
                ),
            },
            {
              id: "managed",
              header: "Started by",
              cell: (i) => (i.managed ? "This console" : "Outside this console"),
            },
            {
              id: "startedAt",
              header: "Started",
              cell: (i) => (i.startedAt ? new Date(i.startedAt).toLocaleString() : "-"),
            },
          ]}
          empty={
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xs">
                <b>No emulators found</b>
                <Box variant="p" color="inherit">
                  Start one here, or run <code>aws-emulator --telemetry off</code> in a terminal.
                </Box>
              </SpaceBetween>
            </Box>
          }
        />
        <Alert type="info" header="About emulators started outside this console">
          The console finds every emulator through its files in <code>~/.aws/emulator</code>. It only
          stops emulators it started itself. &quot;Not responding&quot; means files were left behind,
          usually after a crash; they are replaced the next time an emulator starts on that port.
        </Alert>
      </SpaceBetween>
      <StartEmulatorModal
        visible={startOpen}
        onDismiss={() => setStartOpen(false)}
        onStarted={async (port) => {
          setStartOpen(false);
          await refreshInstances();
          selectPort(port);
        }}
      />
    </ContentLayout>
  );
}

function StartEmulatorModal(props: {
  visible: boolean;
  onDismiss: () => void;
  onStarted: (port: number) => void;
}) {
  const [port, setPort] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = port !== "" && !/^\d{1,5}$/.test(port);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      const result = await api<{ port: number }>("/api/instances", {
        method: "POST",
        body: JSON.stringify(port ? { port: Number(port) } : {}),
      });
      setPort("");
      props.onStarted(result.port);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  return (
    <Modal
      visible={props.visible}
      onDismiss={props.onDismiss}
      header="Start emulator"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={starting} disabled={invalid} onClick={start}>
              Start
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField
          label="Port"
          description="Leave empty to use any free port. The emulator's usual port is 9297."
          errorText={invalid ? "Enter a whole number from 1 to 65535." : undefined}
        >
          <Input value={port} onChange={({ detail }) => setPort(detail.value)} placeholder="Any free port" inputMode="numeric" />
        </FormField>
        <Box variant="small">Telemetry is turned off for emulators started here.</Box>
        {error && <Alert type="error">{error}</Alert>}
      </SpaceBetween>
    </Modal>
  );
}
