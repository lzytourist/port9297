"use client";

import { useParams } from "next/navigation";
import { SetBoundaryPage } from "@/components/iam-pages";

export default function SetBoundary() {
  const { role } = useParams<{ role: string }>();
  return <SetBoundaryPage kind="role" name={role} />;
}
