"use client";

import Button from "@cloudscape-design/components/button";
import CodeBlock from "@/components/CodeBlock";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { GroupEditPage } from "@/components/logs";
import { api } from "@/lib/api";
import { buildInsightRule, insightRuleError, type InsightRuleForm } from "@/lib/logs";

const OPERATORS = [
  { value: "In", label: "In (any of, comma-separated)" },
  { value: "NotIn", label: "Not in" },
  { value: "StartsWith", label: "Starts with" },
  { value: "GreaterThan", label: "Greater than" },
  { value: "LessThan", label: "Less than" },
  { value: "IsPresent", label: "Is present" },
];

export default function ContributorInsightsRulePage() {
  return (
    <GroupEditPage<InsightRuleForm>
      title="Create Contributor Insights rule"
      description="A rule counts log events by the values of up to four keys, and ranks the top contributors."
      tab="contributor-insights"
      initial={() => ({ name: "", format: "JSON", keys: [""], aggregateOn: "Count", valueOf: "", filters: [] })}
      render={(f, set, group) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Rule details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Rule name">
                <Input value={f.name} onChange={({ detail }) => set({ ...f, name: detail.value })} />
              </FormField>
              <FormField label="Log format">
                <RadioGroup
                  value={f.format}
                  onChange={({ detail }) => set({ ...f, format: detail.value as InsightRuleForm["format"] })}
                  items={[
                    { value: "JSON", label: "JSON", description: "Keys are JSON paths, such as $.ip." },
                    { value: "CLF", label: "CLF (Common Log Format)", description: "Keys are field names: ip, timestamp, request, statusCode, size." },
                  ]}
                />
              </FormField>
              <FormField label="Contribution" description="Up to four keys. Each unique combination of their values is one contributor.">
                <SpaceBetween size="xs">
                  {f.keys.map((k, i) => (
                    <Grid key={i} gridDefinition={[{ colspan: 8 }, { colspan: 2 }]}>
                      <Input value={k} ariaLabel={`Key ${i + 1}`} placeholder={f.format === "JSON" ? "$.ip" : "ip"} onChange={({ detail }) => set({ ...f, keys: f.keys.map((x, j) => (j === i ? detail.value : x)) })} />
                      <Button disabled={f.keys.length === 1} onClick={() => set({ ...f, keys: f.keys.filter((_, j) => j !== i) })}>
                        Remove
                      </Button>
                    </Grid>
                  ))}
                  <Button disabled={f.keys.length >= 4} onClick={() => set({ ...f, keys: [...f.keys, ""] })}>
                    Add key
                  </Button>
                </SpaceBetween>
              </FormField>
              <FormField label="Aggregate on">
                <RadioGroup
                  value={f.aggregateOn}
                  onChange={({ detail }) => set({ ...f, aggregateOn: detail.value as InsightRuleForm["aggregateOn"] })}
                  items={[
                    { value: "Count", label: "Count", description: "The number of events per contributor." },
                    { value: "Sum", label: "Sum", description: "The sum of a numeric field per contributor." },
                  ]}
                />
              </FormField>
              {f.aggregateOn === "Sum" && (
                <FormField label="Field to sum">
                  <Input value={f.valueOf} placeholder={f.format === "JSON" ? "$.bytes" : "size"} onChange={({ detail }) => set({ ...f, valueOf: detail.value })} />
                </FormField>
              )}
              <FormField label={<>Filters - <i>optional</i></>} description="Only events matching every filter count.">
                <SpaceBetween size="xs">
                  {f.filters.map((x, i) => {
                    const update = (n: Partial<InsightRuleForm["filters"][number]>) => set({ ...f, filters: f.filters.map((y, j) => (j === i ? { ...y, ...n } : y)) });
                    return (
                      <Grid key={i} gridDefinition={[{ colspan: 4 }, { colspan: 3 }, { colspan: 3 }, { colspan: 2 }]}>
                        <Input value={x.match} placeholder="$.status" ariaLabel="Filter field" onChange={({ detail }) => update({ match: detail.value })} />
                        <Select selectedOption={OPERATORS.find((o) => o.value === x.operator)!} options={OPERATORS} onChange={({ detail }) => update({ operator: detail.selectedOption.value as typeof x.operator })} />
                        <Input value={x.value} disabled={x.operator === "IsPresent"} placeholder="Value" ariaLabel="Filter value" onChange={({ detail }) => update({ value: detail.value })} />
                        <Button onClick={() => set({ ...f, filters: f.filters.filter((_, j) => j !== i) })}>Remove</Button>
                      </Grid>
                    );
                  })}
                  <Button onClick={() => set({ ...f, filters: [...f.filters, { match: "", operator: "In", value: "" }] })}>Add filter</Button>
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </Container>
          {!insightRuleError(f) && <CodeBlock label="Rule definition" code={JSON.stringify(JSON.parse(buildInsightRule(f, [group.name])), null, 2)} />}
        </SpaceBetween>
      )}
      error={insightRuleError}
      submit={(group, rule) => api("/api/logs/insight-rules", { method: "POST", body: JSON.stringify({ group, rule }) })}
      success="The Contributor Insights rule was created."
      saveLabel="Create"
    />
  );
}
