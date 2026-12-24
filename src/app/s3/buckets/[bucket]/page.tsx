"use client";

import { Suspense, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tabs from "@cloudscape-design/components/tabs";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs, usePageChrome } from "@/components/PageChrome";
import { ManagementTab, PermissionsTab, PropertiesTab } from "@/components/s3-bucket";
import { ObjectsTab } from "@/components/s3-objects";
import { pathCrumbs, s3Uri } from "@/lib/s3";

export default function BucketPage() {
  return (
    <Suspense>
      <BucketDetails />
    </Suspense>
  );
}

function BucketDetails() {
  const { bucket } = useParams<{ bucket: string }>();
  const params = useSearchParams();
  const prefix = params.get("prefix") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "objects");
  const { flash } = usePageChrome();
  const { data } = useApi<{ buckets: { name: string; createdAt?: string }[] }>("/api/s3/buckets");
  useBreadcrumbs(pathCrumbs(bucket, prefix));
  const folder = prefix.split("/").filter(Boolean).at(-1);

  const copyUri = (
    <Button
      iconName="copy"
      onClick={async () => {
        await navigator.clipboard.writeText(s3Uri(bucket, prefix));
        flash({ type: "success", content: "Copied S3 URI." });
      }}
    >
      Copy S3 URI
    </Button>
  );

  // Inside a folder the console shows only its objects.
  if (prefix) {
    return (
      <SpaceBetween size="m">
        <Header variant="h1" actions={copyUri}>
          {`${folder}/`}
        </Header>
        <ObjectsTab key={prefix} bucket={bucket} prefix={prefix} />
      </SpaceBetween>
    );
  }

  return (
    <SpaceBetween size="m">
      <Header variant="h1">{bucket}</Header>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "objects", label: "Objects", content: <ObjectsTab bucket={bucket} prefix="" /> },
          {
            id: "properties",
            label: "Properties",
            content: <PropertiesTab bucket={bucket} createdAt={data?.buckets.find((b) => b.name === bucket)?.createdAt} />,
          },
          { id: "permissions", label: "Permissions", content: <PermissionsTab bucket={bucket} /> },
          { id: "management", label: "Management", content: <ManagementTab bucket={bucket} /> },
        ]}
      />
    </SpaceBetween>
  );
}
