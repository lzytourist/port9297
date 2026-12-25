"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { eventsCrumbs } from "@/components/events";
import { RuleWizard } from "@/components/events-rule";
import { useBreadcrumbs } from "@/components/PageChrome";
import { defaultRuleForm, DEFAULT_BUS } from "@/lib/events";

export default function CreateRulePage() {
  return (
    <Suspense>
      <CreateRule />
    </Suspense>
  );
}

function CreateRule() {
  useBreadcrumbs(eventsCrumbs({ text: "Rules", href: "/events/rules" }, { text: "Create rule", href: "#" }));
  const bus = useSearchParams().get("bus") || DEFAULT_BUS;
  return <RuleWizard initial={defaultRuleForm(bus)} creating />;
}
