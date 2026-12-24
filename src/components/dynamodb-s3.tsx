"use client";

import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";

/** An S3 location typed as s3://bucket/prefix, with a bucket list to pick from ("Browse S3"). */
export function S3Location(props: { label: string; description?: string; value: string; onChange: (v: string) => void }) {
  const { data, isLoading } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  return (
    <FormField label={props.label} description={props.description} constraintText="Format: s3://bucket/prefix">
      <SpaceBetween size="xs">
        <Input value={props.value} placeholder="s3://bucket/prefix" ariaLabel={props.label} onChange={({ detail }) => props.onChange(detail.value)} />
        <Select
          statusType={isLoading ? "loading" : "finished"}
          placeholder="Browse S3: choose a bucket"
          ariaLabel="Browse S3 buckets"
          empty="No buckets"
          filteringType="auto"
          selectedOption={null}
          options={(data?.buckets ?? []).map((b) => ({ value: b.name, label: b.name }))}
          onChange={({ detail }) => props.onChange(`s3://${detail.selectedOption.value}/`)}
        />
      </SpaceBetween>
    </FormField>
  );
}

export const s3LocationError = (v: string) => (/^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](\/.*)?$/.test(v.trim()) ? null : "Enter an S3 location like s3://bucket/prefix.");
