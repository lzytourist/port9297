"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { FunctionEditPage } from "@/components/lambda";
import { functionHref, RUNTIMES, runtimeLabel } from "@/lib/lambda";

interface RuntimeSettings {
  runtime: string;
  handler: string;
  architecture: "x86_64" | "arm64";
}

export default function EditRuntimePage() {
  return (
    <FunctionEditPage<RuntimeSettings>
      title="Edit runtime settings"
      setting="runtime"
      back={(n) => functionHref(n, "code")}
      initial={({ details: { config: c } }) => ({ runtime: c.runtime ?? "nodejs24.x", handler: c.handler ?? "", architecture: c.architecture })}
      render={(v, set) => (
        <Container header={<Header variant="h2">Runtime settings</Header>}>
          <SpaceBetween size="l">
            <FormField label="Runtime" description="Choose the language to use to write your function.">
              <Select
                selectedOption={{ value: v.runtime, label: runtimeLabel(v.runtime) }}
                options={RUNTIMES.map((r) => ({ value: r.id, label: r.label }))}
                onChange={({ detail }) => set({ ...v, runtime: detail.selectedOption.value! })}
              />
            </FormField>
            <FormField label="Handler" description="The handler is the method in your function code that processes events, as file.method (for example index.handler).">
              <Input value={v.handler} onChange={({ detail }) => set({ ...v, handler: detail.value })} />
            </FormField>
            <FormField label="Architecture" description="Choose the instruction set architecture you want for your function code.">
              <RadioGroup
                value={v.architecture}
                onChange={({ detail }) => set({ ...v, architecture: detail.value as "x86_64" | "arm64" })}
                items={[
                  { value: "arm64", label: "arm64" },
                  { value: "x86_64", label: "x86_64" },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(v) => (!v.handler.trim() ? "Enter a handler." : /\s/.test(v.handler) ? "Handlers can't contain spaces." : null)}
      success="Successfully updated the runtime settings."
    />
  );
}
