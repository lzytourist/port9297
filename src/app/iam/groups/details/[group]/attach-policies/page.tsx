"use client";

import { useParams } from "next/navigation";
import { AttachPoliciesPage } from "@/components/iam-pages";

export default function GroupAttachPolicies() {
  const { group } = useParams<{ group: string }>();
  return <AttachPoliciesPage kind="group" name={group} />;
}
