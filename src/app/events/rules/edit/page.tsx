"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { eventsCrumbs } from "@/components/events";
import { RuleWizard } from "@/components/events-rule";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { DEFAULT_BUS, ruleFormFrom, ruleHref, type RuleDetails } from "@/lib/events";

export default function EditRulePage() {
  return (
    <Suspense>
      <EditRule />
    </Suspense>
  );
}

function EditRule() {
  const params = useSearchParams();
  const bus = params.get("bus") || DEFAULT_BUS;
  const name = params.get("name") ?? "";
  useBreadcrumbs(eventsCrumbs({ text: "Rules", href: "/events/rules" }, { text: name, href: ruleHref(bus, name) }, { text: "Edit", href: "#" }));
  const { data, error } = useApi<RuleDetails>(`/api/events/rule?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`, { revalidateOnFocus: false });
  if (error) return <Alert type="error" header="Couldn't load the rule">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading rule</StatusIndicator>;
  return <RuleWizard initial={ruleFormFrom(data)} creating={false} />;
}
