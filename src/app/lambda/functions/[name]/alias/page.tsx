"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Textarea from "@cloudscape-design/components/textarea";
import { useApi } from "@/components/InstanceProvider";
import { FunctionEditPage } from "@/components/lambda";
import { api } from "@/lib/api";
import { aliasNameError, functionHref, type Alias, type Version } from "@/lib/lambda";

interface AliasForm {
  name: string;
  description: string;
  version: string;
  weighted: string;
  weight: string;
}

export default function AliasPage() {
  return (
    <Suspense>
      <AliasForm />
    </Suspense>
  );
}

function AliasForm() {
  const { name: fn } = useParams<{ name: string }>();
  const editing = useSearchParams().get("name");
  const { data: versions } = useApi<{ versions: Version[] }>(`/api/lambda/functions/${fn}/versions`);
  const { data: aliases } = useApi<{ aliases: Alias[] }>(`/api/lambda/functions/${fn}/aliases`);
  if (!versions || !aliases) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const existing = aliases.aliases.find((a) => a.name === editing);
  const options = versions.versions.map((v) => ({ value: v.version, label: v.version, description: v.description || undefined }));
  const published = options.filter((o) => o.value !== "$LATEST");
  return (
    <FunctionEditPage<AliasForm>
      title={existing ? "Edit alias" : "Create alias"}
      back={(n) => functionHref(n, "aliases")}
      initial={() => ({
        name: existing?.name ?? "",
        description: existing?.description ?? "",
        version: existing?.version ?? published[0]?.value ?? "$LATEST",
        weighted: existing?.additional?.version ?? "",
        weight: existing?.additional ? String(Math.round(existing.additional.weight * 100)) : "",
      })}
      render={(a, set) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Alias configuration</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name" constraintText="Up to 128 letters, numbers, hyphens and underscores. It can't be only numbers.">
                <Input value={a.name} disabled={Boolean(existing)} onChange={({ detail }) => set({ ...a, name: detail.value })} />
              </FormField>
              <FormField label={<>Description - <i>optional</i></>}>
                <Textarea value={a.description} onChange={({ detail }) => set({ ...a, description: detail.value })} />
              </FormField>
              <FormField label="Version" description="Choose the version the alias points to.">
                <Select selectedOption={options.find((o) => o.value === a.version) ?? null} options={options} onChange={({ detail }) => set({ ...a, version: detail.selectedOption.value! })} />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container>
            <ExpandableSection headerText={<>Weighted alias - <i>optional</i></>} headerDescription="Send a share of the traffic to a second version, to try it out before moving the alias to it." defaultExpanded={Boolean(a.weighted)}>
              <SpaceBetween size="l">
                <FormField label="Additional version">
                  <Select
                    placeholder="Choose a version"
                    selectedOption={published.find((o) => o.value === a.weighted) ?? null}
                    options={[{ value: "", label: "None" }, ...published.filter((o) => o.value !== a.version)]}
                    onChange={({ detail }) => set({ ...a, weighted: detail.selectedOption.value!, weight: detail.selectedOption.value ? a.weight || "10" : "" })}
                  />
                </FormField>
                {a.weighted && (
                  <FormField label="Weight" description="The percentage of traffic that goes to the additional version." constraintText="1 to 99 %">
                    <Input type="number" value={a.weight} onChange={({ detail }) => set({ ...a, weight: detail.value })} />
                  </FormField>
                )}
              </SpaceBetween>
            </ExpandableSection>
          </Container>
        </SpaceBetween>
      )}
      error={(a) =>
        aliasNameError(a.name) ??
        (!existing && aliases.aliases.some((x) => x.name === a.name) ? "An alias with this name already exists." : null) ??
        (a.weighted && a.version === "$LATEST" ? "A weighted alias must point to published versions." : null) ??
        (a.weighted && !(Number(a.weight) >= 1 && Number(a.weight) <= 99) ? "The weight must be from 1 to 99 %." : null)
      }
      submit={(name, a) =>
        api(`/api/lambda/functions/${name}/aliases`, {
          method: "PUT",
          body: JSON.stringify({
            exists: Boolean(existing),
            alias: {
              name: a.name,
              description: a.description,
              version: a.version,
              additional: a.weighted ? { version: a.weighted, weight: Number(a.weight) / 100 } : null,
            },
          }),
        })
      }
      success={existing ? "Successfully updated the alias." : "Successfully created the alias."}
    />
  );
}
