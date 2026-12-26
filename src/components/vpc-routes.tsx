"use client";

import Box from "@cloudscape-design/components/box";
import Table from "@cloudscape-design/components/table";
import { State } from "@/components/vpc";
import type { Route } from "@/lib/vpc";

export function RoutesTable({ routes, loading, header }: { routes: Route[]; loading?: boolean; header?: React.ReactNode }) {
  return (
    <Table
      variant={header ? "container" : "embedded"}
      header={header}
      loading={loading}
      loadingText="Loading routes"
      items={routes}
      columnDefinitions={[
        { id: "dest", header: "Destination", cell: (r) => r.destination },
        { id: "target", header: "Target", cell: (r) => r.target || "-" },
        { id: "status", header: "Status", cell: (r) => <State state={r.state} /> },
        { id: "propagated", header: "Propagated", cell: (r) => (r.origin === "EnableVgwRoutePropagation" ? "Yes" : "No") },
      ]}
      empty={<Box textAlign="center" color="inherit">No routes</Box>}
    />
  );
}
