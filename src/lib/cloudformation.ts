/**
 * Shared CloudFormation types, status/drift indicators, cross-service resource linker,
 * verified starter YAML templates, and validators. Pure functions: safe in client & server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export type StackFilter = "active" | "deleted" | "all";
export type StackOnFailure = "ROLLBACK" | "DO_NOTHING" | "DELETE";
export type CfnCapability = "CAPABILITY_IAM" | "CAPABILITY_NAMED_IAM" | "CAPABILITY_AUTO_EXPAND";

export const CFN_CAPABILITIES: { id: CfnCapability; label: string; description: string }[] = [
  {
    id: "CAPABILITY_IAM",
    label: "I acknowledge that AWS CloudFormation might create IAM resources.",
    description: "Required when the template creates IAM users, groups, roles, or policies.",
  },
  {
    id: "CAPABILITY_NAMED_IAM",
    label: "I acknowledge that AWS CloudFormation might create IAM resources with custom names.",
    description: "Required when IAM resources in the template specify explicit names.",
  },
  {
    id: "CAPABILITY_AUTO_EXPAND",
    label: "I acknowledge that AWS CloudFormation might require CAPABILITY_AUTO_EXPAND.",
    description: "Required when the template contains macros or AWS::Include / AWS::Serverless transforms.",
  },
];

export interface StackSummary {
  id: string;
  name: string;
  status: string;
  statusReason?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
  driftStatus: string;
  lastDriftCheckAt?: string;
  parentId?: string;
  rootId?: string;
}

export interface StackParameterDef {
  key: string;
  defaultValue?: string;
  type: string;
  noEcho: boolean;
  description?: string;
  allowedValues?: string[];
}

export interface StackParameterVal {
  key: string;
  value: string;
  resolvedValue?: string;
  usePreviousValue?: boolean;
}

export interface StackOutput {
  key: string;
  value: string;
  description?: string;
  exportName?: string;
}

export interface StackDetails extends StackSummary {
  parameters: StackParameterVal[];
  outputs: StackOutput[];
  capabilities: string[];
  roleArn?: string;
  notificationArns: string[];
  disableRollback: boolean;
  terminationProtection: boolean;
  timeoutInMinutes?: number;
  tags: TagPair[];
  changeSetId?: string;
}

export interface StackEvent {
  id: string;
  timestamp?: string;
  logicalId: string;
  physicalId?: string;
  resourceType: string;
  status: string;
  statusReason?: string;
}

export interface StackResource {
  logicalId: string;
  physicalId?: string;
  resourceType: string;
  status: string;
  statusReason?: string;
  updatedAt?: string;
  driftStatus: string;
  consoleHref: string | null;
}

export interface ChangeSetSummary {
  id: string;
  name: string;
  stackId: string;
  stackName: string;
  status: string;
  statusReason?: string;
  executionStatus: string;
  description?: string;
  createdAt?: string;
}

export interface ResourceChangeDetail {
  attribute: string;
  name?: string;
  requiresRecreation?: string;
  changeSource?: string;
  causingEntity?: string;
}

export interface ResourceChangeItem {
  action: string;
  logicalId: string;
  physicalId?: string;
  resourceType: string;
  replacement: string;
  scope: string[];
  details: ResourceChangeDetail[];
  consoleHref: string | null;
}

export interface ChangeSetDetails extends ChangeSetSummary {
  parameters: StackParameterVal[];
  capabilities: string[];
  changes: ResourceChangeItem[];
}

export interface PropertyDifferenceItem {
  path: string;
  expected: string;
  actual: string;
  type: string;
}

export interface ResourceDrift {
  logicalId: string;
  physicalId?: string;
  resourceType: string;
  driftStatus: string;
  expectedProperties?: string;
  actualProperties?: string;
  propertyDifferences: PropertyDifferenceItem[];
  timestamp?: string;
  consoleHref: string | null;
}

export interface StackExport {
  name: string;
  value: string;
  exportingStackId: string;
  exportingStackName: string;
  importingStacks: string[];
}

export interface TemplateSummaryResult {
  description?: string;
  version?: string;
  parameters: StackParameterDef[];
  capabilities: string[];
  capabilitiesReason?: string;
  resourceTypes: string[];
  resources: { logicalId: string; type: string }[];
}

export interface CfnWizardOptions {
  topics: { name: string; arn: string }[];
  roles: { name: string; arn: string }[];
  s3Templates: { bucket: string; key: string; url: string }[];
}

// ---------- Status & Drift Indicators ----------

export type CfnStatusType = "success" | "stopped" | "warning" | "error" | "in-progress" | "pending";

export function isCfnInProgress(status: string): boolean {
  return status.endsWith("_IN_PROGRESS") || status === "CREATE_PENDING";
}

export function pollCfn(statuses: string[]): number {
  return statuses.some(isCfnInProgress) ? 2000 : 0;
}

export function isDeletedStack(status: string): boolean {
  return status === "DELETE_COMPLETE";
}

export function cfnStatusIndicator(status: string): { type: CfnStatusType; label: string } {
  const s = status || "UNKNOWN";
  if (s === "DELETE_COMPLETE") return { type: "stopped", label: s };
  if (s === "ROLLBACK_COMPLETE" || s === "UPDATE_ROLLBACK_COMPLETE" || s === "IMPORT_ROLLBACK_COMPLETE") {
    return { type: "warning", label: s };
  }
  if (s.endsWith("_COMPLETE") || s === "AVAILABLE") return { type: "success", label: s };
  if (s.endsWith("_FAILED") || s === "FAILED" || s === "UNAVAILABLE") return { type: "error", label: s };
  if (isCfnInProgress(s)) return { type: "in-progress", label: s };
  return { type: "pending", label: s };
}

export function driftIndicator(status?: string): { type: "success" | "warning" | "error" | "stopped"; label: string } {
  const s = status || "NOT_CHECKED";
  if (s === "IN_SYNC") return { type: "success", label: "IN_SYNC" };
  if (s === "DRIFTED" || s === "MODIFIED") return { type: "warning", label: s };
  if (s === "DELETED") return { type: "error", label: "DELETED" };
  return { type: "stopped", label: s };
}

export function stackNameFromId(stackIdOrName: string): string {
  if (stackIdOrName.startsWith("arn:aws:cloudformation:")) {
    const parts = stackIdOrName.split("/");
    if (parts.length >= 2 && parts[1]) return parts[1];
  }
  return stackIdOrName;
}

// ---------- Cross-Service Resource Linker ----------

function lastAfter(value: string, sep: string): string {
  const idx = value.lastIndexOf(sep);
  return idx >= 0 ? value.slice(idx + 1) : value;
}

export function consoleHrefForResource(resourceType: string, physicalId?: string): string | null {
  if (!physicalId) return null;
  const enc = encodeURIComponent;

  switch (resourceType) {
    case "AWS::S3::Bucket":
      return `/s3/buckets/${enc(physicalId)}`;
    case "AWS::Lambda::Function":
      return `/lambda/functions/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, ":") : physicalId)}`;
    case "AWS::DynamoDB::Table":
      return `/dynamodb/tables/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::SQS::Queue": {
      const name = physicalId.includes("/")
        ? lastAfter(physicalId, "/")
        : physicalId.startsWith("arn:")
          ? lastAfter(physicalId, ":")
          : physicalId;
      return `/sqs/queues/${enc(name)}`;
    }
    case "AWS::SNS::Topic":
      return `/sns/topics/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, ":") : physicalId)}`;
    case "AWS::SNS::Subscription":
      return `/sns/subscriptions/${enc(physicalId)}`;
    case "AWS::IAM::Role":
      return `/iam/roles/details/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::IAM::User":
      return `/iam/users/details/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::IAM::Group":
      return `/iam/groups/details/${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::IAM::ManagedPolicy":
      return `/iam/policies/details?arn=${enc(physicalId)}`;
    case "AWS::KMS::Key":
      return `/kms/key?id=${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::SecretsManager::Secret":
      return `/secretsmanager/secret?name=${enc(physicalId)}`;
    case "AWS::SSM::Parameter":
      return `/ssm/parameter?name=${enc(physicalId)}`;
    case "AWS::Events::EventBus":
      return `/events/bus?name=${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::Events::Archive":
      return `/events/archive?name=${enc(physicalId)}`;
    case "AWS::StepFunctions::StateMachine":
      return `/stepfunctions/state-machine?arn=${enc(physicalId)}`;
    case "AWS::ApiGatewayV2::Api":
      return `/apigateway/api?id=${enc(physicalId)}`;
    case "AWS::Logs::LogGroup":
      return `/logs/groups/details?name=${enc(physicalId)}`;
    case "AWS::CloudWatch::Alarm":
      return `/cloudwatch/alarms/alarm?name=${enc(physicalId)}`;
    case "AWS::CloudWatch::Dashboard":
      return `/cloudwatch/dashboards/dashboard?name=${enc(physicalId)}`;
    case "AWS::EC2::Instance":
      return `/ec2/instances/instance?id=${enc(physicalId)}`;
    case "AWS::EC2::LaunchTemplate":
      return `/ec2/launch-templates/template?id=${enc(physicalId)}`;
    case "AWS::ElasticLoadBalancingV2::LoadBalancer":
      return `/ec2/load-balancers/load-balancer?arn=${enc(physicalId)}`;
    case "AWS::ElasticLoadBalancingV2::TargetGroup":
      return `/ec2/target-groups/target-group?arn=${enc(physicalId)}`;
    case "AWS::AutoScaling::AutoScalingGroup":
      return `/ec2/auto-scaling/group?name=${enc(physicalId)}`;
    case "AWS::EC2::SecurityGroup":
      return `/ec2/security-groups/group?id=${enc(physicalId)}`;
    case "AWS::EC2::KeyPair":
      return `/ec2/key-pairs`;
    case "AWS::EC2::VPC":
      return `/vpc/vpcs/vpc?id=${enc(physicalId)}`;
    case "AWS::EC2::Subnet":
      return `/vpc/subnets/subnet?id=${enc(physicalId)}`;
    case "AWS::EC2::RouteTable":
      return `/vpc/route-tables/route-table?id=${enc(physicalId)}`;
    case "AWS::EC2::InternetGateway":
      return `/vpc/internet-gateways`;
    case "AWS::EC2::NatGateway":
      return `/vpc/nat-gateways`;
    case "AWS::EC2::EIP":
      return `/vpc/elastic-ips`;
    case "AWS::RDS::DBCluster":
      return `/rds/databases/cluster?id=${enc(physicalId)}`;
    case "AWS::RDS::DBInstance":
      return `/rds/databases/instance?id=${enc(physicalId)}`;
    case "AWS::RDS::DBSubnetGroup":
      return `/rds/subnet-groups`;
    case "AWS::RDS::DBParameterGroup":
      return `/rds/parameter-groups/group?kind=instance&name=${enc(physicalId)}`;
    case "AWS::RDS::DBClusterParameterGroup":
      return `/rds/parameter-groups/group?kind=cluster&name=${enc(physicalId)}`;
    case "AWS::Kinesis::Stream":
      return `/kinesis/streams/stream?name=${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::Kinesis::StreamConsumer":
      return `/kinesis/streams`;
    case "AWS::KinesisFirehose::DeliveryStream":
      return `/firehose/stream?name=${enc(physicalId.startsWith("arn:") ? lastAfter(physicalId, "/") : physicalId)}`;
    case "AWS::ECR::Repository":
      return `/ecr/repository?name=${enc(physicalId.includes(":repository/") ? physicalId.split(":repository/")[1] : physicalId)}`;
    case "AWS::ECS::Cluster":
      return `/ecs/clusters/cluster?name=${enc(physicalId.includes(":cluster/") ? physicalId.split(":cluster/")[1] : physicalId)}`;
    case "AWS::ECS::TaskDefinition":
      return `/ecs/task-definitions/revision?id=${enc(physicalId.includes(":task-definition/") ? physicalId.split(":task-definition/")[1] : physicalId)}`;
    case "AWS::ECS::Service": {
      if (physicalId.includes(":service/")) {
        const parts = physicalId.split(":service/")[1].split("/");
        if (parts.length >= 2 && parts[0] && parts[1]) {
          return `/ecs/services/service?cluster=${enc(parts[0])}&service=${enc(parts[1])}`;
        }
      }
      return `/ecs`;
    }
    case "AWS::Route53::HostedZone":
      return `/route53/hosted-zones/zone?id=${enc(physicalId.replace(/^\/hostedzone\//, ""))}`;
    case "AWS::Route53::RecordSet":
    case "AWS::Route53::RecordSetGroup":
      return `/route53/hosted-zones`;
    case "AWS::Route53::HealthCheck":
      return `/route53/health-checks/check?id=${enc(physicalId)}`;
    case "AWS::CertificateManager::Certificate":
      return `/acm/certificate?arn=${enc(physicalId)}`;
    case "AWS::CloudFront::Distribution":
      return `/cloudfront/distributions/distribution?id=${enc(physicalId)}`;
    case "AWS::CloudFront::Function":
      return `/cloudfront/functions/function?name=${enc(physicalId.includes(":function/") ? physicalId.split(":function/")[1] : physicalId)}`;
    case "AWS::CloudFront::OriginAccessControl":
      return `/cloudfront/origin-access-controls`;
    case "AWS::Cognito::UserPool":
      return `/cognito/user-pools/pool?id=${enc(physicalId)}`;
    case "AWS::Cognito::UserPoolClient":
    case "AWS::Cognito::UserPoolGroup":
    case "AWS::Cognito::UserPoolDomain":
      return `/cognito/user-pools`;
    case "AWS::Cognito::IdentityPool":
      return `/cognito/identity-pools/pool?id=${enc(physicalId)}`;
    case "AWS::ElastiCache::ReplicationGroup":
      return `/elasticache/caches/cache?kind=replication-group&id=${enc(physicalId)}`;
    case "AWS::ElastiCache::ServerlessCache":
      return `/elasticache/caches/cache?kind=serverless&id=${enc(physicalId)}`;
    case "AWS::ElastiCache::CacheCluster":
      return `/elasticache/caches/cache?kind=cache-cluster&id=${enc(physicalId)}`;
    case "AWS::ElastiCache::SubnetGroup":
      return `/elasticache/subnet-groups`;
    case "AWS::ElastiCache::ParameterGroup":
      return `/elasticache/parameter-groups`;
    case "AWS::CloudTrail::Trail":
      return `/cloudtrail/trails/trail?name=${enc(physicalId.includes(":trail/") ? physicalId.split(":trail/")[1] : physicalId)}`;
    case "AWS::CloudTrail::EventDataStore":
      return `/cloudtrail/event-data-stores`;
    case "AWS::Config::ConfigRule":
      return `/config/rules/rule?name=${enc(physicalId)}`;
    case "AWS::Config::ConfigurationRecorder":
    case "AWS::Config::DeliveryChannel":
      return `/config`;
    case "AWS::Config::StoredQuery":
      return `/config/advanced-queries`;
    case "AWS::SES::EmailIdentity":
      return `/ses/identities/identity?identity=${enc(physicalId)}`;
    case "AWS::SES::Template":
      return `/ses/templates`;
    case "AWS::SES::ConfigurationSet":
      return `/ses/configuration-sets/set?name=${enc(physicalId)}`;
    case "AWS::SES::ConfigurationSetEventDestination":
      return `/ses/configuration-sets`;
    case "AWS::SES::ContactList":
      return `/ses/contact-lists`;
    case "AWS::Athena::WorkGroup":
      return `/athena/workgroups`;
    case "AWS::Athena::NamedQuery":
    case "AWS::Athena::PreparedStatement":
      return `/athena/saved-queries`;
    case "AWS::Athena::DataCatalog":
      return `/athena`;
    case "AWS::Glue::Database":
      return `/glue/databases`;
    case "AWS::Glue::Table":
    case "AWS::Glue::Partition":
      return `/glue/tables`;
    case "AWS::Glue::Crawler":
      return `/glue/crawlers`;
    case "AWS::Glue::Job":
      return `/glue/jobs`;
    case "AWS::Scheduler::Schedule":
      return `/events/schedules`;
    case "AWS::Scheduler::ScheduleGroup":
      return `/events/schedule-groups`;
    case "AWS::Pipes::Pipe":
      return `/events/pipes/pipe?name=${enc(physicalId.includes(":pipe/") ? physicalId.split(":pipe/")[1] : physicalId)}`;
    case "AWS::CloudFormation::Stack":
      return `/cloudformation/stack?id=${enc(physicalId)}`;
    default:
      return null;
  }
}

// ---------- Starter Sample Templates ----------

export interface SampleTemplate {
  id: string;
  name: string;
  description: string;
  body: string;
}

export const SAMPLE_TEMPLATES: SampleTemplate[] = [
  {
    id: "serverless-messaging",
    name: "Serverless Messaging (S3 + SQS + SNS + IAM)",
    description: "Creates an S3 bucket, SQS queue, SNS topic, IAM role, and a cross-stack Export.",
    body: `AWSTemplateFormatVersion: '2010-09-09'
Description: Sample serverless messaging stack with S3, SQS, SNS, and IAM
Parameters:
  EnvName:
    Type: String
    Default: dev
    AllowedValues: [dev, staging, prod]
    Description: Deployment environment tag
Resources:
  AppBucket:
    Type: AWS::S3::Bucket
    Properties:
      Tags:
        - Key: Env
          Value: !Ref EnvName
  JobsQueue:
    Type: AWS::SQS::Queue
    Properties:
      VisibilityTimeout: 45
  AlertsTopic:
    Type: AWS::SNS::Topic
    Properties:
      DisplayName: !Sub "\${EnvName}-alerts"
  WorkerRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: lambda.amazonaws.com
            Action: sts:AssumeRole
Outputs:
  BucketName:
    Description: Created S3 bucket
    Value: !Ref AppBucket
    Export:
      Name: !Sub "\${AWS::StackName}-Bucket"
  QueueUrl:
    Description: Created SQS queue URL
    Value: !Ref JobsQueue
  TopicArn:
    Description: Created SNS topic ARN
    Value: !Ref AlertsTopic
`,
  },
  {
    id: "vpc-network",
    name: "VPC Network (VPC + 2 Subnets + IGW + Route Table + SG)",
    description: "Creates a custom VPC with two public subnets across two AZs, Internet Gateway, route table, and web security group.",
    body: `AWSTemplateFormatVersion: '2010-09-09'
Description: VPC with two public subnets, Internet Gateway, Route Table, and Security Group
Parameters:
  VpcCidr:
    Type: String
    Default: 10.20.0.0/16
    Description: IPv4 CIDR block for the VPC
Resources:
  AppVpc:
    Type: AWS::EC2::VPC
    Properties:
      CidrBlock: !Ref VpcCidr
      EnableDnsSupport: true
      EnableDnsHostnames: true
  PublicSubnetA:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref AppVpc
      CidrBlock: 10.20.1.0/24
      AvailabilityZone: us-east-1a
      MapPublicIpOnLaunch: true
  PublicSubnetB:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref AppVpc
      CidrBlock: 10.20.2.0/24
      AvailabilityZone: us-east-1b
      MapPublicIpOnLaunch: true
  Igw:
    Type: AWS::EC2::InternetGateway
  IgwAttach:
    Type: AWS::EC2::VPCGatewayAttachment
    Properties:
      VpcId: !Ref AppVpc
      InternetGatewayId: !Ref Igw
  PublicRt:
    Type: AWS::EC2::RouteTable
    Properties:
      VpcId: !Ref AppVpc
  DefaultRoute:
    Type: AWS::EC2::Route
    DependsOn: IgwAttach
    Properties:
      RouteTableId: !Ref PublicRt
      DestinationCidrBlock: 0.0.0.0/0
      GatewayId: !Ref Igw
  WebSg:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: Allow HTTP traffic
      VpcId: !Ref AppVpc
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: 80
          ToPort: 80
          CidrIp: 0.0.0.0/0
Outputs:
  VpcId:
    Description: Created VPC ID
    Value: !Ref AppVpc
    Export:
      Name: !Sub "\${AWS::StackName}-VpcId"
  SecurityGroupId:
    Description: Created web security group
    Value: !Ref WebSg
`,
  },
  {
    id: "aurora-postgresql",
    name: "Aurora PostgreSQL Serverless v2 + RDS Data API",
    description: "Creates an Aurora PostgreSQL cluster with Serverless v2 scaling, Secrets Manager credentials, and RDS Data API ready for Query Editor.",
    body: `AWSTemplateFormatVersion: '2010-09-09'
Description: Aurora PostgreSQL Serverless v2 cluster with RDS Data API and Secrets Manager credentials
Parameters:
  DbName:
    Type: String
    Default: appdb
    Description: Initial database name
Resources:
  AuroraCluster:
    Type: AWS::RDS::DBCluster
    Properties:
      Engine: aurora-postgresql
      DatabaseName: !Ref DbName
      MasterUsername: postgres
      ManageMasterUserPassword: true
      EnableHttpEndpoint: true
      ServerlessV2ScalingConfiguration:
        MinCapacity: 0.5
        MaxCapacity: 4
  AuroraWriter:
    Type: AWS::RDS::DBInstance
    Properties:
      DBClusterIdentifier: !Ref AuroraCluster
      Engine: aurora-postgresql
      DBInstanceClass: db.serverless
Outputs:
  ClusterId:
    Description: Created Aurora DB cluster identifier
    Value: !Ref AuroraCluster
`,
  },
  {
    id: "lambda-dynamodb",
    name: "Serverless Lambda + DynamoDB Table",
    description: "Creates a DynamoDB on-demand table, an IAM execution role, and a Node.js 22 Lambda function with inline code.",
    body: `AWSTemplateFormatVersion: '2010-09-09'
Description: Serverless Lambda function with IAM execution role and DynamoDB table
Resources:
  ItemsTable:
    Type: AWS::DynamoDB::Table
    Properties:
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions:
        - AttributeName: id
          AttributeType: S
      KeySchema:
        - AttributeName: id
          KeyType: HASH
  FnRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: lambda.amazonaws.com
            Action: sts:AssumeRole
  HelloFn:
    Type: AWS::Lambda::Function
    Properties:
      Runtime: nodejs22.x
      Handler: index.handler
      Role: !GetAtt FnRole.Arn
      Environment:
        Variables:
          TABLE_NAME: !Ref ItemsTable
      Code:
        ZipFile: |
          exports.handler = async (event) => ({
            statusCode: 200,
            body: JSON.stringify({ ok: true, table: process.env.TABLE_NAME, event }),
          });
Outputs:
  FunctionName:
    Description: Created Lambda function name
    Value: !Ref HelloFn
  TableName:
    Description: Created DynamoDB table name
    Value: !Ref ItemsTable
`,
  },
];

// ---------- Validators & Normalizers ----------

export function stackNameError(name: string, what = "Stack name"): string | null {
  if (!name) return `Enter a ${what}.`;
  if (name.length > 128) return `${what} must be 128 characters or fewer.`;
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) {
    return `${what} must start with an alphabetic character and contain only letters, digits, and hyphens.`;
  }
  return null;
}

export function changeSetNameError(name: string): string | null {
  return stackNameError(name, "Change set name");
}

export function normalizeTemplateUrl(raw: string): string {
  const url = raw.trim();
  const s3Match = /^s3:\/\/([^/]+)\/(.+)$/.exec(url);
  if (s3Match) {
    return `https://${s3Match[1]}.s3.amazonaws.com/${s3Match[2]}`;
  }
  return url;
}

export function templateInputError(input: {
  source: "sample" | "inline" | "upload" | "s3";
  templateBody: string;
  templateUrl: string;
}): string | null {
  if (input.source === "s3") {
    const normalized = normalizeTemplateUrl(input.templateUrl);
    if (!normalized) return "Enter an Amazon S3 URL for the template.";
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== "https:" || !parsed.pathname || parsed.pathname === "/") {
        return "Template URL must be an https:// S3 URL (or s3://bucket/key) pointing to an object.";
      }
    } catch {
      return "Enter a valid Amazon S3 URL (e.g. https://my-bucket.s3.amazonaws.com/template.yaml or s3://my-bucket/template.yaml).";
    }
    return null;
  }
  if (!input.templateBody.trim()) return "Provide a YAML or JSON CloudFormation template.";
  const bytes = new TextEncoder().encode(input.templateBody).length;
  if (bytes > 51_200) {
    return "Inline template body exceeds 51,200 bytes. Upload it to an S3 bucket and specify the Amazon S3 URL instead.";
  }
  return null;
}

export function stackPolicyError(json: string): string | null {
  if (!json.trim()) return null;
  try {
    const parsed = JSON.parse(json) as { Statement?: unknown };
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.Statement)) {
      return 'Stack policy must be a JSON object containing a "Statement" array.';
    }
    return null;
  } catch {
    return "Stack policy must be valid JSON.";
  }
}

export function cfnTagsError(tags: TagPair[]): string | null {
  if (tags.length > 50) return "You can add at most 50 tags.";
  const seen = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Every tag needs a key.";
    if (t.key.length > 128) return "Tag keys must be 128 characters or fewer.";
    if (t.key.toLowerCase().startsWith("aws:")) return 'Tag keys can\'t start with "aws:".';
    if (t.value.length > 256) return "Tag values must be 256 characters or fewer.";
    if (seen.has(t.key)) return `Duplicate tag key "${t.key}".`;
    seen.add(t.key);
  }
  return null;
}
