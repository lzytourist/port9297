"use client";

import { Suspense } from "react";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { S3TagsEditor } from "@/components/s3";
import { ObjectEditPage } from "@/components/s3-object";
import { s3TagsError, type TagPair } from "@/lib/s3";

export default function EditObjectTagsPage() {
  return (
    <Suspense>
      <ObjectEditPage<TagPair[]>
        title="Edit tags"
        initial={(o) => o.tags}
        render={(value, set) => (
          <Container header={<Header variant="h2" description="You can use object tags to analyze, manage, and specify permissions for objects.">Tags</Header>}>
            <S3TagsEditor tags={value} onChange={set} max={10} />
          </Container>
        )}
        error={(t) => s3TagsError(t, 10)}
        body={(tags) => ({ tags })}
        success="Successfully edited tags."
      />
    </Suspense>
  );
}
