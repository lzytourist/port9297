"use client";

import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { useApi } from "@/components/InstanceProvider";
import { FunctionEditPage } from "@/components/lambda";
import { Field } from "@/components/s3";
import { functionHref, runtimeLabel } from "@/lib/lambda";

interface LayerForm {
  source: "custom" | "arn";
  layer: string;
  version: string;
  arn: string;
}

interface Layer {
  name: string;
  arn: string;
  latestVersion: number;
}

function CustomLayer({ f, set, runtime }: { f: LayerForm; set: (f: LayerForm) => void; runtime?: string }) {
  const { data } = useApi<{ layers: Layer[] }>("/api/lambda/layers");
  const { data: versions } = useApi<{ versions: { version: number; arn: string; compatibleRuntimes: string[] }[] }>(f.layer ? `/api/lambda/layers/${f.layer}` : null);
  return (
    <SpaceBetween size="l">
      <FormField label="Custom layers" description="Layers created in your account and Region.">
        <Select
          placeholder="Choose a layer"
          empty="No layers. Create one on the Layers page."
          selectedOption={f.layer ? { value: f.layer, label: f.layer } : null}
          options={(data?.layers ?? []).map((l) => ({ value: l.name, label: l.name }))}
          onChange={({ detail }) => set({ ...f, layer: detail.selectedOption.value!, version: "" })}
        />
      </FormField>
      <FormField label="Version">
        <Select
          disabled={!f.layer}
          placeholder="Choose a version"
          selectedOption={f.version ? { value: f.version, label: f.version.split(":").pop()! } : null}
          options={(versions?.versions ?? []).map((v) => ({
            value: v.arn,
            label: String(v.version),
            description: v.compatibleRuntimes.length ? `Compatible runtimes: ${v.compatibleRuntimes.map(runtimeLabel).join(", ")}` : undefined,
            tags: runtime && v.compatibleRuntimes.length && !v.compatibleRuntimes.includes(runtime) ? ["Not compatible with this runtime"] : undefined,
          }))}
          onChange={({ detail }) => set({ ...f, version: detail.selectedOption.value! })}
        />
      </FormField>
    </SpaceBetween>
  );
}

function ArnPreview({ arn }: { arn: string }) {
  const valid = /^arn:aws:lambda:[^:]+:\d{12}:layer:[A-Za-z0-9_-]+:\d+$/.test(arn);
  const { data, error } = useApi<{ version: number; compatibleRuntimes: string[]; description: string }>(valid ? `/api/lambda/layers?arn=${encodeURIComponent(arn)}` : null);
  if (!valid) return null;
  if (error) return <Field label="Layer">{error.message}</Field>;
  if (!data) return null;
  return (
    <ColumnLayout columns={3} variant="text-grid">
      <Field label="Version">{data.version}</Field>
      <Field label="Compatible runtimes">{data.compatibleRuntimes.map(runtimeLabel).join(", ") || "-"}</Field>
      <Field label="Description">{data.description || "-"}</Field>
    </ColumnLayout>
  );
}

export default function AddLayerPage() {
  return (
    <FunctionEditPage<LayerForm>
      title="Add layer"
      setting="layers"
      saveLabel="Add"
      back={(n) => functionHref(n, "code")}
      initial={() => ({ source: "custom", layer: "", version: "", arn: "" })}
      render={(f, set, { details: { config } }) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Function runtime settings</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Runtime">{runtimeLabel(config.runtime)}</Field>
              <Field label="Architecture">{config.architecture}</Field>
            </ColumnLayout>
          </Container>
          <Container header={<Header variant="h2" description="Choose from layers with a compatible runtime and instruction set architecture, or specify the ARN of a layer version.">Choose a layer</Header>}>
            <SpaceBetween size="l">
              <Tiles
                value={f.source}
                onChange={({ detail }) => set({ ...f, source: detail.value as LayerForm["source"] })}
                items={[
                  { value: "aws", label: "AWS layers", description: "Not available in AWS Emulator.", disabled: true },
                  { value: "custom", label: "Custom layers", description: "Layers created by your AWS account or organization." },
                  { value: "arn", label: "Specify an ARN", description: "Specify a layer by providing the ARN." },
                ]}
              />
              {f.source === "custom" ? (
                <CustomLayer f={f} set={set} runtime={config.runtime} />
              ) : (
                <SpaceBetween size="m">
                  <FormField label="Layer version ARN">
                    <Input value={f.arn} placeholder="arn:aws:lambda:us-east-1:000000000000:layer:my-layer:1" onChange={({ detail }) => set({ ...f, arn: detail.value.trim() })} />
                  </FormField>
                  <ArnPreview arn={f.arn} />
                </SpaceBetween>
              )}
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      )}
      error={(f, { details: { config } }) => {
        const arn = f.source === "custom" ? f.version : f.arn;
        if (!arn) return f.source === "custom" ? "Choose a layer and a version." : "Enter a layer version ARN.";
        if (config.layers.some((l) => l.arn.split(":").slice(0, 7).join(":") === arn.split(":").slice(0, 7).join(":"))) {
          return "The function already uses a version of this layer.";
        }
        return null;
      }}
      value={(f, { details: { config } }) => [...config.layers.map((l) => l.arn), f.source === "custom" ? f.version : f.arn]}
      success="Successfully added the layer."
    />
  );
}
