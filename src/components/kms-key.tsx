"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { useInstance } from "@/components/InstanceProvider";
import { AccountsEditor, download, keyPath, PrincipalTable, refreshKeys } from "@/components/kms";
import { useAction, type ActionResult } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { regionName } from "@/lib/regions";
import {
  accountsError,
  aliasError,
  buildKeyPolicy,
  descriptionError,
  keyHref,
  keyName,
  keyTypeLabel,
  ON_DEMAND_LIMIT,
  onDemandUsed,
  parseKeyPolicy,
  policyError,
  rotationPeriodError,
  tagsError,
  usageLabel,
  type KeyDetails,
  type PolicyPermissions,
} from "@/lib/kms";

type Run = ReturnType<typeof useAction>;

/** Runs a change from a dialog, then refreshes the key and closes the dialog when it worked. */
function useSave(onDone: () => void) {
  return async (run: Run, call: () => Promise<unknown>, message: string) => {
    const r = await run(call, message, { inlineError: true });
    await refreshKeys();
    if (r.ok) onDone();
    return r;
  };
}

const pretty = (json: string) => {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
};

const principalRow = (arn: string) => {
  const m = /^arn:aws:iam::\d{12}:(user|role)\/(?:.*\/)?([^/]+)$/.exec(arn);
  return { arn, name: m?.[2] ?? arn, type: m?.[1] === "role" ? "Role" : m ? "User" : "-" };
};

// ---------- General configuration ----------

export function EditDescriptionModal({ k, onDismiss }: { k: KeyDetails; onDismiss: () => void }) {
  const [description, setDescription] = useState(k.description);
  const save = useSave(onDismiss);
  return (
    <FormModal
      title="Edit description"
      submitLabel="Save changes"
      problem={descriptionError(description)}
      onDismiss={onDismiss}
      onSubmit={(run) => save(run, () => api(keyPath(k.id), { method: "PATCH", body: JSON.stringify({ description }) }), "Saved the key's description.")}
    >
      <FormField label="Description" description="Don't include confidential information.">
        <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
      </FormField>
    </FormModal>
  );
}

// ---------- Key policy ----------

function PrincipalsSection(props: {
  title: string;
  description: string;
  principals: string[];
  readOnly: boolean;
  onSave: (run: Run, principals: string[], message: string) => Promise<ActionResult<unknown>>;
  children?: React.ReactNode;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const run = useAction();
  const rows = props.principals.map(principalRow);
  return (
    <SpaceBetween size="l">
      <Table
        header={
          <Header
            counter={`(${rows.length})`}
            description={props.description}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={props.readOnly || !selected.length}
                  onClick={async () => {
                    const r = await props.onSave(run, props.principals.filter((p) => !selected.includes(p)), `Removed ${selected.length} from ${props.title.toLowerCase()}.`);
                    if (r.ok) setSelected([]);
                  }}
                >
                  Remove
                </Button>
                <Button
                  disabled={props.readOnly}
                  onClick={() => {
                    setChosen([]);
                    setAdding(true);
                  }}
                >
                  Add
                </Button>
              </SpaceBetween>
            }
          >
            {props.title}
          </Header>
        }
        items={rows}
        selectionType="multi"
        trackBy="arn"
        selectedItems={rows.filter((r) => selected.includes(r.arn))}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems.map((r) => r.arn))}
        ariaLabels={{ itemSelectionLabel: (_, r) => r.name, allItemsSelectionLabel: () => "Select all", selectionGroupLabel: props.title }}
        empty={<Box textAlign="center" color="inherit">No {props.title.toLowerCase()}</Box>}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (r) => r.name },
          { id: "type", header: "Type", cell: (r) => r.type },
          { id: "arn", header: "ARN", cell: (r) => r.arn },
        ]}
      />
      {props.children}
      {adding && (
        <FormModal
          title={`Add ${props.title.toLowerCase()}`}
          submitLabel="Add"
          size="large"
          problem={chosen.length ? null : "Choose at least one user or role."}
          onDismiss={() => setAdding(false)}
          onSubmit={(r) => props.onSave(r, [...props.principals, ...chosen], `Added ${chosen.length} to ${props.title.toLowerCase()}.`).then((x) => {
              if (x.ok) setAdding(false);
              return x;
            })
          }
        >
          <PrincipalTable title="Users and roles" description="Choose the IAM users and roles to add." selected={chosen} onChange={(arns) => setChosen(arns.filter((a) => !props.principals.includes(a)))} />
        </FormModal>
      )}
    </SpaceBetween>
  );
}

