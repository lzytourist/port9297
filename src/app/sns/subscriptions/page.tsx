"use client";

import { useBreadcrumbs } from "@/components/PageChrome";
import { SubscriptionsTable, subscriptionCrumbs } from "@/components/sns";

export default function SubscriptionsPage() {
  useBreadcrumbs(subscriptionCrumbs());
  return <SubscriptionsTable variant="full-page" />;
}
