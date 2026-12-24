"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppLayout from "@cloudscape-design/components/app-layout";
import SideNavigation from "@cloudscape-design/components/side-navigation";
import TopNavigation from "@cloudscape-design/components/top-navigation";

export const DISCLAIMER =
  "Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.";

/**
 * The console frame: top navigation, side navigation and the content area.
 * Pages render inside it. Service links are added in phase 1.
 */
export default function ConsoleShell({ children }: { children: React.ReactNode }) {
  const [navigationOpen, setNavigationOpen] = useState(true);
  const pathname = usePathname();
  const router = useRouter();

  // Keep client-side routing for Cloudscape links that point inside the app.
  const follow = (event: CustomEvent<{ href: string; external?: boolean }>) => {
    if (!event.detail.external) {
      event.preventDefault();
      router.push(event.detail.href);
    }
  };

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
          utilities={[]}
        />
      </div>
      <AppLayout
        headerSelector="#top-nav"
        toolsHide
        navigationOpen={navigationOpen}
        onNavigationChange={({ detail }) => setNavigationOpen(detail.open)}
        navigation={
          <SideNavigation
            activeHref={pathname}
            header={{ href: "/", text: "Console home" }}
            onFollow={follow}
            items={[]}
          />
        }
        content={
          <>
            {children}
            <footer className="console-footer">{DISCLAIMER}</footer>
          </>
        }
      />
    </>
  );
}
