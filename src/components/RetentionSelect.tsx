"use client";

import Select from "@cloudscape-design/components/select";
import { RETENTION_DAYS, retentionLabel } from "@/lib/logs";

/** Picks a retention period; 0 means never expire. */
export default function RetentionSelect({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const options = [0, ...RETENTION_DAYS].map((d) => ({ value: String(d), label: retentionLabel(d) }));
  return (
    <Select
      ariaLabel="Retention"
      selectedOption={options.find((o) => o.value === String(value)) ?? options[0]}
      onChange={({ detail }) => onChange(Number(detail.selectedOption.value))}
      options={options}
    />
  );
}
