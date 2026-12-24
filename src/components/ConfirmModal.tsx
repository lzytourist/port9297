"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";

/**
 * A destructive-action dialog. Like the console, it can require typing a phrase
 * (for example the bucket name) before the confirm button works.
 */
export default function ConfirmModal(props: {
  visible: boolean;
  title: string;
  confirmLabel: string;
  /** If set, the user must type this exactly. */
  confirmPhrase?: string;
  /** Keeps the confirm button off, for example until a key is deactivated. */
  confirmDisabled?: boolean;
  warning?: React.ReactNode;
  children?: React.ReactNode;
  onConfirm: () => Promise<void> | void;
  onDismiss: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = !props.confirmDisabled && (!props.confirmPhrase || typed === props.confirmPhrase);

  const close = () => {
    setTyped("");
    props.onDismiss();
  };

  return (
    <Modal
      visible={props.visible}
      onDismiss={close}
      header={props.title}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!ready}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await props.onConfirm();
                } finally {
                  setBusy(false);
                  setTyped("");
                }
              }}
            >
              {props.confirmLabel}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {props.warning && <Alert type="warning">{props.warning}</Alert>}
        {props.children}
        {props.confirmPhrase && (
          <FormField label={<>To confirm, type <i>{props.confirmPhrase}</i> in the field.</>}>
            <Input value={typed} onChange={({ detail }) => setTyped(detail.value)} placeholder={props.confirmPhrase} />
          </FormField>
        )}
      </SpaceBetween>
    </Modal>
  );
}
