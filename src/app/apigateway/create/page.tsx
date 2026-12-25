"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Cards from "@cloudscape-design/components/cards";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { apigwCrumbs } from "@/components/apigw";
import { useBreadcrumbs } from "@/components/PageChrome";

const TYPES = [
  {
    id: "http",
    name: "HTTP API",
    description: "Build low-latency APIs that send requests to Lambda functions or HTTP backends. Supports JWT and Lambda authorizers, CORS and automatic deployments.",
    works: "Works with: Lambda, HTTP backends",
    available: true,
  },
  {
    id: "websocket",
    name: "WebSocket API",
    description: "Two-way connections for chat apps and dashboards.",
    works: "Not covered by this console yet.",
    available: false,
  },
  {
    id: "rest",
    name: "REST API",
    description: "APIs with request validation, API keys and usage plans.",
    works: "Not covered by this console yet.",
    available: false,
  },
];

export default function CreateApiPage() {
  useBreadcrumbs(apigwCrumbs({ text: "Create API", href: "/apigateway/create" }));
  const router = useRouter();
  return (
    <ContentLayout header={<Header variant="h1" description="Choose an API type.">Create API</Header>}>
      <Cards
        items={TYPES}
        cardDefinition={{
          header: (t) => t.name,
          sections: [
            { id: "description", content: (t) => t.description },
            { id: "works", content: (t) => <Box color="text-body-secondary">{t.works}</Box> },
            {
              id: "actions",
              content: (t) =>
                t.available ? (
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button onClick={() => router.push("/apigateway/import")}>Import</Button>
                    <Button variant="primary" onClick={() => router.push("/apigateway/create/http")}>
                      Build
                    </Button>
                  </SpaceBetween>
                ) : (
                  <Button disabled>Build</Button>
                ),
            },
          ],
        }}
        cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 3 }]}
      />
    </ContentLayout>
  );
}
