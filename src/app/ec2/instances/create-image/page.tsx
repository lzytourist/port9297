"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { ec2Crumbs, imageHref, instanceHref, instancePath } from "@/components/ec2";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { imageDescriptionError, imageNameError, MAX_TAGS, tagsError, type InstanceDetails } from "@/lib/ec2";

export default function CreateImagePage() {
  return (
    <Suspense>
      <CreateImage />
    </Suspense>
  );
}

function CreateImage() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const { data: i, error, isLoading } = useApi<InstanceDetails>(id ? instancePath(id) : null);
  useBreadcrumbs(ec2Crumbs("instances", { text: id, href: instanceHref(id) }, { text: "Create image", href: `/ec2/instances/create-image?id=${id}` }));
  if (isLoading) return <StatusIndicator type="loading">Loading instance</StatusIndicator>;
  if (error || !i) return <Alert type="error" header="Couldn't load the instance">{error?.message}</Alert>;
  return <CreateImageForm i={i} />;
}

function CreateImageForm({ i }: { i: InstanceDetails }) {
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [reboot, setReboot] = useState(true);
  const [volumes, setVolumes] = useState(i.blockDevices.map((b) => ({ device: b.device, size: b.size ?? 8, deleteOnTermination: b.deleteOnTermination, type: b.volumeType ?? "gp3" })));
  const [tags, setTags] = useState<{ key: string; value: string }[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = imageNameError(name) ?? imageDescriptionError(description) ?? tagsError(tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () =>
        api<{ imageId: string }>(instancePath(i.id, "image"), {
          method: "POST",
          body: JSON.stringify({ name, description, reboot, volumes: volumes.map((v) => ({ device: v.device, size: v.size, min: v.size, deleteOnTermination: v.deleteOnTermination })), tags }),
        }),
      (v) => `Successfully created ${v.imageId} from instance ${i.id}.`,
      { successPath: "/ec2/images", inlineError: true },
    );
    setBusy(false);
    if (r.ok) {
      await invalidate("/api/ec2/images");
      router.push(imageHref(r.value.imageId));
    } else setFailure(r.error);
  };
  return (
    <Form
      header={<Header variant="h1" description="An image (also referred to as an AMI) defines the programs and settings that are applied when you launch an EC2 instance.">Create image</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push(instanceHref(i.id))}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create image
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Image details</Header>}>
          <SpaceBetween size="l">
            <FormField label="Instance ID">{i.id}{i.name ? ` (${i.name})` : ""}</FormField>
            <FormField label="Image name" constraintText="3-128 characters. Can't be modified after creation." errorText={touched ? imageNameError(name) : null}>
              <Input value={name} onChange={({ detail }) => setName(detail.value)} ariaLabel="Image name" />
            </FormField>
            <FormField label="Image description - optional" constraintText="Maximum 255 characters" errorText={touched ? imageDescriptionError(description) : null}>
              <Textarea value={description} rows={2} placeholder="Image description" onChange={({ detail }) => setDescription(detail.value)} ariaLabel="Image description" />
            </FormField>
            <FormField label="Reboot instance" description="When selected, Amazon EC2 reboots the instance so that data is at rest when snapshots of the attached volumes are taken. This ensures data consistency.">
              <Checkbox checked={reboot} onChange={({ detail }) => setReboot(detail.checked)}>
                Reboot instance
              </Checkbox>
            </FormField>
          </SpaceBetween>
        </Container>
        <Table
          header={<Header variant="h2">Instance volumes</Header>}
          items={volumes}
          columnDefinitions={[
            { id: "type", header: "Storage type", cell: () => "EBS" },
            { id: "device", header: "Device", cell: (v) => v.device },
            { id: "snapshot", header: "Snapshot", cell: () => "Create new snapshot from volume" },
            // The emulator doesn't resize volumes in CreateImage: the size is shown, not edited.
            { id: "size", header: "Size (GiB)", cell: (v) => v.size },
            { id: "volumeType", header: "Volume type", cell: (v) => v.type },
            {
              id: "delete",
              header: "Delete on termination",
              cell: (v) => (
                <Checkbox checked={v.deleteOnTermination} onChange={({ detail }) => setVolumes(volumes.map((x) => (x.device === v.device ? { ...x, deleteOnTermination: detail.checked } : x)))}>
                  Enable
                </Checkbox>
              ),
            },
          ]}
        />
        <Container header={<Header variant="h2" description="The tags are applied to the image and to the snapshots it creates.">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
