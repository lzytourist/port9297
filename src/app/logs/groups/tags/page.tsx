"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { GroupEditPage, putSetting } from "@/components/logs";
import { S3TagsEditor } from "@/components/s3";
import { tagsError } from "@/lib/logs";

export default function TagsPage() {
  return (
    <GroupEditPage<{ key: string; value: string }[]>
      title="Manage tags"
      tab="tags"
      load="tags"
      initial={(_, loaded) => (loaded as { tags: { key: string; value: string }[] }).tags}
      render={(tags, set) => (
        <Container header={<Header variant="h2" description="Tags are labels you assign to AWS resources. Each tag is a key and an optional value.">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={set} max={50} />
        </Container>
      )}
      error={tagsError}
      submit={(name, tags) => putSetting(name, "tags", tags)}
      success="The tags were saved."
    />
  );
}
