import { readJson, route, targetOf } from "@/server/http";
import { idsParam, obj, rulesParam, sgDescriptionParam, sgNameParam, tagsParam } from "@/server/routes/ec2";
import { createSecurityGroup, deleteSecurityGroups, listSecurityGroups } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json({ groups: await listSecurityGroups(targetOf(request)) }));

/** Create security group. Body: `{ name, description, vpcId, inbound, outbound, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  const id = await createSecurityGroup(targetOf(request), {
    name: sgNameParam(v.name),
    description: sgDescriptionParam(v.description),
    vpcId: typeof v.vpcId === "string" ? v.vpcId : "",
    inbound: rulesParam(v.inbound, "inbound"),
    outbound: rulesParam(v.outbound, "outbound"),
    tags: tagsParam(v.tags),
  });
  return Response.json({ id });
});

/** Delete security groups. Body: `{ ids }`. Returns the groups that couldn't be deleted. */
export const DELETE = route(async (request) => Response.json(await deleteSecurityGroups(targetOf(request), idsParam(obj(await readJson(request)).ids, "sg"))));
