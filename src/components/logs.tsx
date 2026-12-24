"use client";

import Box from "@cloudscape-design/components/box";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { formatDate } from "@/lib/format";
import { streamHref } from "@/lib/logs";

export interface LogEventRow {
  id?: string;
  stream?: string;
  timestamp: string;
  message: string;
}

/** A table of log events; when `group` is given, the stream column links to each stream. */
export function LogEventsTable(props: {
  events: LogEventRow[];
  group?: string;
  loading?: boolean;
  header: React.ReactNode;
  empty: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Table
      variant="container"
      loading={props.loading}
      loadingText="Loading events"
      items={props.events}
      wrapLines
      header={props.header}
      footer={props.footer}
      columnDefinitions={[
        {
          id: "time",
          header: "Timestamp",
          width: 210,
          cell: (e) => formatDate(e.timestamp),
        },
        ...(props.group
          ? [
              {
                id: "stream",
                header: "Log stream",
                width: 260,
                cell: (e: LogEventRow) =>
                  e.stream ? <ConsoleLink href={streamHref(props.group!, e.stream)}>{e.stream}</ConsoleLink> : "-",
              },
            ]
          : []),
        { id: "message", header: "Message", cell: (e) => <pre className="log-message">{e.message.trimEnd()}</pre> },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          {props.empty}
        </Box>
      }
    />
  );
}
