"use client";

import { Suspense } from "react";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import { StorageClassPicker } from "@/components/s3";
import { CopyNotice, ObjectEditPage } from "@/components/s3-object";

export default function EditStorageClassPage() {
  return (
    <Suspense>
      <ObjectEditPage<string>
        title="Edit storage class"
        initial={(o) => o.storageClass}
        notice={<CopyNotice />}
        render={(value, set) => (
          <Container header={<Header variant="h2" description="Amazon S3 offers a range of storage classes designed for different use cases.">Storage class</Header>}>
            <StorageClassPicker value={value} onChange={set} />
          </Container>
        )}
        body={(storageClass) => ({ storageClass })}
        success="Successfully edited storage class."
      />
    </Suspense>
  );
}
