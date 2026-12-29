"use client";

import { useRouter } from "next/navigation";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Cards from "@cloudscape-design/components/cards";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useBreadcrumbs } from "@/components/PageChrome";
import { GUIDED_LABS } from "@/lib/platform";

export default function GuidedLabsPage() {
  useBreadcrumbs([{ text: "Guided labs", href: "/labs" }]);
  const router = useRouter();

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Step-by-step hands-on AWS architectures with inline concept notes and live automatic verification against your local emulator."
        >
          Guided labs
        </Header>
      }
    >
      <Cards
        items={GUIDED_LABS}
        cardsPerRow={[{ cards: 1 }, { minWidth: 650, cards: 2 }]}
        cardDefinition={{
          header: (lab) => (
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              <span>{lab.title}</span>
              <Badge color={lab.difficulty === "Beginner" ? "green" : "blue"}>{lab.difficulty}</Badge>
            </SpaceBetween>
          ),
          sections: [
            {
              id: "summary",
              content: (lab) => <Box color="text-body-secondary">{lab.summary}</Box>,
            },
            {
              id: "meta",
              content: (lab) => (
                <SpaceBetween direction="horizontal" size="xs">
                  {lab.services.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                  <Box variant="small" color="text-body-secondary">
                    · {lab.steps.length} steps · ~{lab.estimatedMinutes} min
                  </Box>
                </SpaceBetween>
              ),
            },
            {
              id: "action",
              content: (lab) => (
                <Button variant="primary" onClick={() => router.push(`/labs/lab?id=${encodeURIComponent(lab.id)}`)}>
                  Start lab
                </Button>
              ),
            },
          ],
        }}
      />
    </ContentLayout>
  );
}
