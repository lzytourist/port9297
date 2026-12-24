"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { api } from "@/lib/api";
import { statementIdError } from "@/lib/lambda";

type Kind = "service" | "account" | "url";

interface PermissionForm {
  kind: Kind;
  service: string;
  sid: string;
  principal: string;
  sourceArn: string;
  action: string;
  authType: "AWS_IAM" | "NONE";
}

const SERVICES = [
  { value: "s3.amazonaws.com", label: "S3" },
  { value: "sns.amazonaws.com", label: "SNS" },
  { value: "events.amazonaws.com", label: "EventBridge (CloudWatch Events)" },
  { value: "apigateway.amazonaws.com", label: "API Gateway" },
  { value: "logs.amazonaws.com", label: "CloudWatch Logs" },
  { value: "other", label: "Other" },
];

const ACTIONS = ["lambda:InvokeFunction", "lambda:GetFunction", "lambda:InvokeFunctionUrl"].map((a) => ({ value: a, label: a }));

function principalOf(f: PermissionForm) {
  if (f.kind === "service") return f.service === "other" ? f.principal : f.service;
  return f.principal;
}

export default function AddPermissionPage() {
  return (
    <FunctionEditPage<PermissionForm>
      title="Add permissions"
      back={(n) => configHref(n, "permissions")}
      initial={() => ({ kind: "service", service: "s3.amazonaws.com", sid: "", principal: "", sourceArn: "", action: "lambda:InvokeFunction", authType: "AWS_IAM" })}
      render={(f, set) => (
        <Container header={<Header variant="h2" description="Grant another AWS service or account permission to use the function.">Edit policy statement</Header>}>
          <SpaceBetween size="l">
            <Tiles
              value={f.kind}
              onChange={({ detail }) => set({ ...f, kind: detail.value as Kind, action: detail.value === "url" ? "lambda:InvokeFunctionUrl" : "lambda:InvokeFunction", principal: "" })}
              items={[
                { value: "service", label: "AWS service" },
                { value: "account", label: "AWS account" },
                { value: "url", label: "Function URL" },
              ]}
            />
            {f.kind === "service" && (
              <FormField label="Service">
                <Select selectedOption={SERVICES.find((s) => s.value === f.service)!} options={SERVICES} onChange={({ detail }) => set({ ...f, service: detail.selectedOption.value! })} />
              </FormField>
            )}
            <FormField label="Statement ID" description="Enter a unique statement ID to differentiate this statement within the policy.">
              <Input value={f.sid} onChange={({ detail }) => set({ ...f, sid: detail.value })} />
            </FormField>
            {(f.kind !== "service" || f.service === "other") && (
              <FormField
                label="Principal"
                description={f.kind === "service" ? "The service principal, such as sqs.amazonaws.com." : "An account ID, account ARN, IAM user or role ARN, or * for anyone."}
              >
                <Input value={f.principal} placeholder={f.kind === "service" ? "service.amazonaws.com" : "123456789012"} onChange={({ detail }) => set({ ...f, principal: detail.value })} />
              </FormField>
            )}
            {f.kind === "service" && (
              <FormField label={<>Source ARN - <i>optional</i></>} description="The ARN of the resource that invokes the function, such as a bucket or topic. Recommended, so only that resource can invoke it.">
                <Input value={f.sourceArn} placeholder="arn:aws:s3:::my-bucket" onChange={({ detail }) => set({ ...f, sourceArn: detail.value })} />
              </FormField>
            )}
            {f.kind === "url" && (
              <FormField label="Auth type">
                <RadioGroup
                  value={f.authType}
                  onChange={({ detail }) => set({ ...f, authType: detail.value as PermissionForm["authType"] })}
                  items={[
                    { value: "AWS_IAM", label: "AWS_IAM" },
                    { value: "NONE", label: "NONE" },
                  ]}
                />
              </FormField>
            )}
            <FormField label="Action">
              {f.kind === "url" ? (
                <Input value="lambda:InvokeFunctionUrl" readOnly />
              ) : (
                <Select selectedOption={{ value: f.action, label: f.action }} options={ACTIONS} onChange={({ detail }) => set({ ...f, action: detail.selectedOption.value! })} />
              )}
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(f) => statementIdError(f.sid) ?? (!principalOf(f) ? "Enter a principal." : null)}
      submit={(name, f) =>
        api(`/api/lambda/functions/${name}/permissions`, {
          method: "POST",
          body: JSON.stringify({
            sid: f.sid,
            principal: principalOf(f),
            action: f.action,
            sourceArn: f.kind === "service" ? f.sourceArn : undefined,
            functionUrlAuthType: f.kind === "url" ? f.authType : undefined,
          }),
        })
      }
      success="The permission was successfully added."
    />
  );
}
