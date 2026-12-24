"use client";

import { useParams } from "next/navigation";
import { AttachPoliciesPage } from "@/components/iam-pages";

export default function RoleAttachPolicies() {
  const { role } = useParams<{ role: string }>();
  return <AttachPoliciesPage kind="role" name={role} />;
}
