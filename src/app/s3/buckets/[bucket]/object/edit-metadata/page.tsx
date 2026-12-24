"use client";

import { Suspense } from "react";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { MetadataEditor } from "@/components/s3";
import { CopyNotice, ObjectEditPage } from "@/components/s3-object";
import { metadataError, type MetadataEntry } from "@/lib/s3";

export default function EditMetadataPage() {
  return (
    <Suspense>
      <ObjectEditPage<MetadataEntry[]>
        title="Edit metadata"
        initial={(o) => o.metadata}
        notice={<CopyNotice />}
        render={(value, set) => (
          <Container
            header={
              <Header variant="h2" description="Metadata is optional information provided as a name-value pair. The metadata below replaces all of the object's metadata.">
                Metadata
              </Header>
            }
          >
            <MetadataEditor entries={value} onChange={set} />
          </Container>
        )}
        error={metadataError}
        body={(metadata) => ({ metadata })}
        success="Successfully edited metadata."
      />
    </Suspense>
  );
}
