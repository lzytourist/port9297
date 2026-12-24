"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { TableEditPage } from "@/components/dynamodb";
import { S3TagsEditor } from "@/components/s3";
import { tagsError } from "@/lib/dynamodb";

export default function EditTagsPage() {
  return (
    <TableEditPage<{ key: string; value: string }[]>
      title="Manage tags"
      setting="tags"
      tab="settings"
      initial={({ settings }) => settings.tags}
      render={(tags, set) => (
        <Container header={<Header variant="h2" description="Tags are pairs of keys and optional values that you can assign to AWS resources.">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={set} max={50} />
        </Container>
      )}
      error={tagsError}
      success="The tags were saved."
    />
  );
}
