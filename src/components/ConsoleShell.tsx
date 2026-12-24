"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppLayout from "@cloudscape-design/components/app-layout";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Flashbar from "@cloudscape-design/components/flashbar";
import SideNavigation from "@cloudscape-design/components/side-navigation";
import TopNavigation from "@cloudscape-design/components/top-navigation";
import { InstanceProvider, useInstance } from "@/components/InstanceProvider";
import { REGIONS, regionName } from "@/lib/regions";

export const DISCLAIMER =
  "Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.";

const MANAGE_EMULATORS = "/instances";

/** The console frame: top navigation, side navigation and the content area. */
export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  return (
    <InstanceProvider>
      <Frame>{children}</Frame>
    </InstanceProvider>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const [navigationOpen, setNavigationOpen] = useState(true);
  const pathname = usePathname();
  const router = useRouter();
  const { instances, instancesLoading, port, selectPort, region, selectRegion } = useInstance();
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
              { type: "divider" },
              { type: "link", text: "Manage emulators", href: MANAGE_EMULATORS },
            ]}
          />
        }
        notifications={
          showNoEmulator ? (
            <Flashbar
              items={[
                {
                  type: "warning",
                  header: "No emulator is running",
                  content: "Start AWS Emulator to create and explore resources.",
                  action: <Button onClick={() => router.push(MANAGE_EMULATORS)}>Manage emulators</Button>,
                },
              ]}
            />
          ) : undefined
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
