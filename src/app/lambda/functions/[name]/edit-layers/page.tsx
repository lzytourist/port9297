"use client";

import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { FunctionEditPage } from "@/components/lambda";
import { functionHref } from "@/lib/lambda";

export default function EditLayersPage() {
  return (
    <FunctionEditPage<string[]>
      title="Edit layers"
      setting="layers"
      back={(n) => functionHref(n, "code")}
      initial={({ details }) => details.config.layers.map((l) => l.arn)}
      render={(arns, set) => {
        const move = (i: number, by: number) => {
          const next = [...arns];
          [next[i], next[i + by]] = [next[i + by], next[i]];
          set(next);
        };
        return (
          <Container header={<Header variant="h2" description="Layers are merged in order: a later layer's files replace an earlier one's at the same path.">Layers</Header>}>
            <Table
              items={arns.map((arn, i) => ({ arn, i }))}
              columnDefinitions={[
                { id: "order", header: "Merge order", cell: (r) => r.i + 1 },
                { id: "name", header: "Name", cell: (r) => r.arn.split(":")[6] },
                { id: "version", header: "Layer version", cell: (r) => r.arn.split(":")[7] },
                {
                  id: "actions",
                  header: "Actions",
                  cell: (r) => (
                    <SpaceBetween direction="horizontal" size="xs">
                      <Button disabled={r.i === 0} onClick={() => move(r.i, -1)}>
                        Merge earlier
                      </Button>
                      <Button disabled={r.i === arns.length - 1} onClick={() => move(r.i, 1)}>
                        Merge later
                      </Button>
                      <Button onClick={() => set(arns.filter((_, j) => j !== r.i))}>Remove</Button>
                    </SpaceBetween>
                  ),
                },
              ]}
              empty={<Box textAlign="center" color="inherit">The function uses no layers.</Box>}
            />
          </Container>
        );
      }}
      success="Successfully updated the function's layers."
    />
  );
}
