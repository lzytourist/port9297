/** IAM helpers shared by pages and routes. */

/** Valid IAM user and role names: 1 to 64 characters of letters, numbers and + = , . @ _ - */
export function iamNameError(name: string, max = 64): string | null {
  if (!name) return "Enter a name.";
  if (name.length > max) return `Names can be at most ${max} characters long.`;
  if (!/^[\w+=,.@-]+$/.test(name)) return "Use only letters, numbers and + = , . @ _ -";
  return null;
}

/** Basic checks on an IAM policy document; IAM itself validates the details. */
export function policyDocumentError(text: string): string | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return `Invalid JSON: ${(e as Error).message}`;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return "A policy must be a JSON object.";
  const { Version, Statement } = doc as { Version?: unknown; Statement?: unknown };
  if (Version !== "2012-10-17" && Version !== "2008-10-17") return 'Set "Version" to "2012-10-17".';
  const statements = Array.isArray(Statement) ? Statement : [Statement];
  if (!Statement || statements.length === 0) return 'A policy needs at least one "Statement".';
  for (const [i, s] of statements.entries()) {
    if (!s || typeof s !== "object") return `Statement ${i + 1} must be an object.`;
    const st = s as Record<string, unknown>;
    if (st.Effect !== "Allow" && st.Effect !== "Deny") return `Statement ${i + 1}: "Effect" must be "Allow" or "Deny".`;
    if (!st.Action && !st.NotAction) return `Statement ${i + 1}: add an "Action".`;
  }
  return null;
}

/** Services a role can trust, as offered when creating a role. */
export const TRUSTED_SERVICES = [
  { value: "lambda.amazonaws.com", label: "Lambda" },
  { value: "ec2.amazonaws.com", label: "EC2" },
  { value: "states.amazonaws.com", label: "Step Functions" },
  { value: "apigateway.amazonaws.com", label: "API Gateway" },
  { value: "events.amazonaws.com", label: "EventBridge" },
  { value: "ecs-tasks.amazonaws.com", label: "Elastic Container Service tasks" },
];

export const SAMPLE_POLICY = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "ReadOneBucket",
        Effect: "Allow",
        Action: ["s3:GetObject", "s3:ListBucket"],
        Resource: ["arn:aws:s3:::my-bucket", "arn:aws:s3:::my-bucket/*"],
      },
    ],
  },
  null,
  2,
);
