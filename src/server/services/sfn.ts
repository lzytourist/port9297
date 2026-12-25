import "server-only";
import { ListStateMachinesCommand, type SFNClient } from "@aws-sdk/client-sfn";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";

const sfn = (t: Target): Promise<SFNClient> => getClient("sfn", t.port, t.region);

export interface StateMachineSummary {
  name: string;
  arn: string;
  type: string;
  createdAt?: string;
}

export async function listStateMachines(t: Target): Promise<StateMachineSummary[]> {
  const client = await sfn(t);
  const out: StateMachineSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListStateMachinesCommand({ nextToken: token }));
    for (const m of page.stateMachines ?? []) out.push({ name: m.name!, arn: m.stateMachineArn!, type: m.type ?? "STANDARD", createdAt: m.creationDate?.toISOString() });
    token = page.nextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
