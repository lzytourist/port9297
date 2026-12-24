"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { InlinePolicyWizard } from "@/components/iam-pages";

export default function InlinePolicy() {
  const { user } = useParams<{ user: string }>();
  return (
    <Suspense>
      <InlinePolicyWizard kind="user" name={user} />
    </Suspense>
  );
}