function AccountsSection({ k, perms, save }: { k: KeyDetails; perms: PolicyPermissions; save: (run: Run, p: PolicyPermissions, msg: string) => Promise<ActionResult<unknown>> }) {
  const [adding, setAdding] = useState(false);
  const [accounts, setAccounts] = useState<string[]>([""]);
  const [selected, setSelected] = useState<string[]>([]);
  const run = useAction();
  const readOnly = k.manager !== "CUSTOMER";
  return (
    <>
      <Table
        header={
          <Header
            counter={`(${perms.accounts.length})`}
            description="Administrators in these accounts decide who in them can use the key."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={readOnly || !selected.length}
                  onClick={async () => {
                    const r = await save(run, { ...perms, accounts: perms.accounts.filter((a) => !selected.includes(a)) }, "Removed the AWS accounts.");
                    if (r.ok) setSelected([]);
                  }}
                >
                  Remove
                </Button>
                <Button
                  disabled={readOnly}
                  onClick={() => {
                    setAccounts([""]);
                    setAdding(true);
                  }}
                >
                  Add other AWS accounts
                </Button>
              </SpaceBetween>
            }
          >
            Other AWS accounts
          </Header>
        }
        items={perms.accounts.map((id) => ({ id }))}
        selectionType="multi"
        trackBy="id"
        selectedItems={selected.map((id) => ({ id }))}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems.map((x) => x.id))}
        ariaLabels={{ itemSelectionLabel: (_, x) => x.id, allItemsSelectionLabel: () => "Select all", selectionGroupLabel: "Accounts" }}
        empty={<Box textAlign="center" color="inherit">No other AWS accounts</Box>}
        columnDefinitions={[{ id: "id", header: "AWS account ID", cell: (x) => x.id }]}
      />
      {adding && (
        <FormModal
          title="Add other AWS accounts"
          submitLabel="Save changes"
          problem={accounts.length ? accountsError([...perms.accounts, ...accounts]) : "Add an AWS account."}
          onDismiss={() => setAdding(false)}
          onSubmit={(r) => save(r, { ...perms, accounts: [...perms.accounts, ...accounts] }, "Added the AWS accounts.").then((x) => {
              if (x.ok) setAdding(false);
              return x;
            })
          }
        >
          <AccountsEditor accounts={accounts} onChange={setAccounts} />
        </FormModal>
      )}
    </>
  );
}

