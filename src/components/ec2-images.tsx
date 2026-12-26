"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Checkbox from "@cloudscape-design/components/checkbox";
import { invalidate } from "@/components/InstanceProvider";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import type { Image } from "@/lib/ec2";

/** Deregister AMI, with the option to delete its snapshots too. */
export function DeregisterModal({ image, onDismiss, onDone }: { image: Image; onDismiss: () => void; onDone: () => void }) {
  const [deleteSnapshots, setDeleteSnapshots] = useState(false);
  const snapshots = image.blockDevices.map((b) => b.snapshotId).filter(Boolean);
  return (
    <FormModal
      title="Deregister AMI"
      submitLabel="Deregister AMI"
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        const r = await run(() => api(`/api/ec2/image?id=${encodeURIComponent(image.id)}${deleteSnapshots ? "&deleteSnapshots=1" : ""}`, { method: "DELETE" }), `Successfully deregistered ${image.id}.`, { inlineError: true, successPath: "/ec2/images" });
        if (r.ok) {
          await Promise.all([invalidate("/api/ec2/images"), invalidate("/api/ec2/dashboard")]);
          onDone();
        }
        return r;
      }}
    >
      <Box>
        Deregister <b>{image.id}</b> ({image.name})? You can no longer launch instances from it. Instances already launched from it keep running.
      </Box>
      <Checkbox checked={deleteSnapshots} onChange={({ detail }) => setDeleteSnapshots(detail.checked)} description={snapshots.length ? `Snapshots: ${snapshots.join(", ")}` : "This AMI has no snapshots."}>
        Delete associated snapshots
      </Checkbox>
    </FormModal>
  );
}
