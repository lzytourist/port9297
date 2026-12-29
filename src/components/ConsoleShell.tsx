"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AppLayout from "@cloudscape-design/components/app-layout";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Flashbar from "@cloudscape-design/components/flashbar";
import SideNavigation from "@cloudscape-design/components/side-navigation";
import TopNavigation from "@cloudscape-design/components/top-navigation";
import { applyMode, Mode } from "@cloudscape-design/global-styles";
import { THEME_KEY } from "@/lib/theme";
import { CallLogPanel, CallLogProvider, useCallLog } from "@/components/CallLog";
import { InstanceProvider, storeValue, useInstance, useStoredValue } from "@/components/InstanceProvider";
import { Breadcrumbs, PageChromeProvider, usePageChrome } from "@/components/PageChrome";
import { REGIONS, regionName } from "@/lib/regions";

export const DISCLAIMER =
  "Not affiliated with or endorsed by Amazon Web Services. AWS and related marks are trademarks of Amazon.com, Inc. or its affiliates.";

const MANAGE_EMULATORS = "/instances";

interface NavItem {
  text: string;
  href: string;
  /** Pages of the service, shown under it. */
  pages?: { text: string; href: string }[];
}

/** The services menu, grouped the way the console groups them. */
const SERVICE_SECTIONS: { text: string; items: NavItem[] }[] = [
  { text: "Storage", items: [{ text: "S3 general purpose buckets", href: "/s3" }] },
  {
    text: "Compute",
    items: [
      {
        text: "EC2",
        href: "/ec2",
        pages: [
          { text: "Dashboard", href: "/ec2" },
          { text: "Instances", href: "/ec2/instances" },
          { text: "Launch Templates", href: "/ec2/launch-templates" },
          { text: "AMIs", href: "/ec2/images" },
          { text: "Security Groups", href: "/ec2/security-groups" },
          { text: "Key Pairs", href: "/ec2/key-pairs" },
          { text: "Load Balancers", href: "/ec2/load-balancers" },
          { text: "Target Groups", href: "/ec2/target-groups" },
          { text: "Auto Scaling Groups", href: "/ec2/auto-scaling" },
        ],
      },
      {
        text: "Lambda",
        href: "/lambda",
        pages: [
          { text: "Functions", href: "/lambda" },
          { text: "Layers", href: "/lambda/layers" },
        ],
      },
    ],
  },
  {
    text: "Containers",
    items: [
      { text: "Elastic Container Registry", href: "/ecr" },
      {
        text: "Elastic Container Service",
        href: "/ecs",
        pages: [
          { text: "Clusters", href: "/ecs" },
          { text: "Task definitions", href: "/ecs/task-definitions" },
        ],
      },
    ],
  },
  {
    text: "Networking & Content Delivery",
    items: [
      {
        text: "VPC",
        href: "/vpc",
        pages: [
          { text: "VPC dashboard", href: "/vpc" },
          { text: "Your VPCs", href: "/vpc/vpcs" },
          { text: "Subnets", href: "/vpc/subnets" },
          { text: "Route tables", href: "/vpc/route-tables" },
          { text: "Internet gateways", href: "/vpc/internet-gateways" },
          { text: "Elastic IPs", href: "/vpc/elastic-ips" },
          { text: "NAT gateways", href: "/vpc/nat-gateways" },
        ],
      },
      {
        text: "Route 53",
        href: "/route53",
        pages: [
          { text: "Dashboard", href: "/route53" },
          { text: "Hosted zones", href: "/route53/hosted-zones" },
          { text: "Health checks", href: "/route53/health-checks" },
        ],
      },
      {
        text: "CloudFront",
        href: "/cloudfront",
        pages: [
          { text: "Dashboard", href: "/cloudfront" },
          { text: "Distributions", href: "/cloudfront/distributions" },
          { text: "Functions", href: "/cloudfront/functions" },
          { text: "Origin access", href: "/cloudfront/origin-access-controls" },
        ],
      },
    ],
  },
  {
    text: "Database",
    items: [
      {
        text: "Aurora and RDS",
        href: "/rds",
        pages: [
          { text: "Dashboard", href: "/rds" },
          { text: "Databases", href: "/rds/databases" },
          { text: "Query Editor", href: "/rds/query-editor" },
          { text: "Snapshots", href: "/rds/snapshots" },
          { text: "Subnet groups", href: "/rds/subnet-groups" },
          { text: "Parameter groups", href: "/rds/parameter-groups" },
          { text: "Events", href: "/rds/events" },
        ],
      },
      {
        text: "DynamoDB",
        href: "/dynamodb",
        pages: [
          { text: "Tables", href: "/dynamodb" },
          { text: "Explore items", href: "/dynamodb/explore" },
          { text: "PartiQL editor", href: "/dynamodb/partiql" },
          { text: "Backups", href: "/dynamodb/backups" },
          { text: "Exports to S3", href: "/dynamodb/exports" },
          { text: "Imports from S3", href: "/dynamodb/imports" },
        ],
      },
      {
        text: "ElastiCache",
        href: "/elasticache",
        pages: [
          { text: "Dashboard", href: "/elasticache" },
          { text: "Caches", href: "/elasticache/caches" },
          { text: "Command Runner", href: "/elasticache/command-runner" },
          { text: "Snapshots", href: "/elasticache/snapshots" },
          { text: "Subnet groups", href: "/elasticache/subnet-groups" },
          { text: "Parameter groups", href: "/elasticache/parameter-groups" },
        ],
      },
    ],
  },
  {
    text: "Analytics",
    items: [
      {
        text: "Athena",
        href: "/athena",
        pages: [
          { text: "Query editor", href: "/athena" },
          { text: "Recent queries", href: "/athena/queries" },
          { text: "Saved queries", href: "/athena/saved-queries" },
          { text: "Workgroups", href: "/athena/workgroups" },
        ],
      },
      {
        text: "AWS Glue",
        href: "/glue",
        pages: [
          { text: "Dashboard", href: "/glue" },
          { text: "Databases", href: "/glue/databases" },
          { text: "Tables", href: "/glue/tables" },
          { text: "Crawlers", href: "/glue/crawlers" },
          { text: "ETL jobs", href: "/glue/jobs" },
        ],
      },
      {
        text: "Kinesis",
        href: "/kinesis",
        pages: [
          { text: "Dashboard", href: "/kinesis" },
          { text: "Data streams", href: "/kinesis/streams" },
          { text: "Data Firehose", href: "/firehose" },
        ],
      },
    ],
  },
  {
    text: "Security, identity and compliance",
    items: [
      {
        text: "IAM",
        href: "/iam",
        pages: [
          { text: "User groups", href: "/iam/groups" },
          { text: "Users", href: "/iam/users" },
          { text: "Roles", href: "/iam/roles" },
          { text: "Policies", href: "/iam/policies" },
        ],
      },
      {
        text: "Key Management Service",
        href: "/kms",
        pages: [
          { text: "AWS managed keys", href: "/kms/aws-keys" },
          { text: "Customer managed keys", href: "/kms/keys" },
        ],
      },
      { text: "Secrets Manager", href: "/secretsmanager" },
      { text: "Certificate Manager", href: "/acm" },
      {
        text: "Cognito",
        href: "/cognito",
        pages: [
          { text: "Dashboard", href: "/cognito" },
          { text: "User pools", href: "/cognito/user-pools" },
          { text: "Identity pools", href: "/cognito/identity-pools" },
        ],
      },
    ],
  },
  {
    text: "Application integration",
    items: [
      { text: "API Gateway", href: "/apigateway" },
      { text: "Step Functions", href: "/stepfunctions/state-machines" },
      {
        text: "Simple Notification Service",
        href: "/sns",
        pages: [
          { text: "Topics", href: "/sns" },
          { text: "Subscriptions", href: "/sns/subscriptions" },
        ],
      },
      { text: "Simple Queue Service", href: "/sqs" },
      {
        text: "EventBridge",
        href: "/events",
        pages: [
          { text: "Event buses", href: "/events/buses" },
          { text: "Rules", href: "/events/rules" },
          { text: "Schedules", href: "/events/schedules" },
          { text: "Schedule groups", href: "/events/schedule-groups" },
          { text: "Pipes", href: "/events/pipes" },
          { text: "Archives", href: "/events/archives" },
          { text: "Replays", href: "/events/replays" },
        ],
      },
    ],
  },
  {
    text: "Customer engagement",
    items: [
      {
        text: "Simple Email Service",
        href: "/ses",
        pages: [
          { text: "Account dashboard", href: "/ses" },
          { text: "Identities", href: "/ses/identities" },
          { text: "Email templates", href: "/ses/templates" },
          { text: "Configuration sets", href: "/ses/configuration-sets" },
          { text: "Suppression list", href: "/ses/suppression-list" },
          { text: "Contact lists", href: "/ses/contact-lists" },
        ],
      },
    ],
  },
  {
    text: "Management and governance",
    items: [
      {
        text: "CloudFormation",
        href: "/cloudformation",
        pages: [
          { text: "Stacks", href: "/cloudformation" },
          { text: "Exports", href: "/cloudformation/exports" },
        ],
      },
      {
        text: "CloudWatch",
        href: "/cloudwatch",
        pages: [
          { text: "Dashboards", href: "/cloudwatch/dashboards" },
          { text: "All alarms", href: "/cloudwatch/alarms" },
          { text: "Mute rules", href: "/cloudwatch/alarms/mute-rules" },
          { text: "Log groups", href: "/logs/groups" },
          { text: "Logs Insights", href: "/logs/insights" },
          { text: "Live Tail", href: "/logs/live-tail" },
          { text: "Contributor Insights", href: "/logs/contributor-insights" },
          { text: "All metrics", href: "/cloudwatch/metrics" },
          { text: "Metric streams", href: "/cloudwatch/metrics/streams" },
        ],
      },
      { text: "Systems Manager Parameter Store", href: "/ssm" },
      {
        text: "CloudTrail",
        href: "/cloudtrail",
        pages: [
          { text: "Dashboard", href: "/cloudtrail" },
          { text: "Event history", href: "/cloudtrail/event-history" },
          { text: "Trails", href: "/cloudtrail/trails" },
          { text: "Event data stores", href: "/cloudtrail/event-data-stores" },
        ],
      },
      {
        text: "Config",
        href: "/config",
        pages: [
          { text: "Dashboard", href: "/config" },
          { text: "Resources", href: "/config/resources" },
          { text: "Rules", href: "/config/rules" },
          { text: "Advanced queries", href: "/config/advanced-queries" },
        ],
      },
    ],
  },
  {
    text: "Learning & developer tools",
    items: [
      { text: "Guided labs", href: "/labs" },
      { text: "Generic API console", href: "/api-console" },
      { text: "State snapshots", href: "/snapshots" },
    ],
  },
];

