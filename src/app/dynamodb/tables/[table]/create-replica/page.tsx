"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { TableEditPage } from "@/components/dynamodb";
import { useInstance } from "@/components/InstanceProvider";
import { REGIONS } from "@/lib/regions";

export default function CreateReplicaPage() {
  const { region } = useInstance();
  return (
    <TableEditPage<string>
      title="Create replica"
      tab="replicas"
      saveLabel="Create replica"
      initial={() => ""}
      render={(v, set, { table }) => {
        const options = REGIONS.filter((r) => r.id !== region && !table.replicas.some((x) => x.region === r.id)).map((r) => ({ value: r.id, label: r.name, description: r.id }));
        return (
          <SpaceBetween size="l">
            <Container header={<Header variant="h2" description="Add a replica of this table in another Region. The table becomes a global table.">Global table replica</Header>}>
              <FormField label="Available replication Regions">
                <Select placeholder="Choose a Region" selectedOption={options.find((o) => o.value === v) ?? null} options={options} onChange={({ detail }) => set(detail.selectedOption.value!)} />
              </FormField>
            </Container>
            <Alert type="info">Replicas keep in sync with each other. The emulator keeps the replica within the same emulator.</Alert>
          </SpaceBetween>
        );
      }}
      error={(v) => (!v ? "Choose a Region." : null)}
      setting="replica"
      value={(target) => ({ region: target, action: "Create" })}
      success="The replica is being created."
    />
  );
}
