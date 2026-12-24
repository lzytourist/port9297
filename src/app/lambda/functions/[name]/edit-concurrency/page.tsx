"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { Field } from "@/components/s3";

interface Concurrency {
  reserve: boolean;
  value: string;
}

export default function EditConcurrencyPage() {
  return (
    <FunctionEditPage<Concurrency>
      title="Edit concurrency"
      setting="reservedConcurrency"
      back={(n) => configHref(n, "concurrency")}
      initial={({ settings }) => ({ reserve: settings.reservedConcurrency !== null, value: String(settings.reservedConcurrency ?? 0) })}
      render={(v, set, { settings }) => (
        <Container
          header={
            <Header variant="h2" description="Concurrency is the number of in-flight requests your function is handling at the same time.">
              Concurrency
            </Header>
          }
        >
          <SpaceBetween size="l">
            <Field label="Unreserved account concurrency">{settings.unreservedAccountConcurrency}</Field>
            <RadioGroup
              value={v.reserve ? "reserve" : "unreserved"}
              onChange={({ detail }) => set({ ...v, reserve: detail.value === "reserve" })}
              items={[
                { value: "unreserved", label: "Use unreserved account concurrency" },
                { value: "reserve", label: "Reserve concurrency", description: "Set aside concurrency for this function. No other function can use it, and this function can't use more. Set it to 0 to throttle the function." },
              ]}
            />
            {v.reserve && (
              <FormField label="Reserved concurrency">
                <Input type="number" value={v.value} onChange={({ detail }) => set({ ...v, value: detail.value })} />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={(v) => (v.reserve && !/^\d+$/.test(v.value) ? "Enter a whole number of 0 or more." : null)}
      value={(v) => (v.reserve ? Number(v.value) : null)}
      success="Successfully updated the function's concurrency."
    />
  );
}
