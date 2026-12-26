"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import FormField from "@cloudscape-design/components/form-field";
import Select from "@cloudscape-design/components/select";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { cwCrumbs } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { InsightRulesView } from "@/components/logs-tabs";
import { useBreadcrumbs } from "@/components/PageChrome";
import { groupPageHref, type LogGroupSummary } from "@/lib/logs";

export default function ContributorInsightsPage() {
  useBreadcrumbs(cwCrumbs("contributor-insights"));
  const router = useRouter();
  const [choosing, setChoosing] = useState(false);
  const [group, setGroup] = useState("");
  const { data } = useApi<{ groups: LogGroupSummary[] }>(choosing ? "/api/logs/groups" : null);
  return (
    <>
      <InsightRulesView
        variant="full-page"
        path="/api/cloudwatch/insight-rules"
        showGroups
        description="Rules that rank the top contributors in log events, such as the IP addresses or users with the most requests or errors."
        onCreate={() => setChoosing(true)}
      />
      <Modal
        visible={choosing}
        header="Create rule"
        onDismiss={() => setChoosing(false)}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setChoosing(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={!group} onClick={() => router.push(groupPageHref("contributor-insights", group))}>
                Next
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <FormField label="Log group" description="The log group whose events the rule reads.">
          <Select selectedOption={group ? { value: group, label: group } : null} placeholder="Choose a log group" filteringType="auto" statusType={data ? "finished" : "loading"} options={(data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))} onChange={({ detail }) => setGroup(detail.selectedOption.value!)} />
        </FormField>
      </Modal>
    </>
  );
}
