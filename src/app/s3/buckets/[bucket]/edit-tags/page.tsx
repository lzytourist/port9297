"use client";

import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { S3TagsEditor } from "@/components/s3";
import { BucketEditPage, type BucketProperties } from "@/components/s3-bucket";
import { s3TagsError, type TagPair } from "@/lib/s3";

export default function EditBucketTagsPage() {
  return (
    <BucketEditPage<BucketProperties, TagPair[]>
      tab="properties"
      title="Edit bucket tags"
      setting="tags"
      initial={(s) => s.tags}
      render={(value, set) => (
        <Container header={<Header variant="h2" description="You can use bucket tags to track storage costs and organize buckets.">Tags</Header>}>
          <S3TagsEditor tags={value} onChange={set} max={50} />
        </Container>
      )}
      error={(t) => s3TagsError(t, 50)}
      value={(v) => v}
      success="Successfully edited bucket tags."
    />
  );
}
