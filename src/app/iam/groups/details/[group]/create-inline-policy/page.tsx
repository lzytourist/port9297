"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { InlinePolicyWizard } from "@/components/iam-pages";

export default function GroupInlinePolicy() {
  const { group } = useParams<{ group: string }>();
  return (
    <Suspense>
      <InlinePolicyWizard kind="group" name={group} />
    </Suspense>
  );
}
