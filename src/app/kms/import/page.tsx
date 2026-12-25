"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { strToU8, zipSync } from "fflate";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import DatePicker from "@cloudscape-design/components/date-picker";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FileUpload from "@cloudscape-design/components/file-upload";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import { WIZARD_STRINGS } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { download, keyPath, kmsCrumbs, refreshKeys } from "@/components/kms";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { importError, keyHref, keyName, WRAPPING_ALGORITHMS, WRAPPING_SPECS, type ImportForm, type KeyDetails } from "@/lib/kms";

export default function ImportPage() {
  return (
    <Suspense>
      <Import />
    </Suspense>
  );
}

const FILE_STRINGS = { uploadButtonText: () => "Choose file", dropzoneText: () => "Drop a file", removeFileAriaLabel: () => "Remove file", errorIconAriaLabel: "Error" };

async function base64Of(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** What the key material must be, by key spec. */
function materialHint(spec: string) {
  if (spec === "SYMMETRIC_DEFAULT") return "32 random bytes (a 256-bit key).";
  if (spec.startsWith("HMAC_")) return `Random bytes, as long as the HMAC key spec (for ${spec}, at least ${Number(spec.slice(5)) / 8} bytes).`;
  return "The private key, in PKCS #8 DER format.";
}

/** Shell commands that wrap key material for the chosen algorithm, as the downloaded README explains. */
function wrapCommands(algorithm: string, spec: string) {
  const make = spec === "SYMMETRIC_DEFAULT" ? "openssl rand -out PlaintextKeyMaterial.bin 32\n" : spec.startsWith("HMAC_") ? `openssl rand -out PlaintextKeyMaterial.bin ${Number(spec.slice(5)) / 8}\n` : "# PlaintextKeyMaterial.bin: your private key in PKCS #8 DER format\n";
  const md = algorithm.endsWith("SHA_1") ? "sha1" : "sha256";
  if (algorithm.startsWith("RSAES_OAEP"))
    return `${make}openssl pkeyutl -encrypt -in PlaintextKeyMaterial.bin -out EncryptedKeyMaterial.bin \\\n  -inkey WrappingPublicKey.bin -keyform DER -pubin \\\n  -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:${md} -pkeyopt rsa_mgf1_md:${md}`;
  return `${make}openssl rand -out aes-key.bin 32
openssl enc -id-aes256-wrap-pad -K "$(xxd -p < aes-key.bin | tr -d '\\n')" -iv A65959A6 \\
  -in PlaintextKeyMaterial.bin -out key-material-wrapped.bin
openssl pkeyutl -encrypt -in aes-key.bin -out aes-key-wrapped.bin \\
  -inkey WrappingPublicKey.bin -keyform DER -pubin \\
  -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:${md} -pkeyopt rsa_mgf1_md:${md}
cat aes-key-wrapped.bin key-material-wrapped.bin > EncryptedKeyMaterial.bin`;
}

function Import() {
  const params = useSearchParams();
  const router = useRouter();
  const run = useAction();
  const id = params.get("id") ?? "";
  const { data: k } = useApi<KeyDetails>(id ? keyPath(id) : null);
  useBreadcrumbs(kmsCrumbs(k ? { text: keyName(k), href: keyHref(id) } : undefined).concat({ text: "Import key material", href: `/kms/import?id=${id}` }));
  const [step, setStep] = useState(0);
  const [spec, setSpec] = useState<string>("RSA_4096");
  const [algorithm, setAlgorithm] = useState<string>("RSAES_OAEP_SHA_256");
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [files, setFiles] = useState<{ material: File[]; token: File[] }>({ material: [], token: [] });
  const [f, setF] = useState<ImportForm>({ material: "", token: "", expires: false, validTo: "" });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [now] = useState(() => new Date());
  const problem = importError(f, now);
  const getParameters = async () => {
    setError(null);
    const r = await run(() => api<{ publicKey: string; importToken: string; validTo: string }>(keyPath(id, "import", `&spec=${spec}&algorithm=${algorithm}`)), undefined, { inlineError: true });
    if (!r.ok) return setError(r.error);
    const bin = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const readme = `Import key material into ${k?.arn ?? id}

Wrapping key spec: ${spec}
Wrapping algorithm: ${algorithm}
The wrapping public key and import token expire on ${r.value.validTo} (24 hours).

Key material: ${materialHint(k?.keySpec ?? "SYMMETRIC_DEFAULT")}

Wrap it with OpenSSL, then upload EncryptedKeyMaterial.bin and ImportToken.bin:

${wrapCommands(algorithm, k?.keySpec ?? "SYMMETRIC_DEFAULT")}

Keep a copy of the key material: KMS can't make it again.
`;
    const zip = zipSync({ "WrappingPublicKey.bin": bin(r.value.publicKey), "ImportToken.bin": bin(r.value.importToken), "README.txt": strToU8(readme) });
    download(`ImportParameters-${id}.zip`, zip as BlobPart, "application/zip");
    setDownloaded(r.value.validTo);
  };
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(() => api(keyPath(id, "import"), { method: "POST", body: JSON.stringify({ form: f }) }), "Imported the key material. The key is enabled.", { successPath: keyHref(id), inlineError: true });
    setBusy(false);
    if (r.ok) {
      await refreshKeys();
      router.push(keyHref(id));
    } else setError(r.error);
  };
  const choose = (which: "material" | "token") => async (list: File[]) => {
    setFiles({ ...files, [which]: list });
    setF({ ...f, [which]: list[0] ? await base64Of(list[0]) : "" });
  };
  const option = (v: string) => ({ value: v, label: v });
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Import key material" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(keyHref(id))}
      onNavigate={({ detail }) => setStep(detail.requestedStepIndex)}
      onSubmit={submit}
      steps={[
        {
          title: "Download wrapping public key and import token",
          description: "Wrap your key material with the public key, then upload it with the token.",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Wrapping public key and import token</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Select wrapping key spec">
                    <Select selectedOption={option(spec)} options={WRAPPING_SPECS.map((s) => ({ value: s, label: s, description: s === "RSA_4096" ? "Recommended" : undefined }))} onChange={({ detail }) => setSpec(detail.selectedOption.value!)} />
                  </FormField>
                  <FormField label="Select wrapping algorithm" description="RSAES_OAEP algorithms wrap the key material directly. RSA_AES_KEY_WRAP algorithms first wrap it with an AES key, for key material too large for RSA, such as private keys.">
                    <Select selectedOption={option(algorithm)} options={WRAPPING_ALGORITHMS.map(option)} onChange={({ detail }) => setAlgorithm(detail.selectedOption.value!)} />
                  </FormField>
                  <Box>
                    <Button iconName="download" onClick={getParameters}>
                      Download wrapping public key and import token
                    </Button>
                  </Box>
                  {downloaded && <StatusIndicator type="success">Downloaded. Valid until {formatDate(downloaded)}.</StatusIndicator>}
                  <ActionErrorAlert error={error} />
                </SpaceBetween>
              </Container>
              <ExpandableSection variant="container" headerText="Wrap your key material" headerDescription="Commands for OpenSSL 3; the downloaded README.txt has them too." defaultExpanded>
                <SpaceBetween size="s">
                  <Box>Key material: {materialHint(k?.keySpec ?? "SYMMETRIC_DEFAULT")}</Box>
                  <CodeBlock label="Shell" code={wrapCommands(algorithm, k?.keySpec ?? "SYMMETRIC_DEFAULT")} />
                </SpaceBetween>
              </ExpandableSection>
            </SpaceBetween>
          ),
        },
        {
          title: "Upload your wrapped key material",
          errorText: touched && problem ? problem : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Encrypted key material and import token</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Wrapped key material">
                    <FileUpload value={files.material} i18nStrings={FILE_STRINGS} onChange={({ detail }) => choose("material")(detail.value)} />
                  </FormField>
                  <FormField label="Import token">
                    <FileUpload value={files.token} i18nStrings={FILE_STRINGS} onChange={({ detail }) => choose("token")(detail.value)} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Expiration option</Header>}>
                <SpaceBetween size="l">
                  <RadioGroup
                    value={f.expires ? "expires" : "never"}
                    onChange={({ detail }) => setF({ ...f, expires: detail.value === "expires" })}
                    items={[
                      { value: "never", label: "Key material doesn't expire" },
                      { value: "expires", label: "Key material expires", description: "KMS deletes the key material on this date; the key becomes Pending import." },
                    ]}
                  />
                  {f.expires && (
                    <FormField label="Expiration date (UTC)" constraintText="Up to 365 days from now.">
                      <DatePicker value={f.validTo} placeholder="YYYY/MM/DD" onChange={({ detail }) => setF({ ...f, validTo: detail.value })} />
                    </FormField>
                  )}
                </SpaceBetween>
              </Container>
              {k && k.state !== "PendingImport" && <Alert type="info">This key already has key material. You can only reimport the same key material, for example to change its expiration.</Alert>}
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
