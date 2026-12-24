"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { configHref, FunctionEditPage, RolePicker } from "@/components/lambda";
import { generalError, LIMITS } from "@/lib/lambda";

interface General {
  description: string;
  memory: string;
  ephemeral: string;
  minutes: string;
  seconds: string;
  role: string;
}

const toInput = (g: General) => ({
  description: g.description,
  memory: Number(g.memory),
  ephemeral: Number(g.ephemeral),
  timeout: Number(g.minutes || 0) * 60 + Number(g.seconds || 0),
  role: g.role,
});

export default function EditGeneralPage() {
  return (
    <FunctionEditPage<General>
      title="Edit basic settings"
      setting="general"
      back={(n) => configHref(n, "general")}
      initial={({ details: { config: c } }) => ({
        description: c.description,
        memory: String(c.memorySize),
        ephemeral: String(c.ephemeralStorage),
        minutes: String(Math.floor(c.timeout / 60)),
        seconds: String(c.timeout % 60),
        role: c.role,
      })}
      render={(g, set) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Basic settings</Header>}>
            <SpaceBetween size="l">
              <FormField label={<>Description - <i>optional</i></>}>
                <Textarea value={g.description} onChange={({ detail }) => set({ ...g, description: detail.value })} />
              </FormField>
              <FormField
                label="Memory"
                description="Your function is allocated CPU proportional to the memory configured."
                constraintText={`Set memory to between ${LIMITS.memory.min} MB and ${LIMITS.memory.max} MB`}
              >
                <Input type="number" value={g.memory} onChange={({ detail }) => set({ ...g, memory: detail.value })} />
              </FormField>
              <FormField
                label="Ephemeral storage"
                description="You can configure up to 10 GB of ephemeral storage (/tmp) for your function."
                constraintText={`Set ephemeral storage (/tmp) to between ${LIMITS.ephemeral.min} MB and ${LIMITS.ephemeral.max} MB.`}
              >
                <Input type="number" value={g.ephemeral} onChange={({ detail }) => set({ ...g, ephemeral: detail.value })} />
              </FormField>
              <FormField label="Timeout" constraintText="Up to 15 minutes.">
                <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                  <Input type="number" ariaLabel="Minutes" value={g.minutes} onChange={({ detail }) => set({ ...g, minutes: detail.value })} />
                  <span>min</span>
                  <Input type="number" ariaLabel="Seconds" value={g.seconds} onChange={({ detail }) => set({ ...g, seconds: detail.value })} />
                  <span>sec</span>
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Choose a role that defines the permissions of your function.">Execution role</Header>}>
            <RolePicker value={g.role} onChange={(role) => set({ ...g, role })} />
          </Container>
        </SpaceBetween>
      )}
      error={(g) => generalError(toInput(g))}
      value={toInput}
      success="Successfully updated the function's basic settings."
    />
  );
}
