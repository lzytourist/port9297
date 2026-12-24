"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { InlinePolicyWizard } from "@/components/iam-pages";

export default function InlinePolicy() {
  const { role } = useParams<{ role: string }>();
  return (
    <Suspense>
      <InlinePolicyWizard kind="role" name={role} />
    </Suspense>
  );
}
