"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { S3TagsEditor } from "@/components/s3";
import { lambdaTagsError, type TagPair } from "@/lib/lambda";

export default function EditTagsPage() {
  return (
    <FunctionEditPage<TagPair[]>
      title="Edit tags"
      setting="tags"
      back={(n) => configHref(n, "tags")}
      initial={({ settings }) => settings.tags}
      render={(tags, set) => (
        <Container header={<Header variant="h2" description="A tag is a label that you assign to an AWS resource. Each tag consists of a key and an optional value.">Tags</Header>}>
          <S3TagsEditor tags={tags} onChange={set} max={50} />
        </Container>
      )}
      error={lambdaTagsError}
      success="Successfully updated the tags."
    />
  );
}