export function KeyPolicyTab({ k }: { k: KeyDetails }) {
  const run = useAction();
  const perms = parseKeyPolicy(k.policy, k.account);
  const readOnly = k.manager !== "CUSTOMER" || k.state === "PendingDeletion";
  const [view, setView] = useState<"default" | "policy">(perms && k.manager === "CUSTOMER" ? "default" : "policy");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const putPolicy = async (r: Run, policy: string, message: string): Promise<ActionResult<unknown>> => {
    const result = await r(() => api(keyPath(k.id, "policy"), { method: "PUT", body: JSON.stringify({ policy }) }), message);
    await refreshKeys();
    return result;
  };
  const save = (r: Run, p: PolicyPermissions, message: string) => putPolicy(r, buildKeyPolicy({ account: k.account, usage: k.keyUsage, spec: k.keySpec, origin: k.origin, multiRegion: k.multiRegion }, p), message);
  if (view === "default" && perms)
    return (
      <Container
        header={
          <Header variant="h2" actions={<Button onClick={() => setView("policy")}>Switch to policy view</Button>}>
            Key policy
          </Header>
        }
      >
        <SpaceBetween size="xl">
          <PrincipalsSection
            title="Key administrators"
            description="IAM users and roles that can manage the key."
            principals={perms.admins}
            readOnly={readOnly}
            onSave={(r, admins, msg) => save(r, { ...perms, admins }, msg)}
          >
            <FormField label="Key deletion">
              <Checkbox
                disabled={readOnly || !perms.admins.length}
                checked={perms.allowAdminsDelete}
                onChange={({ detail }) => save(run, { ...perms, allowAdminsDelete: detail.checked }, detail.checked ? "Key administrators can now delete the key." : "Key administrators can no longer delete the key.")}
              >
                Allow key administrators to delete this key.
              </Checkbox>
            </FormField>
          </PrincipalsSection>
          <PrincipalsSection
            title="Key users"
            description={`IAM users and roles that can use the key (${usageLabel(k.keyUsage).toLowerCase()}), and with AWS services that use it.`}
            principals={perms.users}
            readOnly={readOnly}
            onSave={(r, users, msg) => save(r, { ...perms, users }, msg)}
          />
          <AccountsSection k={k} perms={perms} save={save} />
        </SpaceBetween>
      </Container>
    );
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            editing === null ? (
              <SpaceBetween direction="horizontal" size="xs">
                {perms && k.manager === "CUSTOMER" && <Button onClick={() => setView("default")}>Switch to default view</Button>}
                {!readOnly && <Button onClick={() => setEditing(pretty(k.policy))}>Edit</Button>}
              </SpaceBetween>
            ) : (
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="link" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!!policyError(editing)}
                  onClick={async () => {
                    setBusy(true);
                    const r = await putPolicy(run, editing, "Saved the key policy.");
                    setBusy(false);
                    if (r.ok) setEditing(null);
                  }}
                >
                  Save changes
                </Button>
              </SpaceBetween>
            )
          }
        >
          Key policy
        </Header>
      }
    >
      <SpaceBetween size="m">
        {k.manager === "AWS" && <Alert type="info">You can&apos;t change the key policy of an AWS managed key.</Alert>}
        {k.manager === "CUSTOMER" && !perms && <Alert type="info">This policy has statements the default view can&apos;t show, so it&apos;s shown as JSON.</Alert>}
        {editing === null ? (
          <CodeBlock label="Key policy" code={pretty(k.policy)} />
        ) : (
          <>
            <CodeEditor ariaLabel="Key policy" value={editing} onChange={setEditing} rows={24} />
            {policyError(editing) && <StatusIndicator type="error">{policyError(editing)}</StatusIndicator>}
          </>
        )}
      </SpaceBetween>
    </Container>
  );
}

// ---------- Cryptographic configuration ----------

export function CryptoTab({ k }: { k: KeyDetails }) {
  const algorithms: [string, string[]][] = [
    ["Encryption algorithms", k.encryptionAlgorithms],
    ["Signing algorithms", k.signingAlgorithms],
    ["MAC algorithms", k.macAlgorithms],
    ["Key agreement algorithms", k.keyAgreementAlgorithms],
  ];
  return (
    <Container header={<Header variant="h2">Cryptographic configuration</Header>}>
      <ColumnLayout columns={3} variant="text-grid">
        <Field label="Key type">{keyTypeLabel(k.keySpec)}</Field>
        <Field label="Key spec">{k.keySpec}</Field>
        <Field label="Key usage">{usageLabel(k.keyUsage)}</Field>
        <Field label="Origin">{k.origin === "EXTERNAL" ? "External" : "AWS KMS"}</Field>
        {algorithms
          .filter(([, list]) => list.length)
          .map(([label, list]) => (
            <Field key={label} label={label}>
              {list.join(", ")}
            </Field>
          ))}
      </ColumnLayout>
    </Container>
  );
}

// ---------- Key material and rotations ----------

function RotationModal({ k, onDismiss }: { k: KeyDetails; onDismiss: () => void }) {
  const [enabled, setEnabled] = useState(k.rotation?.enabled ?? false);
  const [days, setDays] = useState(String(k.rotation?.periodDays ?? 365));
  const save = useSave(onDismiss);
  return (
    <FormModal
      title="Automatic key rotation"
      submitLabel="Save"
      problem={enabled ? rotationPeriodError(days) : null}
      onDismiss={onDismiss}
      onSubmit={(run) => save(run, () => api(keyPath(k.id, "rotation"), { method: "PUT", body: JSON.stringify({ enabled, periodDays: Number(days) }) }), enabled ? `Automatic rotation is on: every ${days} days.` : "Automatic rotation is off.")}
    >
      <FormField label="Key rotation">
        <RadioGroup
          value={enabled ? "on" : "off"}
          onChange={({ detail }) => setEnabled(detail.value === "on")}
          items={[
            { value: "off", label: "Disable" },
            { value: "on", label: "Enable" },
          ]}
        />
      </FormField>
      {enabled && (
        <FormField label="Rotation period (in days)" description="How often KMS makes new key material for the key." constraintText="Between 90 and 2560 days. The default is 365.">
          <Input type="number" value={days} onChange={({ detail }) => setDays(detail.value)} />
        </FormField>
      )}
    </FormModal>
  );
}

