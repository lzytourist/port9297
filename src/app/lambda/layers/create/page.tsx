"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FileUpload from "@cloudscape-design/components/file-upload";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { layerNameError, RUNTIMES } from "@/lib/lambda";

export default function CreateLayerPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Layers", href: "/lambda/layers" },
    { text: "Create layer", href: "/lambda/layers/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [architectures, setArchitectures] = useState<string[]>([]);
  const [runtimes, setRuntimes] = useState<string[]>([]);
  const [license, setLicense] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = layerNameError(name) ?? (!files.length ? "Upload a .zip file." : files[0].size > 50 * 1024 * 1024 ? "The .zip file can be at most 50 MB." : null);

  async function create() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const form = new FormData();
    form.set("name", name);
    form.set("description", description);
    form.set("zip", files[0]);
    form.set("license", license);
    runtimes.forEach((r) => form.append("runtime", r));
    architectures.forEach((a) => form.append("architecture", a));
    const done = await run(
      () => api<{ version: number }>("/api/lambda/layers", { method: "POST", body: form }),
      `Successfully created layer ${name} version.`,
      { successPath: `/lambda/layers/${name}`, inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/lambda/layers");
      router.push(`/lambda/layers/${name}`);
    } else setError(done.error);
  }

  return (
    <ContentLayout header={<Header variant="h1">Create layer</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/lambda/layers")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Layer configuration</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name" constraintText="Up to 64 letters, numbers, hyphens and underscores.">
                <Input value={name} onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField label={<>Description - <i>optional</i></>}>
                <Textarea value={description} onChange={({ detail }) => setDescription(detail.value)} />
              </FormField>
              <FormField label="Upload a .zip file" description="Put a Node.js layer's packages under nodejs/node_modules/, and a Python layer's under python/." constraintText="Maximum 50 MB.">
                <FileUpload
                  value={files}
                  accept=".zip,application/zip"
                  onChange={({ detail }) => setFiles(detail.value)}
                  showFileSize
                  i18nStrings={{
                    uploadButtonText: () => "Upload",
                    dropzoneText: () => "Drop a .zip file to upload",
                    removeFileAriaLabel: () => "Remove file",
                    errorIconAriaLabel: "Error",
                    warningIconAriaLabel: "Warning",
                  }}
                />
              </FormField>
              <FormField label={<>Compatible architectures - <i>optional</i></>} description="Choose the compatible instruction set architectures for your layer.">
                <SpaceBetween direction="horizontal" size="l">
                  {["x86_64", "arm64"].map((a) => (
                    <Checkbox key={a} checked={architectures.includes(a)} onChange={({ detail }) => setArchitectures(detail.checked ? [...architectures, a] : architectures.filter((x) => x !== a))}>
                      {a}
                    </Checkbox>
                  ))}
                </SpaceBetween>
              </FormField>
              <FormField label={<>Compatible runtimes - <i>optional</i></>} description="Choose up to 15 runtimes.">
                <Multiselect
                  placeholder="Runtimes"
                  selectedOptions={RUNTIMES.filter((r) => runtimes.includes(r.id)).map((r) => ({ value: r.id, label: r.label }))}
                  options={RUNTIMES.map((r) => ({ value: r.id, label: r.label }))}
                  onChange={({ detail }) => setRuntimes(detail.selectedOptions.map((o) => o.value!))}
                />
              </FormField>
              <FormField label={<>License - <i>optional</i></>}>
                <Input value={license} placeholder="MIT" onChange={({ detail }) => setLicense(detail.value)} />
              </FormField>
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
