"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { configHref, FunctionEditPage } from "@/components/lambda";
import type { Alias, Version } from "@/lib/lambda";
import { useParams } from "next/navigation";

interface Provisioned {
  type: "alias" | "version";
  qualifier: string;
  value: string;
}

function Qualifiers({ type, value, onChange }: { type: "alias" | "version"; value: string; onChange: (q: string) => void }) {
  const { name } = useParams<{ name: string }>();
  const versions = useApi<{ versions: Version[] }>(`/api/lambda/functions/${name}/versions`);
  const aliases = useApi<{ aliases: Alias[] }>(`/api/lambda/functions/${name}/aliases`);
  const options =
    type === "alias"
      ? (aliases.data?.aliases ?? []).map((a) => ({ value: a.name, label: a.name }))
      : (versions.data?.versions ?? []).filter((v) => v.version !== "$LATEST").map((v) => ({ value: v.version, label: v.version }));
  return (
    <FormField label={type === "alias" ? "Alias" : "Version"}>
      <Select
        placeholder={`Choose ${type === "alias" ? "an alias" : "a version"}`}
        empty={type === "alias" ? "No aliases" : "No published versions"}
        selectedOption={options.find((o) => o.value === value) ?? null}
        options={options}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export default function AddProvisionedPage() {
  return (
    <FunctionEditPage<Provisioned>
      title="Configure provisioned concurrency"
      setting="provisioned"
      back={(n) => configHref(n, "concurrency")}
      initial={() => ({ type: "alias", qualifier: "", value: "1" })}
      render={(p, set) => (
        <Container header={<Header variant="h2" description="Provisioned concurrency initializes a number of execution environments, so they respond without a cold start.">Provisioned concurrency</Header>}>
          <SpaceBetween size="l">
            <FormField label="Qualifier type">
              <RadioGroup
                value={p.type}
                onChange={({ detail }) => set({ ...p, type: detail.value as Provisioned["type"], qualifier: "" })}
                items={[
                  { value: "alias", label: "Alias" },
                  { value: "version", label: "Version" },
                ]}
              />
            </FormField>
            <Qualifiers type={p.type} value={p.qualifier} onChange={(qualifier) => set({ ...p, qualifier })} />
            <FormField label="Provisioned concurrency">
              <Input type="number" value={p.value} onChange={({ detail }) => set({ ...p, value: detail.value })} />
            </FormField>
            <Alert type="info">You can&apos;t configure provisioned concurrency on $LATEST, only on a published version or an alias.</Alert>
          </SpaceBetween>
        </Container>
      )}
      error={(p) => (!p.qualifier ? `Choose ${p.type === "alias" ? "an alias" : "a version"}.` : !/^[1-9]\d*$/.test(p.value) ? "Enter a whole number of 1 or more." : null)}
      value={(p) => ({ qualifier: p.qualifier, value: Number(p.value) })}
      success="Successfully configured provisioned concurrency."
    />
  );
}