function RotateNowModal({ k, onDismiss }: { k: KeyDetails; onDismiss: () => void }) {
  const save = useSave(() => {
    onDismiss();
    // The rotation runs in the background: it's listed a moment later.
    setTimeout(refreshKeys, 2000);
  });
  const left = ON_DEMAND_LIMIT - onDemandUsed(k.rotations);
  return (
    <FormModal title="Rotate key" submitLabel="Rotate key" onDismiss={onDismiss} onSubmit={(run) => save(run, () => api(keyPath(k.id, "rotation"), { method: "POST" }), "Rotation started: new key material becomes current. Data encrypted before stays decryptable.")}>
      <Box>
        KMS makes new key material for <b>{keyName(k)}</b> and uses it from now on. Earlier key material is kept, so data it encrypted can still be decrypted. Automatic rotation, if on, continues on its schedule.
      </Box>
      <Box>
        You can rotate this key on demand {left} more {left === 1 ? "time" : "times"} (up to {ON_DEMAND_LIMIT}).
      </Box>
    </FormModal>
  );
}

export function RotationTab({ k }: { k: KeyDetails }) {
  const [modal, setModal] = useState<"auto" | "now" | null>(null);
  const usable = k.state === "Enabled";
  const isReplica = k.multiRegionType === "REPLICA";
  const r = k.rotation;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" description="KMS makes new key material on a schedule." actions={<Button disabled={!usable || isReplica} onClick={() => setModal("auto")}>Edit</Button>}>Automatic key rotation</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Status">
            <StatusIndicator type={r?.enabled ? "success" : "stopped"}>{r?.enabled ? "Enabled" : "Disabled"}</StatusIndicator>
          </Field>
          <Field label="Rotation period">{r?.enabled && r.periodDays ? `${r.periodDays} days` : "-"}</Field>
          <Field label="Next rotation date">{r?.enabled && r.nextRotation ? formatDate(r.nextRotation) : "-"}</Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2" description={isReplica ? "Rotate the primary key: replicas share its key material." : "Make new key material now."} actions={<Button disabled={!usable || isReplica} onClick={() => setModal("now")}>Rotate now</Button>}>On-demand key rotation</Header>}>
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="On-demand rotations used">{`${onDemandUsed(k.rotations)} of ${ON_DEMAND_LIMIT}`}</Field>
          <Field label="Current key material ID">{k.currentMaterialId ?? "-"}</Field>
        </ColumnLayout>
      </Container>
      <Table
        header={<Header counter={`(${k.rotations.length})`}>Key rotations</Header>}
        items={k.rotations}
        empty={<Box textAlign="center" color="inherit">The key hasn&apos;t been rotated.</Box>}
        columnDefinitions={[
          { id: "date", header: "Rotation date", cell: (x) => formatDate(x.date) },
          { id: "type", header: "Rotation type", cell: (x) => (x.type === "ON_DEMAND" ? "On-demand" : x.type === "AUTOMATIC" ? "Automatic" : (x.type ?? "-")) },
          { id: "material", header: "Key material ID", cell: (x) => x.materialId ?? "-" },
          { id: "state", header: "State", cell: (x) => (x.state === "CURRENT" ? "Current" : x.state === "NON_CURRENT" ? "Non-current" : (x.state ?? "-")) },
        ]}
      />
      {modal === "auto" && <RotationModal k={k} onDismiss={() => setModal(null)} />}
      {modal === "now" && <RotateNowModal k={k} onDismiss={() => setModal(null)} />}
    </SpaceBetween>
  );
}

