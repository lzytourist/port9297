"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Cards from "@cloudscape-design/components/cards";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useBreadcrumbs } from "@/components/PageChrome";
import { sfnCrumbs } from "@/components/sfn";
import { TEMPLATES } from "@/lib/sfn";

export default function ChooseTemplatePage() {
  useBreadcrumbs(sfnCrumbs({ text: "Create state machine", href: "/stepfunctions/create" }));
  const router = useRouter();
  const [chosen, setChosen] = useState(TEMPLATES[0]);
  return (
    <ContentLayout header={<Header variant="h1" description="Start from a blank workflow or a template, then edit its definition.">Choose a template</Header>}>
      <SpaceBetween size="l">
        <Cards
          selectionType="single"
          trackBy="id"
          selectedItems={[chosen]}
          onSelectionChange={({ detail }) => setChosen(detail.selectedItems[0])}
          items={TEMPLATES}
          ariaLabels={{ itemSelectionLabel: (_, t) => t.name, selectionGroupLabel: "Templates" }}
          cardDefinition={{ header: (t) => t.name, sections: [{ id: "d", content: (t) => t.description }] }}
          cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 3 }]}
        />
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/stepfunctions/state-machines")}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => router.push(`/stepfunctions/edit?template=${chosen.id}`)}>
            Select
          </Button>
        </SpaceBetween>
      </SpaceBetween>
    </ContentLayout>
  );
}
