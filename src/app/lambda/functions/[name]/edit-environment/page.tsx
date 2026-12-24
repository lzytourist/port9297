"use client";

import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { environmentError } from "@/lib/lambda";

type Variable = { key: string; value: string };

export default function EditEnvironmentPage() {
  return (
    <FunctionEditPage<Variable[]>
      title="Edit environment variables"
      setting="environment"
      back={(n) => configHref(n, "environment")}
      initial={({ details }) => Object.entries(details.config.environment).map(([key, value]) => ({ key, value }))}
      render={(vars, set) => (
        <Container
          header={
            <Header variant="h2" description="You can define environment variables as key-value pairs that are accessible from your function code. These are useful to store configuration settings without the need to change function code.">
              Environment variables
            </Header>
          }
        >
          <AttributeEditor
            items={vars}
            addButtonText="Add environment variable"
            removeButtonText="Remove"
            onAddButtonClick={() => set([...vars, { key: "", value: "" }])}
            onRemoveButtonClick={({ detail }) => set(vars.filter((_, i) => i !== detail.itemIndex))}
            empty="No environment variables"
            definition={[
              {
                label: "Key",
                control: (v, i) => <Input value={v.key} placeholder="Key" onChange={({ detail }) => set(vars.map((x, j) => (j === i ? { ...x, key: detail.value } : x)))} />,
              },
              {
                label: "Value",
                control: (v, i) => <Input value={v.value} placeholder="Value" onChange={({ detail }) => set(vars.map((x, j) => (j === i ? { ...x, value: detail.value } : x)))} />,
              },
            ]}
          />
        </Container>
      )}
      error={environmentError}
      success="Successfully updated the environment variables."
    />
  );
}