export function KeyMaterialTab({ k, onDelete }: { k: KeyDetails; onDelete: () => void }) {
  const router = useRouter();
  const pending = k.state === "PendingImport";
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Key material you imported. KMS can't make more of it: keep a copy."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button disabled={pending || k.state === "PendingDeletion"} onClick={onDelete}>
                Delete key material
              </Button>
              <Button variant={pending ? "primary" : "normal"} disabled={k.state === "PendingDeletion"} onClick={() => router.push(`/kms/import?id=${encodeURIComponent(k.id)}`)}>
                {pending ? "Import key material" : "Reimport key material"}
              </Button>
            </SpaceBetween>
          }
        >
          Key material
        </Header>
      }
    >
      <ColumnLayout columns={3} variant="text-grid">
        <Field label="Key material status">{pending ? <StatusIndicator type="pending">Pending import</StatusIndicator> : <StatusIndicator type="success">Imported</StatusIndicator>}</Field>
        <Field label="Expiration date">{pending ? "-" : k.expirationModel === "KEY_MATERIAL_EXPIRES" ? formatDate(k.validTo) : "Doesn't expire"}</Field>
        <Field label="Key material ID">{k.currentMaterialId ?? "-"}</Field>
      </ColumnLayout>
    </Container>
  );
}

// ---------- Public key ----------

export function PublicKeyTab({ k }: { k: KeyDetails }) {
  return (
    <Container
      header={
        <Header variant="h2" description="Share the public key so others can verify signatures or encrypt data outside KMS." actions={<Button iconName="download" onClick={() => download(`${keyName(k).replace(/[^\w.-]/g, "_")}.pem`, k.publicKey ?? "", "application/x-pem-file")}>Download</Button>}>
          Public key
        </Header>
      }
    >
      <CodeBlock label="Public key" code={k.publicKey ?? ""} />
    </Container>
  );
}

// ---------- Aliases ----------