const NAV_HREFS = [
  ...SERVICE_SECTIONS.flatMap((s) => s.items.flatMap((i) => [i.href, ...(i.pages ?? []).map((p) => p.href)])),
  MANAGE_EMULATORS,
];

/** The nav link to highlight: the longest one that the current path starts with. */
function activeNavHref(pathname: string): string {
  return (
    NAV_HREFS.filter((href) => pathname === href || pathname.startsWith(`${href}/`)).sort((a, b) => b.length - a.length)[0] ??
    pathname
  );
}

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
  const theme = useStoredValue(THEME_KEY) === "dark" ? "dark" : "light";
  useEffect(() => {
    // Read the saved choice itself: while hydrating, `theme` is still the server's "light",
    // and applying that would undo the dark mode the layout's script already turned on.
    const dark = localStorage.getItem(THEME_KEY) === "dark";
    applyMode(dark ? Mode.Dark : Mode.Light);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }, [theme]);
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
            title: "Port9297",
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
              text: theme === "dark" ? "Dark" : "Light",
              title: "Theme",
              description: "Theme",
              items: [
                { id: "light", text: "Light", itemType: "checkbox" as const, checked: theme === "light" },
                { id: "dark", text: "Dark", itemType: "checkbox" as const, checked: theme === "dark" },
              ],
              onItemClick: ({ detail }) => storeValue(THEME_KEY, detail.id),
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
            activeHref={activeNavHref(pathname)}
            header={{ href: "/", text: "Console home" }}
            onFollow={follow}
            items={[
              ...SERVICE_SECTIONS.map((section) => ({
                type: "section" as const,
                text: section.text,
                items: section.items.map((item) =>
                  item.pages
                    ? {
                        type: "expandable-link-group" as const,
                        text: item.text,
                        href: item.href,
                        items: item.pages.map((page) => ({ type: "link" as const, ...page })),
                      }
                    : { type: "link" as const, text: item.text, href: item.href },
                ),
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
