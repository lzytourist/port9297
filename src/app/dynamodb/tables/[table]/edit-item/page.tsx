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

export default function EditItemPage() {
  return (
    <Suspense>
      <EditItem />
    </Suspense>
  );
}

/** Edit item: `?key=<the item's key in DynamoDB JSON>`. */
function EditItem() {
  const { table: name } = useParams<{ table: string }>();
  const key = useSearchParams().get("key") ?? "";
  useBreadcrumbs([...tableCrumbs(name).slice(0, 2), { text: "Explore items", href: exploreHref(name) }, { text: name, href: exploreHref(name) }, { text: "Edit item", href: "#" }]);
  const { data: table, error } = useTable(name);
  // Read it fresh each time: another tab may have changed it.
  const item = useApi<{ item: Item }>(`/api/dynamodb/tables/${name}/items?key=${encodeURIComponent(key)}`, { dedupingInterval: 0, revalidateOnMount: true });
  if (error || item.error) return <Alert type="error" header="Couldn't load the item">{(error ?? item.error)?.message}</Alert>;
  if (!table || !item.data) return <StatusIndicator type="loading">Loading item</StatusIndicator>;
  return <ItemEditorPage key={key} table={table} mode="edit" original={item.data.item} />;
}
