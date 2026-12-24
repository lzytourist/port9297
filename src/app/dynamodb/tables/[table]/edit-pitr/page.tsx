"use client";

import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { TableEditPage } from "@/components/dynamodb";

interface Pitr {
  enabled: boolean;
  days: string;
}

export default function EditPitrPage() {
  return (
    <TableEditPage<Pitr>
      title="Edit point-in-time recovery settings"
      setting="pitr"
      tab="backups"
      initial={({ settings }) => ({ enabled: settings.pitr.status === "ENABLED", days: String(settings.pitr.periodDays ?? 35) })}
      render={(p, set) => (
        <Container header={<Header variant="h2">Point-in-time recovery</Header>}>
          <SpaceBetween size="l">
            <Checkbox checked={p.enabled} onChange={({ detail }) => set({ ...p, enabled: detail.checked })} description="Restore the table to any second within the recovery period.">
              Turn on point-in-time recovery
            </Checkbox>
            {p.enabled && (
              <FormField label="Backup recovery period" description="The number of days to keep the continuous backups." constraintText="From 1 to 35 days.">
                <Input type="number" value={p.days} onChange={({ detail }) => set({ ...p, days: detail.value })} />
              </FormField>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={(p) => (p.enabled && !(Number.isInteger(Number(p.days)) && Number(p.days) >= 1 && Number(p.days) <= 35) ? "The backup recovery period must be from 1 to 35 days." : null)}
      value={(p) => ({ enabled: p.enabled, periodDays: Number(p.days) })}
      success="The point-in-time recovery settings were saved."
    />
  );
}
