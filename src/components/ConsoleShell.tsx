"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppLayout from "@cloudscape-design/components/app-layout";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Flashbar from "@cloudscape-design/components/flashbar";
import SideNavigation from "@cloudscape-design/components/side-navigation";
import TopNavigation from "@cloudscape-design/components/top-navigation";
import { CallLogPanel, CallLogProvider, useCallLog } from "@/components/CallLog";
import { InstanceProvider, useInstance } from "@/components/InstanceProvider";
import { Breadcrumbs, PageChromeProvider, usePageChrome } from "@/components/PageChrome";
import { REGIONS, regionName } from "@/lib/regions";

export const DISCLAIMER =
  "Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.";

const MANAGE_EMULATORS = "/instances";

/** The services menu, grouped the way the console groups them. */
const SERVICE_SECTIONS = [
  { text: "Storage", items: [{ text: "S3", href: "/s3" }] },
  { text: "Compute", items: [{ text: "Lambda", href: "/lambda" }] },
  { text: "Database", items: [{ text: "DynamoDB", href: "/dynamodb" }] },
  { text: "Security, identity and compliance", items: [{ text: "IAM", href: "/iam" }] },
  { text: "Management and governance", items: [{ text: "CloudWatch Logs", href: "/logs" }] },
];

/** The console frame: top navigation, side navigation and the content area. */
export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  return (
    <InstanceProvider>
      <CallLogProvider>
        <PageChromeProvider>
          <Frame>{children}</Frame>
        </PageChromeProvider>
      </CallLogProvider>
    </InstanceProvider>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const [navigationOpen, setNavigationOpen] = useState(true);
  const pathname = usePathname();
  const router = useRouter();
  const { instances, instancesLoading, port, selectPort, region, selectRegion } = useInstance();
  const callLog = useCallLog();
  const { flashes } = usePageChrome();
  const [splitPanelPosition, setSplitPanelPosition] = useState<"bottom" | "side">("bottom");
  const running = instances.filter((i) => i.status === "running");

  // Keep client-side routing for Cloudscape links that point inside the app.
  const follow = (event: CustomEvent<{ href?: string; external?: boolean }>) => {
    if (event.detail.href && !event.detail.external) {
      event.preventDefault();
      router.push(event.detail.href);
    }
  };

  const showNoEmulator = !instancesLoading && port === null && pathname !== MANAGE_EMULATORS;

  return (
    <>
      <div id="top-nav">
        <TopNavigation
          identity={{
            href: "/",
            title: "CloudLab Console",
            onFollow: (event) => {
              event.preventDefault();
              router.push("/");
            },
          }}
          utilities={[
            {
              type: "button",
              iconName: "script",
              text: "API calls",
              title: "Show the API calls this console made, with CLI and SDK code",
              onClick: () => callLog.setOpen(!callLog.open),
            },
            {
              type: "menu-dropdown",
              iconName: "settings",
              text: port ? `Emulator :${port}` : "No emulator",
              description: port ? `https://127.0.0.1:${port}` : "No emulator is running",
              items: [
                ...running.map((i) => ({
                  id: `port:${i.port}`,
                  text: `127.0.0.1:${i.port}`,
                  secondaryText: i.managed ? "Started by this console" : "Started outside",
                  itemType: "checkbox" as const,
                  checked: i.port === port,
                })),
                { id: "manage", text: "Manage emulators", href: MANAGE_EMULATORS },
              ],
              onItemClick: ({ detail }) => {
                if (detail.id.startsWith("port:")) selectPort(Number(detail.id.slice(5)));
              },
              onItemFollow: follow,
            },
            {
              type: "menu-dropdown",
              text: region,
              description: "The emulator accepts every region but keeps one shared set of resources.",
              items: REGIONS.map((r) => ({
                id: r.id,
                text: r.name,
                secondaryText: r.id,
                itemType: "checkbox" as const,
                checked: r.id === region,
              })),
              onItemClick: ({ detail }) => selectRegion(detail.id),
            },
          ]}
        />
      </div>
      <AppLayout
        headerSelector="#top-nav"
        toolsHide
        navigationOpen={navigationOpen}
        onNavigationChange={({ detail }) => setNavigationOpen(detail.open)}
        ariaLabels={{ navigation: "Services", navigationToggle: "Open services menu" }}
        navigation={
          <SideNavigation
            activeHref={pathname}
            header={{ href: "/", text: "Console home" }}
            onFollow={follow}
            items={[
              ...SERVICE_SECTIONS.map((section) => ({
                type: "section" as const,
                text: section.text,
                items: section.items.map((item) => ({ type: "link" as const, ...item })),
              })),
              { type: "divider" },
              { type: "link", text: "Manage emulators", href: MANAGE_EMULATORS },
            ]}
          />
        }
        splitPanel={port ? <CallLogPanel /> : undefined}
        splitPanelOpen={callLog.open}
        onSplitPanelToggle={({ detail }) => callLog.setOpen(detail.open)}
        splitPanelPreferences={{ position: splitPanelPosition }}
        onSplitPanelPreferencesChange={({ detail }) => setSplitPanelPosition(detail.position)}
        breadcrumbs={<Breadcrumbs />}
        notifications={
          <Flashbar
            stackItems={flashes.length > 2}
            items={[
              ...(showNoEmulator
                ? [
                    {
                      id: "no-emulator",
                      type: "warning" as const,
                      header: "No emulator is running",
                      content: "Start AWS Emulator to create and explore resources.",
                      action: <Button onClick={() => router.push(MANAGE_EMULATORS)}>Manage emulators</Button>,
                    },
                  ]
                : []),
              ...flashes,
            ]}
          />
        }
        content={
          <>
            {children}
            <footer className="console-footer">
              <Box variant="small" color="text-body-secondary">
                {DISCLAIMER} Region shown: {regionName(region)}.
              </Box>
            </footer>
          </>
        }
      />
    </>
  );
}
