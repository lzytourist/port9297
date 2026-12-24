"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { configHref, FunctionEditPage } from "@/components/lambda";

interface Logging {
  format: "Text" | "JSON";
  applicationLevel: string;
  systemLevel: string;
  custom: boolean;
  group: string;
}

const levels = (values: string[]) => values.map((v) => ({ value: v, label: v }));

export default function EditLoggingPage() {
  return (
    <FunctionEditPage<Logging>
      title="Edit logging configuration"
      setting="logging"
      back={(n) => configHref(n, "monitoring")}
      initial={({ details: { config: c } }) => ({
        format: c.logging.format,
        applicationLevel: c.logging.applicationLevel ?? "INFO",
        systemLevel: c.logging.systemLevel ?? "INFO",
        custom: c.logging.group !== `/aws/lambda/${c.name}`,
        group: c.logging.group,
      })}
      render={(v, set, { details: { config } }) => (
        <Container header={<Header variant="h2">Logging configuration</Header>}>
          <SpaceBetween size="l">
            <FormField label="Log format" description="Choose the format your function's logs are captured in.">
              <RadioGroup
                value={v.format}
                onChange={({ detail }) => set({ ...v, format: detail.value as "Text" | "JSON" })}
                items={[
                  { value: "Text", label: "Text", description: "Logs are captured as plain text." },
                  { value: "JSON", label: "JSON", description: "Logs are captured as structured JSON, and you can filter them by log level." },
                ]}
              />
            </FormField>
            {v.format === "JSON" && (
              <SpaceBetween size="l">
                <FormField label="Application log level" description="Logs from your function code at this level and above are sent to CloudWatch.">
                  <Select
                    selectedOption={{ value: v.applicationLevel, label: v.applicationLevel }}
                    options={levels(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"])}
                    onChange={({ detail }) => set({ ...v, applicationLevel: detail.selectedOption.value! })}
                  />
                </FormField>
                <FormField label="System log level" description="Logs from the Lambda runtime at this level and above are sent to CloudWatch.">
                  <Select
                    selectedOption={{ value: v.systemLevel, label: v.systemLevel }}
                    options={levels(["DEBUG", "INFO", "WARN"])}
                    onChange={({ detail }) => set({ ...v, systemLevel: detail.selectedOption.value! })}
                  />
                </FormField>
              </SpaceBetween>
            )}
            <FormField label="Log group" description="The log group your function sends its logs to.">
              <RadioGroup
                value={v.custom ? "custom" : "default"}
                onChange={({ detail }) => set({ ...v, custom: detail.value === "custom", group: detail.value === "custom" ? v.group : `/aws/lambda/${config.name}` })}
                items={[
                  { value: "default", label: `Default: /aws/lambda/${config.name}` },
                  { value: "custom", label: "Custom" },
                ]}
              />
            </FormField>
            {v.custom && (
              <FormField label="Custom log group">
                <Input value={v.group} onChange={({ detail }) => set({ ...v, group: detail.value })} />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={(v) => (/^[.\-_/#A-Za-z0-9]{1,512}$/.test(v.group) ? null : "Enter a valid log group name.")}
      value={(v) => ({ format: v.format, applicationLevel: v.applicationLevel, systemLevel: v.systemLevel, group: v.group })}
      success="Successfully updated the logging configuration."
    />
  );
}
