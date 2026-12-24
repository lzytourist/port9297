"use client";

import Box from "@cloudscape-design/components/box";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";

export default function ConsoleHome() {
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Practice cloud services locally against AWS Emulator, with no account and no bill."
        >
          Console home
        </Header>
      }
    >
      <Container header={<Header variant="h2">Getting started</Header>}>
        <Box variant="p">
          Emulator instances and service pages arrive in phase 1. See docs/PLAN.md.
        </Box>
      </Container>
    </ContentLayout>
  );
}
