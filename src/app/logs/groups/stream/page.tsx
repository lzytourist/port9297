"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { EventsView } from "@/components/logs-events";
import { groupCrumbs, useLogGroup } from "@/components/logs";
import { useBreadcrumbs } from "@/components/PageChrome";

export default function StreamPage() {
  return (
    <Suspense>
      <Stream />
    </Suspense>
  );
}

function Stream() {
  const params = useSearchParams();
  const group = params.get("group") ?? "";
  const stream = params.get("stream") ?? "";
  const { data } = useLogGroup(group);
  useBreadcrumbs(groupCrumbs(group, { text: stream, href: "#" }));
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{stream}</Header>
      <EventsView key={`${group}/${stream}`} group={group} stream={stream} masked={data?.dataProtection === "ACTIVATED"} />
    </SpaceBetween>
  );
}
