"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import { configHref, FunctionEditPage } from "@/components/lambda";

export default function EditRecursionPage() {
  return (
    <FunctionEditPage<"Allow" | "Terminate">
      title="Edit recursive loop detection"
      setting="recursion"
      back={(n) => configHref(n, "concurrency")}
      initial={({ settings }) => settings.recursiveLoop}
      render={(v, set) => (
        <Container
          header={
            <Header variant="h2" description="Lambda can detect when your function is part of a recursive loop with other services, such as SQS or SNS, and stop the invocations.">
              Recursive loop detection
            </Header>
          }
        >
          <RadioGroup
            value={v}
            onChange={({ detail }) => set(detail.value as "Allow" | "Terminate")}
            items={[
              { value: "Terminate", label: "Terminate recursive loops", description: "Lambda stops the function after about 16 invocations in a loop." },
              { value: "Allow", label: "Allow recursive loops", description: "Lambda doesn't stop recursive loops. Use this only when the loop is intentional." },
            ]}
          />
        </Container>
      )}
      success="Successfully updated recursive loop detection."
    />
  );
}