export function AliasesTab({ k }: { k: KeyDetails }) {
  const { region } = useInstance();
  const [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<"create" | "delete" | null>(null);
  const [alias, setAlias] = useState("");
  const close = () => setModal(null);
  const save = useSave(() => {
    setSelected(null);
    close();
  });
  const customer = k.manager === "CUSTOMER";
  const rows = k.aliases.map((a) => ({ name: a.replace(/^alias\//, ""), arn: `arn:aws:kms:${region}:${k.account}:${a}` }));
  return (
    <>
      <Table
        header={
          <Header
            counter={`(${rows.length})`}
            actions={
              customer && (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={!selected} onClick={() => setModal("delete")}>
                    Delete
                  </Button>
                  <Button
                    disabled={k.state === "PendingDeletion"}
                    onClick={() => {
                      setAlias("");
                      setModal("create");
                    }}
                  >
                    Create alias
                  </Button>
                </SpaceBetween>
              )
            }
          >
            Aliases
          </Header>
        }
        items={rows}
        selectionType={customer ? "single" : undefined}
        trackBy="name"
        selectedItems={rows.filter((r) => r.name === selected)}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems[0]?.name ?? null)}
        ariaLabels={{ itemSelectionLabel: (_, r) => r.name, allItemsSelectionLabel: () => "Select all", selectionGroupLabel: "Aliases" }}
        empty={<Box textAlign="center" color="inherit">No aliases</Box>}
        columnDefinitions={[
          { id: "name", header: "Alias name", cell: (r) => r.name },
          { id: "arn", header: "Alias ARN", cell: (r) => r.arn },
        ]}
      />
      {modal === "create" && (
        <FormModal title="Create alias" submitLabel="Create alias" problem={aliasError(alias)} onDismiss={close} onSubmit={(run) => save(run, () => api(keyPath(k.id, "aliases"), { method: "POST", body: JSON.stringify({ alias }) }), `Created the alias ${alias}.`)}>
          <FormField label="Alias name" description="A display name for the key, unique in the account and Region." constraintText="Letters, numbers, slashes (/), underscores (_) and dashes (-). Can't begin with aws/.">
            <Input value={alias} placeholder="Enter alias" onChange={({ detail }) => setAlias(detail.value)} />
          </FormField>
        </FormModal>
      )}
      {modal === "delete" && selected && (
        <FormModal title="Delete alias" submitLabel="Delete" onDismiss={close} onSubmit={(run) => save(run, () => api(keyPath(k.id, "aliases", `&alias=${encodeURIComponent(selected)}`), { method: "DELETE" }), `Deleted the alias ${selected}.`)}>
          <Alert type="warning">
            Code that uses <b>alias/{selected}</b> to find the key stops working. The key itself isn&apos;t affected.
          </Alert>
        </FormModal>
      )}
    </>
  );
}

// ---------- Regionality ----------

export function RegionalityTab({ k }: { k: KeyDetails }) {
  const router = useRouter();
  const { selectRegion } = useInstance();
  const [changing, setChanging] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const save = useSave(() => setChanging(false));
  const isPrimary = k.multiRegionType === "PRIMARY";
  const open = (region: string) => {
    selectRegion(region);
    router.push(keyHref(k.id));
  };
  const rows = [...(k.primary ? [{ ...k.primary, type: "Primary" }] : []), ...k.replicas.map((r) => ({ ...r, type: "Replica" }))];
  return (
    <>
      <Table
        header={
          <Header
            counter={`(${rows.length})`}
            description="Keys in other Regions with the same key ID and key material."
            actions={
              isPrimary && (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={!k.replicas.length} onClick={() => setChanging(true)}>
                    Change primary Region
                  </Button>
                  <Button onClick={() => router.push(`/kms/replicate?id=${encodeURIComponent(k.id)}`)}>Create new replica keys</Button>
                </SpaceBetween>
              )
            }
          >
            Related multi-Region keys
          </Header>
        }
        items={rows}
        empty={<Box textAlign="center" color="inherit">No related keys</Box>}
        columnDefinitions={[
          { id: "region", header: "Region", cell: (r) => `${regionName(r.region)} (${r.region})` },
          { id: "type", header: "Type", cell: (r) => r.type },
          { id: "arn", header: "Key ARN", cell: (r) => r.arn },
          { id: "open", header: "", cell: (r) => <Button variant="inline-link" onClick={() => open(r.region)}>Open in {r.region}</Button> },
        ]}
      />
      {changing && (
        <FormModal
          title="Change primary Region"
          submitLabel="Change primary Region"
          problem={target ? null : "Choose a Region."}
          onDismiss={() => setChanging(false)}
          onSubmit={(run) => save(run, () => api(keyPath(k.id, "primary"), { method: "PUT", body: JSON.stringify({ region: target }) }), `The key in ${target} is becoming the primary key. This key becomes a replica.`)}
        >
          <FormField label="New primary Region" description="Choose the Region of one of the replica keys.">
            <Select
              selectedOption={target ? { value: target, label: `${regionName(target)} (${target})` } : null}
              placeholder="Choose a Region"
              options={k.replicas.map((r) => ({ value: r.region, label: `${regionName(r.region)} (${r.region})` }))}
              onChange={({ detail }) => setTarget(detail.selectedOption.value!)}
            />
          </FormField>
        </FormModal>
      )}
    </>
  );
}

// ---------- Tags ----------

export function TagsTab({ k }: { k: KeyDetails }) {
  const [editing, setEditing] = useState(false);
  const [tags, setTags] = useState(k.tags);
  const save = useSave(() => setEditing(false));
  return (
    <>
      <Table
        header={
          <Header
            counter={`(${k.tags.length})`}
            actions={
              <Button
                disabled={k.manager !== "CUSTOMER" || k.state === "PendingDeletion"}
                onClick={() => {
                  setTags(k.tags);
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            }
          >
            Tags
          </Header>
        }
        items={k.tags}
        empty={<Box textAlign="center" color="inherit">No tags</Box>}
        columnDefinitions={[
          { id: "key", header: "Tag key", cell: (t) => t.key },
          { id: "value", header: "Tag value", cell: (t) => t.value || "-" },
        ]}
      />
      {editing && (
        <FormModal title="Edit tags" submitLabel="Save changes" size="large" problem={tagsError(tags)} onDismiss={() => setEditing(false)} onSubmit={(run) => save(run, () => api(keyPath(k.id, "tags"), { method: "PUT", body: JSON.stringify({ tags }) }), "Saved the key's tags.")}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
    </>
  );
}
