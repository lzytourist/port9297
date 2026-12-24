"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import SpaceBetween from "@cloudscape-design/components/space-between";
import SplitPanel from "@cloudscape-design/components/split-panel";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import { useInstance } from "@/components/InstanceProvider";
import { api, CALLS_EVENT } from "@/lib/api";
import type { RecordedCall } from "@/server/recorder/recorder";

interface CallLogContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Opens the log on the most recent call of the last action. */
  showLastAction: () => void;
  /** Opens the log on a specific call. */
  showCall: (id: string) => void;
  /** Ids of the SDK calls made by the most recent console request (read at call time). */
  getLastActionCallIds: () => string[];
  /** Forgets the previous action's calls; call before starting a new action. */
  beginAction: () => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}

const CallLogContext = createContext<CallLogContextValue | null>(null);

export function CallLogProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A ref, updated synchronously when a response arrives, so code that runs right after
  // `await api(...)` already sees that request's call ids.
  const lastActionCallIds = useRef<string[]>([]);

  useEffect(() => {
    const onCalls = (event: Event) => {
      const ids = (event as CustomEvent<string[]>).detail;
      lastActionCallIds.current = ids;
      setSelectedId(ids.at(-1) ?? null);
    };
    window.addEventListener(CALLS_EVENT, onCalls);
    return () => window.removeEventListener(CALLS_EVENT, onCalls);
  }, []);

  const showCall = useCallback((id: string) => {
    setSelectedId(id);
    setOpen(true);
  }, []);
  const showLastAction = useCallback(() => {
    setSelectedId(lastActionCallIds.current.at(-1) ?? null);
    setOpen(true);
  }, []);
  const getLastActionCallIds = useCallback(() => lastActionCallIds.current, []);
  const beginAction = useCallback(() => {
    lastActionCallIds.current = [];
  }, []);

  const value = useMemo(
    () => ({ open, setOpen, showLastAction, showCall, getLastActionCallIds, beginAction, selectedId, setSelectedId }),
    [open, showLastAction, showCall, getLastActionCallIds, beginAction, selectedId],
  );
  return <CallLogContext.Provider value={value}>{children}</CallLogContext.Provider>;
}

export function useCallLog(): CallLogContextValue {
  const value = useContext(CallLogContext);
  if (!value) throw new Error("useCallLog must be used inside CallLogProvider");
  return value;
}

function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "";
}

function Status({ call }: { call: RecordedCall }) {
  if (call.ok) return <StatusIndicator type="success">{call.httpStatus ?? "OK"}</StatusIndicator>;
  if (call.httpStatus === 501) return <StatusIndicator type="warning">Not supported</StatusIndicator>;
  return <StatusIndicator type="error">{call.errorCode ?? call.httpStatus ?? "Error"}</StatusIndicator>;
}

function CallDetails({ call }: { call: RecordedCall }) {
  return (
    <SpaceBetween size="s">
      <ColumnLayout columns={4} variant="text-grid">
        <div>
          <Box variant="awsui-key-label">Operation</Box>
          {call.service}:{call.operation}
        </div>
        <div>
          <Box variant="awsui-key-label">Status</Box>
          <Status call={call} />
        </div>
        <div>
          <Box variant="awsui-key-label">Duration</Box>
          {call.durationMs} ms
        </div>
        <div>
          <Box variant="awsui-key-label">Request ID</Box>
          {call.requestId ?? "-"}
        </div>
      </ColumnLayout>
      {!call.ok && call.errorMessage && (
        <Box color="text-status-error">
          {call.httpStatus === 501 ? "AWS Emulator doesn't support this operation yet." : call.errorMessage}
        </Box>
      )}
      <Tabs
        tabs={[
          { id: "cli", label: "AWS CLI", content: <CodeBlock label="AWS CLI command" code={call.snippets.cli} /> },
          {
            id: "js",
            label: "JavaScript (SDK v3)",
            content: <CodeBlock label="JavaScript code" code={call.snippets.javascript} />,
          },
          { id: "py", label: "Python (boto3)", content: <CodeBlock label="Python code" code={call.snippets.python} /> },
          { id: "req", label: "Request", content: <CodeBlock label="Request" code={prettyJson(call.input)} /> },
          {
            id: "res",
            label: "Response",
            content: (
              <CodeBlock
                label="Response"
                code={call.ok ? prettyJson(call.output) : prettyJson({ code: call.errorCode, message: call.errorMessage })}
              />
            ),
          },
        ]}
      />
      <Box variant="small" color="text-body-secondary">
        To run these against the emulator, point the CLI or SDK at it, for example:{" "}
        <code>export AWS_ENDPOINT_URL=https://127.0.0.1:{call.port}</code> plus the emulator&apos;s credentials and CA
        files in <code>~/.aws/emulator/{call.port}/</code>.
      </Box>
    </SpaceBetween>
  );
}

/** The bottom split panel: every SDK call the console made, with CLI and SDK code. */
export function CallLogPanel() {
  const { port } = useInstance();
  const { open, selectedId, setSelectedId } = useCallLog();
  const { data, mutate } = useSWR(
    port ? `/api/calls?port=${port}` : null,
    (path: string) => api<{ calls: RecordedCall[] }>(path),
    { refreshInterval: open ? 2000 : 0 },
  );
  const calls = useMemo(() => [...(data?.calls ?? [])].reverse(), [data]);

  // Refresh as soon as an action reports new calls.
  useEffect(() => {
    const onCalls = () => void mutate();
    window.addEventListener(CALLS_EVENT, onCalls);
    return () => window.removeEventListener(CALLS_EVENT, onCalls);
  }, [mutate]);

  const selected = calls.find((c) => c.id === selectedId) ?? calls[0];

  return (
    <SplitPanel
      header={`API calls (${calls.length})`}
      i18nStrings={{
        preferencesTitle: "Panel preferences",
        preferencesPositionLabel: "Panel position",
        preferencesPositionDescription: "Choose the default panel position.",
        preferencesPositionSide: "Side",
        preferencesPositionBottom: "Bottom",
        preferencesConfirm: "Confirm",
        preferencesCancel: "Cancel",
        closeButtonAriaLabel: "Close API calls",
        openButtonAriaLabel: "Open API calls",
        resizeHandleAriaLabel: "Resize API calls",
      }}
    >
      <ColumnLayout columns={2}>
        <Table
          variant="embedded"
          wrapLines={false}
          items={calls}
          trackBy="id"
          selectionType="single"
          selectedItems={selected ? [selected] : []}
          onSelectionChange={({ detail }) => setSelectedId(detail.selectedItems[0]?.id ?? null)}
          onRowClick={({ detail }) => setSelectedId(detail.item.id)}
          header={
            <Box float="right">
              <Button
                variant="normal"
                disabled={calls.length === 0}
                onClick={async () => {
                  await api(`/api/calls?port=${port}`, { method: "DELETE" });
                  setSelectedId(null);
                  await mutate();
                }}
              >
                Clear
              </Button>
            </Box>
          }
          columnDefinitions={[
            { id: "time", header: "Time", cell: (c) => new Date(c.time).toLocaleTimeString() },
            { id: "op", header: "Operation", cell: (c) => `${c.service}:${c.operation}` },
            { id: "status", header: "Status", cell: (c) => <Status call={c} /> },
          ]}
          empty={
            <Box textAlign="center" color="inherit">
              No API calls yet. Each action in the console shows up here with its CLI and SDK code.
            </Box>
          }
        />
        {selected ? <CallDetails call={selected} /> : null}
      </ColumnLayout>
    </SplitPanel>
  );
}
