"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import { ec2Crumbs, instanceHref, instancePath } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { SSH_USER, type InstanceDetails } from "@/lib/ec2";

export default function ConnectPage() {
  return (
    <Suspense>
      <Connect />
    </Suspense>
  );
}

const NOT_IN_EMULATOR = (what: string) => (
  <Alert type="info" header={`${what} isn't available in the emulator`}>
    The emulator simulates instances: they have states, addresses and boot logs, but no operating system to open a session in. Use the SSH client tab to see the steps you would follow on AWS.
  </Alert>
);

function Connect() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState("ssh");
  const { data: i, error, isLoading } = useApi<InstanceDetails>(id ? instancePath(id) : null);
  useBreadcrumbs(ec2Crumbs("instances", { text: id, href: instanceHref(id) }, { text: "Connect to instance", href: `/ec2/instances/connect?id=${id}` }));
  if (isLoading) return <StatusIndicator type="loading">Loading instance</StatusIndicator>;
  if (error || !i) return <Alert type="error" header="Couldn't load the instance">{error?.message}</Alert>;
  const key = i.keyName ? `${i.keyName}.pem` : "your-key.pem";
  const host = i.publicDns ?? i.publicIp ?? i.privateIp ?? "";
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={`Connect to your instance ${i.id}${i.name ? ` (${i.name})` : ""} using any of these options`}>
        Connect to instance
      </Header>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "instance-connect", label: "EC2 Instance Connect", content: NOT_IN_EMULATOR("EC2 Instance Connect") },
          { id: "session-manager", label: "Session Manager", content: NOT_IN_EMULATOR("Session Manager") },
          {
            id: "ssh",
            label: "SSH client",
            content: (
              <Container>
                <SpaceBetween size="l">
                  <ColumnLayout columns={2} variant="text-grid">
                    <Field label="Instance ID">{i.id}</Field>
                    <Field label="Key pair assigned at launch">{i.keyName ?? "None: this instance was launched without a key pair."}</Field>
                  </ColumnLayout>
                  <ol style={{ margin: 0, paddingLeft: 20 }}>
                    <li>Open an SSH client.</li>
                    <li>
                      Locate your private key file. The key used to launch this instance is <b>{key}</b>.
                    </li>
                    <li>
                      Run this command, if necessary, to ensure your key is not publicly viewable.
                      <CodeBlock label="chmod command" code={`chmod 400 "${key}"`} />
                    </li>
                    <li>
                      Connect to your instance using its {i.publicDns ? "Public DNS" : "IP address"}:
                      <Box variant="code">{host}</Box>
                    </li>
                  </ol>
                  <SpaceBetween size="xs">
                    <Box variant="awsui-key-label">Example:</Box>
                    <CodeBlock label="ssh command" code={`ssh -i "${key}" ${SSH_USER}@${host}`} />
                  </SpaceBetween>
                  <Alert type="info">
                    The emulator doesn&apos;t run an SSH server for its simulated instances, so this command won&apos;t connect here. On AWS, the security group must also allow inbound SSH (port 22) from your IP address.
                  </Alert>
                </SpaceBetween>
              </Container>
            ),
          },
          { id: "serial", label: "EC2 serial console", content: NOT_IN_EMULATOR("EC2 serial console") },
        ]}
      />
      <Box float="right">
        <Button onClick={() => router.push(instanceHref(i.id))}>Cancel</Button>
      </Box>
    </SpaceBetween>
  );
}
