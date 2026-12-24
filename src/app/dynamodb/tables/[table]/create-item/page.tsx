"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { tableCrumbs, useTable } from "@/components/dynamodb";
import { exploreHref, ItemEditorPage } from "@/components/dynamodb-items";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import type { Item } from "@/lib/dynamodb";

export default function CreateItemPage() {
  return (
    <Suspense>
      <CreateItem />
    </Suspense>
  );
}

/** Create item; with `?from=<key>` it starts as a copy of that item ("Duplicate item"). */
function CreateItem() {
  const { table: name } = useParams<{ table: string }>();
  const from = useSearchParams().get("from");
  useBreadcrumbs([...tableCrumbs(name).slice(0, 2), { text: "Explore items", href: exploreHref(name) }, { text: name, href: exploreHref(name) }, { text: "Create item", href: "#" }]);
  const { data: table, error } = useTable(name);
  const source = useApi<{ item: Item }>(from ? `/api/dynamodb/tables/${name}/items?key=${encodeURIComponent(from)}` : null);
  if (error || source.error) return <Alert type="error">{(error ?? source.error)?.message}</Alert>;
  if (!table || (from && !source.data)) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  return <ItemEditorPage table={table} mode="create" original={source.data?.item} />;
}
