"use client";

import { useParams } from "next/navigation";
import { SetBoundaryPage } from "@/components/iam-pages";

export default function SetBoundary() {
  const { user } = useParams<{ user: string }>();
  return <SetBoundaryPage kind="user" name={user} />;
}
