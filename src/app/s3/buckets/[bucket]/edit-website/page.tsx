"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeEditor from "@/components/CodeEditor";
import { BucketEditPage, type BucketProperties } from "@/components/s3-bucket";
import { jsonError } from "@/lib/s3";

interface Website {
  enabled: boolean;
  type: "host" | "redirect";
  index: string;
  error: string;
  rules: string;
  host: string;
  protocol: "" | "http" | "https";
}

export default function EditWebsitePage() {
  return (
    <BucketEditPage<BucketProperties, Website>
      tab="properties"
      title="Edit static website hosting"
      setting="website"
      initial={(s) => ({
        enabled: Boolean(s.website),
        type: s.website?.redirectAll ? "redirect" : "host",
        index: s.website?.index ?? "",
        error: s.website?.error ?? "",
        rules: s.website?.routingRules ? JSON.stringify(s.website.routingRules, null, 2) : "",
        host: s.website?.redirectAll?.host ?? "",
        protocol: (s.website?.redirectAll?.protocol as Website["protocol"]) ?? "",
      })}
      render={(v, set) => (
        <Container header={<Header variant="h2">Static website hosting</Header>}>
          <SpaceBetween size="l">
            <Alert type="info">
              AWS Emulator stores these settings, but it doesn&apos;t serve a website endpoint, so you can&apos;t browse the site.
            </Alert>
            <FormField label="Static website hosting" description="Use this bucket to host a website or redirect requests.">
              <RadioGroup
                value={v.enabled ? "enable" : "disable"}
                onChange={({ detail }) => set({ ...v, enabled: detail.value === "enable" })}
                items={[
                  { value: "disable", label: "Disable" },
                  { value: "enable", label: "Enable" },
                ]}
              />
            </FormField>
            {v.enabled && (
              <>
                <FormField label="Hosting type">
                  <RadioGroup
                    value={v.type}
                    onChange={({ detail }) => set({ ...v, type: detail.value as Website["type"] })}
                    items={[
                      { value: "host", label: "Host a static website", description: "Use the bucket endpoint as the web address." },
                      { value: "redirect", label: "Redirect requests for an object", description: "Redirect requests to another bucket or domain." },
                    ]}
                  />
                </FormField>
                {v.type === "host" ? (
                  <>
                    <Alert type="info">
                      For your customers to access content at the website endpoint, you must make all your content publicly
                      readable. To do so, you can edit the S3 Block Public Access settings for the bucket and add a bucket
                      policy that grants public read access.
                    </Alert>
                    <FormField label="Index document" description="Specify the home or default page of the website." constraintText="Index document names are case-sensitive.">
                      <Input value={v.index} placeholder="index.html" onChange={({ detail }) => set({ ...v, index: detail.value })} />
                    </FormField>
                    <FormField label={<>Error document - <i>optional</i></>} description="This is returned when an error occurs.">
                      <Input value={v.error} placeholder="error.html" onChange={({ detail }) => set({ ...v, error: detail.value })} />
                    </FormField>
                    <FormField label={<>Redirection rules - <i>optional</i></>} description="Redirection rules, written in JSON, automatically redirect webpage requests for specific content.">
                      <CodeEditor ariaLabel="Redirection rules" value={v.rules} onChange={(rules) => set({ ...v, rules })} rows={8} />
                    </FormField>
                  </>
                ) : (
                  <>
                    <FormField label="Host name" description="Bucket or domain to redirect requests to.">
                      <Input value={v.host} placeholder="example.com" onChange={({ detail }) => set({ ...v, host: detail.value })} />
                    </FormField>
                    <FormField label="Protocol - optional">
                      <RadioGroup
                        value={v.protocol}
                        onChange={({ detail }) => set({ ...v, protocol: detail.value as Website["protocol"] })}
                        items={[
                          { value: "", label: "none" },
                          { value: "http", label: "http" },
                          { value: "https", label: "https" },
                        ]}
                      />
                    </FormField>
                  </>
                )}
              </>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={(v) =>
        !v.enabled
          ? null
          : v.type === "host"
            ? !v.index
              ? "Enter an index document."
              : v.rules.trim()
                ? jsonError(v.rules)
                : null
            : !v.host
              ? "Enter a host name."
              : null
      }
      value={(v) =>
        !v.enabled
          ? null
          : v.type === "host"
            ? { index: v.index, error: v.error, routingRules: v.rules }
            : { redirectHost: v.host, protocol: v.protocol || undefined }
      }
      success="Successfully edited static website hosting."
    />
  );
}
