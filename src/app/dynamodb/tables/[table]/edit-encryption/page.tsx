"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { EncryptionFields, encryptionFormError, TableEditPage, type EncryptionForm } from "@/components/dynamodb";

export default function EditEncryptionPage() {
  return (
    <TableEditPage<EncryptionForm>
      title="Manage encryption"
      setting="encryption"
      tab="settings"
      initial={({ table }) => ({ type: table.encryption.type, keyArn: table.encryption.type === "CUSTOMER_MANAGED" ? (table.encryption.keyArn ?? "") : "" })}
      render={(e, set) => (
        <Container header={<Header variant="h2" description="All user data stored in DynamoDB is fully encrypted at rest. Choose who owns and manages the key.">Encryption at rest</Header>}>
          <EncryptionFields value={e} onChange={set} />
        </Container>
      )}
      error={encryptionFormError}
      success="The encryption settings are being updated."
    />
  );
}
