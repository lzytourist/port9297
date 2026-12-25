"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { EventsView } from "@/components/logs-events";
import { groupCrumbs, useLogGroup } from "@/components/logs";
import { useBreadcrumbs } from "@/components/PageChrome";

export default function SearchPage() {
  return (
    <Suspense>
      <Search />
    </Suspense>
  );
}

/** "Search log group": events from every stream of the group, filtered by a pattern. */
function Search() {
  const name = useSearchParams().get("name") ?? "";
  const { data } = useLogGroup(name);
  useBreadcrumbs(groupCrumbs(name, { text: "Search all log streams", href: "#" }));
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={`Events from all of this log group's log streams. Filter them with a filter pattern, such as ERROR or { $.level = "error" }.`}>
        Search all log streams
      </Header>
      <EventsView key={name} group={name} masked={data?.dataProtection === "ACTIVATED"} />
    </SpaceBetween>
  );
}
