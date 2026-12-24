"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { configHref, FunctionEditPage } from "@/components/lambda";

interface Async {
  hours: string;
  minutes: string;
  seconds: string;
  retries: string;
}

const age = (a: Async) => Number(a.hours || 0) * 3600 + Number(a.minutes || 0) * 60 + Number(a.seconds || 0);

export default function EditAsyncPage() {
  return (
    <FunctionEditPage<Async>
      title="Edit asynchronous configuration"
      setting="async"
      back={(n) => configHref(n, "async")}
      initial={({ settings }) => {
        const s = settings.async?.maximumEventAgeSeconds ?? 21600;
        return {
          hours: String(Math.floor(s / 3600)),
          minutes: String(Math.floor((s % 3600) / 60)),
          seconds: String(s % 60),
          retries: String(settings.async?.retryAttempts ?? 2),
        };
      }}
      render={(a, set) => (
        <Container header={<Header variant="h2">Asynchronous invocation</Header>}>
          <SpaceBetween size="l">
            <FormField label="Maximum age of event" description="The maximum amount of time to keep unprocessed events in the queue." constraintText="Between 1 minute and 6 hours.">
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Input type="number" ariaLabel="Hours" value={a.hours} onChange={({ detail }) => set({ ...a, hours: detail.value })} />
                <span>h</span>
                <Input type="number" ariaLabel="Minutes" value={a.minutes} onChange={({ detail }) => set({ ...a, minutes: detail.value })} />
                <span>min</span>
                <Input type="number" ariaLabel="Seconds" value={a.seconds} onChange={({ detail }) => set({ ...a, seconds: detail.value })} />
                <span>sec</span>
              </SpaceBetween>
            </FormField>
            <FormField label="Retry attempts" description="The maximum number of times to retry when the function returns an error." constraintText="Between 0 and 2.">
              <Input type="number" value={a.retries} onChange={({ detail }) => set({ ...a, retries: detail.value })} />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(a) =>
        age(a) < 60 || age(a) > 21600 ? "Maximum age of event must be from 1 minute to 6 hours." : !/^[0-2]$/.test(a.retries) ? "Retry attempts must be 0, 1 or 2." : null
      }
      value={(a) => ({ maximumEventAgeSeconds: age(a), retryAttempts: Number(a.retries) })}
      success="Successfully updated the asynchronous invocation configuration."
    />
  );
}
