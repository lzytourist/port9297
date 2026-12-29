"use client";

import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { regionName } from "@/lib/regions";

interface Identity {
  account: string;
  arn: string;
  userId: string;
  region: string;
}

type Counts = Record<
  "buckets" | "functions" | "tables" | "dbInstances" | "caches" | "users" | "roles" | "logGroups" | "queues" | "topics" | "secrets" | "parameters" | "rules" | "apis" | "stateMachines" | "keys" | "instances" | "loadBalancers" | "autoScalingGroups" | "ecsClusters" | "ecrRepositories" | "hostedZones" | "distributions" | "certificates" | "userPools" | "identityPools" | "dataStreams" | "firehoseStreams" | "stacks" | "trails" | "configRules" | "emailIdentities" | "athenaWorkgroups" | "glueTables" | "schedules" | "pipes",
  number | null
>;

const RESOURCES: {
  key: keyof Counts;
  service: string;
  label: string;
  href: string;
  hint: string;
}[] = [
  {
    key: "buckets",
    service: "S3",
    label: "Buckets",
    href: "/s3",
    hint: "Store files as objects.",
  },
  {
    key: "instances",
    service: "EC2",
    label: "Instances",
    href: "/ec2/instances",
    hint: "Virtual servers you launch from an AMI.",
  },
  {
    key: "loadBalancers",
    service: "Elastic Load Balancing",
    label: "Load balancers",
    href: "/ec2/load-balancers",
    hint: "Distribute traffic across targets.",
  },
  {
    key: "hostedZones",
    service: "Route 53",
    label: "Hosted zones",
    href: "/route53/hosted-zones",
    hint: "Manage DNS records, routing policies, and health checks.",
  },
  {
    key: "distributions",
    service: "CloudFront",
    label: "Distributions",
    href: "/cloudfront/distributions",
    hint: "Deliver S3 and ALB content via a live local HTTP edge and CloudFront Functions.",
  },
  {
    key: "autoScalingGroups",
    service: "EC2 Auto Scaling",
    label: "Auto Scaling groups",
    href: "/ec2/auto-scaling",
    hint: "Scale EC2 capacity automatically.",
  },
  {
    key: "functions",
    service: "Lambda",
    label: "Functions",
    href: "/lambda",
    hint: "Run code without servers.",
  },
  {
    key: "ecsClusters",
    service: "ECS",
    label: "Clusters",
    href: "/ecs",
    hint: "Run containerized tasks and services on Fargate.",
  },
  {
    key: "ecrRepositories",
    service: "ECR",
    label: "Repositories",
    href: "/ecr",
    hint: "Store and tag OCI and Docker container images.",
  },
  {
    key: "dbInstances",
    service: "Aurora and RDS",
    label: "DB instances",
    href: "/rds/databases",
    hint: "Managed relational databases.",
  },
  {
    key: "tables",
    service: "DynamoDB",
    label: "Tables",
    href: "/dynamodb",
    hint: "Key-value and document data.",
  },
  {
    key: "caches",
    service: "ElastiCache",
    label: "Caches",
    href: "/elasticache/caches",
    hint: "In-memory Valkey, Redis, and Memcached caches with a live Command Runner.",
  },
  {
    key: "dataStreams",
    service: "Kinesis",
    label: "Data streams",
    href: "/kinesis/streams",
    hint: "Capture and replay real-time data records.",
  },
  {
    key: "athenaWorkgroups",
    service: "Athena",
    label: "Workgroups",
    href: "/athena",
    hint: "Run live SQL queries directly over S3 CSV & JSON data lakes.",
  },
  {
    key: "glueTables",
    service: "AWS Glue",
    label: "Data Catalog tables",
    href: "/glue/tables",
    hint: "Catalog S3 tables & partitions, run crawlers, and trigger ETL jobs.",
  },
  {
    key: "firehoseStreams",
    service: "Data Firehose",
    label: "Delivery streams",
    href: "/firehose",
    hint: "Deliver streaming data continuously to S3.",
  },
  {
    key: "users",
    service: "IAM",
    label: "Users",
    href: "/iam/users",
    hint: "Identities with long-term keys.",
  },
  {
    key: "roles",
    service: "IAM",
    label: "Roles",
    href: "/iam/roles",
    hint: "Permissions that services assume.",
  },
  {
    key: "keys",
    service: "KMS",
    label: "Customer managed keys",
    href: "/kms/keys",
    hint: "Encryption keys for your data.",
  },
  {
    key: "secrets",
    service: "Secrets Manager",
    label: "Secrets",
    href: "/secretsmanager",
    hint: "Passwords and keys your code reads.",
  },
  {
    key: "certificates",
    service: "Certificate Manager",
    label: "Certificates",
    href: "/acm",
    hint: "Request DNS-validated or imported SSL/TLS certificates.",
  },
  {
    key: "userPools",
    service: "Cognito",
    label: "User pools",
    href: "/cognito/user-pools",
    hint: "Sign users in and issue real JWTs.",
  },
  {
    key: "identityPools",
    service: "Cognito",
    label: "Identity pools",
    href: "/cognito/identity-pools",
    hint: "Exchange identities for AWS credentials.",
  },
  {
    key: "topics",
    service: "SNS",
    label: "Topics",
    href: "/sns",
    hint: "Fan out messages to subscribers.",
  },
  {
    key: "queues",
    service: "SQS",
    label: "Queues",
    href: "/sqs",
    hint: "Messages between parts of an app.",
  },
  {
    key: "stateMachines",
    service: "Step Functions",
    label: "State machines",
    href: "/stepfunctions/state-machines",
    hint: "Workflows that coordinate your functions.",
  },
  {
    key: "apis",
    service: "API Gateway",
    label: "APIs",
    href: "/apigateway",
    hint: "HTTP endpoints for your functions.",
  },
  {
    key: "rules",
    service: "EventBridge",
    label: "Rules on the default bus",
    href: "/events/rules",
    hint: "Route events to targets, or run on a schedule.",
  },
  {
    key: "schedules",
    service: "EventBridge Scheduler",
    label: "Schedules",
    href: "/events/schedules",
    hint: "One-time (at), rate, and cron schedules with live target delivery.",
  },
  {
    key: "pipes",
    service: "EventBridge Pipes",
    label: "Pipes",
    href: "/events/pipes",
    hint: "Connect SQS, Kinesis, and DynamoDB Streams to targets with Lambda enrichment.",
  },
  {
    key: "emailIdentities",
    service: "Simple Email Service",
    label: "Identities",
    href: "/ses/identities",
    hint: "Verify domains with Route 53 Easy DKIM, render templates, and send test emails.",
  },
  {
    key: "stacks",
    service: "CloudFormation",
    label: "Stacks",
    href: "/cloudformation",
    hint: "Provision resources from templates.",
  },
  {
    key: "logGroups",
    service: "CloudWatch Logs",
    label: "Log groups",
    href: "/logs/groups",
    hint: "Logs from your code.",
  },
  {
    key: "parameters",
    service: "Parameter Store",
    label: "Parameters",
    href: "/ssm",
    hint: "Settings your code reads by name.",
  },
  {
    key: "trails",
    service: "CloudTrail",
    label: "Trails",
    href: "/cloudtrail/trails",
    hint: "Audit API event history and deliver .json.gz trail logs to S3.",
  },
  {
    key: "configRules",
    service: "AWS Config",
    label: "Config rules",
    href: "/config/rules",
    hint: "Discover resources, evaluate compliance rules, and run SQL queries.",
  },
];

