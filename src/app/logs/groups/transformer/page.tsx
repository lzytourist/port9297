"use client";

import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeEditor from "@/components/CodeEditor";
import { GroupEditPage, putSetting } from "@/components/logs";
import { fromTransformerConfig, PARSERS, PROCESSORS, transformerError, type TransformerStep } from "@/lib/logs";

const template = (type: string) => JSON.stringify([...PARSERS, ...PROCESSORS].find((p) => p.value === type)?.params ?? {}, null, 2);

function Step({ step, index, onChange, onRemove }: { step: TransformerStep; index: number; onChange: (s: TransformerStep) => void; onRemove?: () => void }) {
  const options = index === 0 ? PARSERS : PROCESSORS;
  return (
    <Container
      header={
        <Header variant="h3" actions={onRemove && <Button onClick={onRemove}>Remove</Button>}>
          {index === 0 ? "Parser" : `Processor ${index}`}
        </Header>
      }
    >
      <SpaceBetween size="m">
        <FormField label={index === 0 ? "Choose a parser" : "Choose processors"}>
          <Select
            selectedOption={options.find((o) => o.value === step.type) ?? null}
            options={options}
            filteringType="auto"
            onChange={({ detail }) => onChange({ type: detail.selectedOption.value!, params: template(detail.selectedOption.value!) })}
          />
        </FormField>
        <FormField label="Parameters" description="The processor's settings, as JSON.">
          <CodeEditor ariaLabel={`Parameters for ${step.type}`} value={step.params} onChange={(params) => onChange({ ...step, params })} rows={5} />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

export default function TransformerPage() {
  return (
    <GroupEditPage<TransformerStep[]>
      title="Transformer"
      description="Parse and change this log group's events as they're ingested. A parser comes first, then up to 19 processors, applied in order."
      tab="transformer"
      load="transformer"
      initial={(_, loaded) => {
        const t = (loaded as { transformer: { config: Record<string, unknown>[] } | null }).transformer;
        return t ? fromTransformerConfig(t.config) : [{ type: "parseJSON", params: "{}" }];
      }}
      render={(steps, set) => (
        <SpaceBetween size="l">
          {steps.map((s, i) => (
            <Step key={i} step={s} index={i} onChange={(n) => set(steps.map((x, j) => (j === i ? n : x)))} onRemove={i > 0 ? () => set(steps.filter((_, j) => j !== i)) : undefined} />
          ))}
          <Button iconName="add-plus" disabled={steps.length >= 20} onClick={() => set([...steps, { type: "addKeys", params: template("addKeys") }])}>
            Add processor
          </Button>
          <Alert type="info" header="Transformation preview isn't available">
            AWS Emulator doesn&apos;t implement TestTransformer, so the console can&apos;t preview a transformer on sample events. Save it and send some events to see the result.
          </Alert>
        </SpaceBetween>
      )}
      error={transformerError}
      submit={(name, steps) => putSetting(name, "transformer", steps)}
      success="The transformer was saved. New log events are transformed as they arrive."
      saveLabel="Save"
    />
  );
}
