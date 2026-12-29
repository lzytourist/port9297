"use client";

import { useState } from "react";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { mutate } from "swr";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { complianceStatusIndicator, configSetupFormError } from "@/lib/aws-config";

export function cfgCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "Config", href: "/config" }, ...extra];
}

export function ruleHref(name: string): string {
  return `/config/rules/rule?name=${encodeURIComponent(name)}`;
}

export function refreshConfig() {
  void mutate((key) => typeof key === "string" && (key.startsWith("/api/config/") || key.startsWith("/api/overview")));
}

export function ComplianceBadge({ complianceType }: { complianceType: string }) {
  const ind = complianceStatusIndicator(complianceType);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function SetupRecorderModal({
  buckets,
  onDismiss,
  onSaved,
}: {
  buckets: { name: string }[];
  onDismiss: () => void;
  onSaved: () => void;
}) {
  const [bucketMode, setBucketMode] = useState<"new" | "existing">(buckets.length ? "new" : "new");
  const [newBucket, setNewBucket] = useState("aws-config-snapshots");
  const [existingBucket, setExistingBucket] = useState(buckets[0]?.name ?? "");
  const [allSupported, setAllSupported] = useState(true);
  const [includeGlobal, setIncludeGlobal] = useState(true);

  const s3BucketName = bucketMode === "new" ? newBucket.trim() : existingBucket.trim();

  return (
    <FormModal
      title="1-Click Set Up AWS Config Recorder"
      submitLabel="Enable recording"
      problem={configSetupFormError({ s3BucketName })}
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/config/dashboard", {
              method: "POST",
              body: JSON.stringify({
                s3BucketName,
                createBucket: bucketMode === "new",
                allSupported,
                includeGlobal,
              }),
            }),
          "AWS Config recorder and delivery channel started.",
          { inlineError: true },
        );
        if (res.ok) {
          refreshConfig();
          onSaved();
          onDismiss();
        }
        return res;
      }}
    >
      <SpaceBetween size="m">
        <FormField
          label="Delivery S3 bucket"
          description="Automatically creates/updates the aws-config-role IAM role, applies the Config S3 bucket policy, and starts recording."
        >
          <RadioGroup
            value={bucketMode}
            onChange={({ detail }) => setBucketMode(detail.value as "new" | "existing")}
            items={[
              { value: "new", label: "Create new S3 bucket" },
              { value: "existing", label: "Use existing S3 bucket", disabled: buckets.length === 0 },
            ]}
          />
        </FormField>

        {bucketMode === "new" ? (
          <FormField label="New S3 bucket name">
            <Input value={newBucket} onChange={({ detail }) => setNewBucket(detail.value)} />
          </FormField>
        ) : (
          <FormField label="Existing S3 bucket">
            <Select
              selectedOption={existingBucket ? { label: existingBucket, value: existingBucket } : null}
              onChange={({ detail }) => setExistingBucket(detail.selectedOption.value ?? "")}
              options={buckets.map((b) => ({ label: b.name, value: b.name }))}
            />
          </FormField>
        )}

        <Checkbox checked={allSupported} onChange={({ detail }) => setAllSupported(detail.checked)}>
          Record all supported resource types in this region
        </Checkbox>
        <Checkbox checked={includeGlobal} onChange={({ detail }) => setIncludeGlobal(detail.checked)}>
          Include global resources (IAM roles, users, groups, policies)
        </Checkbox>
      </SpaceBetween>
    </FormModal>
  );
}