function KeyValue({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

export default function ConsoleHome() {
  const { port, region } = useInstance();
  const { data: identity, error, isLoading } = useApi<Identity>("/api/whoami");
  const { data: counts } = useApi<Counts>("/api/overview");

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Practice cloud services locally against AWS Emulator, with no account and no bill."
        >
          Console home
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Connected emulator</Header>}>
          {!port ? (
            <StatusIndicator type="stopped">
              No emulator is running.
            </StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <KeyValue label="Endpoint">https://127.0.0.1:{port}</KeyValue>
              <KeyValue label="Status">
                {isLoading ? (
                  <StatusIndicator type="loading">Checking</StatusIndicator>
                ) : error ? (
                  <StatusIndicator type="error">
                    {error.message}
                  </StatusIndicator>
                ) : (
                  <StatusIndicator type="success">Connected</StatusIndicator>
                )}
              </KeyValue>
              <KeyValue label="Account ID">{identity?.account ?? "-"}</KeyValue>
              <KeyValue label="Region">
                {regionName(region)} ({region})
              </KeyValue>
              <KeyValue label="Signed in as">{identity?.arn ?? "-"}</KeyValue>
            </ColumnLayout>
          )}
        </Container>
        {port && (
          <Container
            header={
              <Header
                variant="h2"
                description="Practice real architectures, call any of 400+ AWS APIs, or save and replay emulator state."
              >
                Learning &amp; platform tools
              </Header>
            }
          >
            <ColumnLayout columns={3} variant="text-grid">
              <div>
                <Box variant="awsui-key-label">Hands-on exercises</Box>
                <div>
                  <ConsoleLink href="/labs">
                    <Box variant="h3" tagOverride="span">
                      Guided labs
                    </Box>
                  </ConsoleLink>
                </div>
                <Box variant="small" display="block" color="text-body-secondary">
                  Step-by-step cloud architectures with live automatic verification.
                </Box>
              </div>
              <div>
                <Box variant="awsui-key-label">400+ botocore services</Box>
                <div>
                  <ConsoleLink href="/api-console">
                    <Box variant="h3" tagOverride="span">
                      Generic API console
                    </Box>
                  </ConsoleLink>
                </div>
                <Box variant="small" display="block" color="text-body-secondary">
                  Browse operation docs, generate JSON skeletons, invoke APIs, and inspect the Support Matrix.
                </Box>
              </div>
              <div>
                <Box variant="awsui-key-label">Save, restore &amp; wipe</Box>
                <div>
                  <ConsoleLink href="/snapshots">
                    <Box variant="h3" tagOverride="span">
                      State snapshots
                    </Box>
                  </ConsoleLink>
                </div>
                <Box variant="small" display="block" color="text-body-secondary">
                  Export emulator resources to JSON, replay them later, or reset a managed emulator in one click.
                </Box>
              </div>
            </ColumnLayout>
          </Container>
        )}
        {port && (
          <Container
            header={
              <Header
                variant="h2"
                description="What exists in this emulator now. Everything is lost when it stops."
              >
                Your resources
              </Header>
            }
          >
            <ColumnLayout columns={3} variant="text-grid">
              {RESOURCES.map((r) => (
                <div key={r.key}>
                  <Box variant="awsui-key-label">
                    {r.service}: {r.label}
                  </Box>
                  <div>
                    <ConsoleLink href={r.href}>
                      <Box variant="awsui-value-large" tagOverride="span">
                        {counts ? (counts[r.key] ?? "-") : "…"}
                      </Box>
                    </ConsoleLink>
                  </div>
                  <Box variant="small" display="block" color="text-body-secondary">
                    {r.hint}
                  </Box>
                </div>
              ))}
            </ColumnLayout>
          </Container>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}
