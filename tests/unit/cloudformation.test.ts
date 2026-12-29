import { describe, expect, it } from "vitest";
import {
  cfnStatusIndicator,
  cfnTagsError,
  changeSetNameError,
  consoleHrefForResource,
  driftIndicator,
  isCfnInProgress,
  normalizeTemplateUrl,
  pollCfn,
  SAMPLE_TEMPLATES,
  stackNameError,
  stackNameFromId,
  stackPolicyError,
  templateInputError,
} from "@/lib/cloudformation";

describe("consoleHrefForResource", () => {
  it("links CloudFormation physical resource IDs directly to Port9297 consoles", () => {
    expect(consoleHrefForResource("AWS::S3::Bucket", "my-bucket")).toBe("/s3/buckets/my-bucket");
    expect(consoleHrefForResource("AWS::Lambda::Function", "hello-fn")).toBe("/lambda/functions/hello-fn");
    expect(consoleHrefForResource("AWS::Lambda::Function", "arn:aws:lambda:us-east-1:000000000000:function:hello-fn")).toBe(
      "/lambda/functions/hello-fn",
    );
    expect(consoleHrefForResource("AWS::DynamoDB::Table", "Orders")).toBe("/dynamodb/tables/Orders");
    expect(consoleHrefForResource("AWS::SQS::Queue", "https://127.0.0.1:9297/000000000000/jobs-q")).toBe("/sqs/queues/jobs-q");
    expect(consoleHrefForResource("AWS::SQS::Queue", "arn:aws:sqs:us-east-1:000000000000:jobs-q")).toBe("/sqs/queues/jobs-q");
    expect(consoleHrefForResource("AWS::SNS::Topic", "arn:aws:sns:us-east-1:000000000000:alerts")).toBe("/sns/topics/alerts");
    expect(consoleHrefForResource("AWS::IAM::Role", "app-role")).toBe("/iam/roles/details/app-role");
    expect(consoleHrefForResource("AWS::IAM::ManagedPolicy", "arn:aws:iam::000000000000:policy/p1")).toBe(
      "/iam/policies/details?arn=arn%3Aaws%3Aiam%3A%3A000000000000%3Apolicy%2Fp1",
    );
    expect(consoleHrefForResource("AWS::KMS::Key", "1234-abcd")).toBe("/kms/key?id=1234-abcd");
    expect(consoleHrefForResource("AWS::SecretsManager::Secret", "arn:aws:secretsmanager:us-east-1:000000000000:secret:db")).toContain(
      "/secretsmanager/secret?name=",
    );
    expect(consoleHrefForResource("AWS::SSM::Parameter", "/app/env")).toBe("/ssm/parameter?name=%2Fapp%2Fenv");
    expect(consoleHrefForResource("AWS::StepFunctions::StateMachine", "arn:aws:states:us-east-1:000000000000:stateMachine:sm")).toContain(
      "/stepfunctions/state-machine?arn=",
    );
    expect(consoleHrefForResource("AWS::ApiGatewayV2::Api", "abc123")).toBe("/apigateway/api?id=abc123");
    expect(consoleHrefForResource("AWS::Logs::LogGroup", "/aws/lambda/fn")).toBe("/logs/groups/details?name=%2Faws%2Flambda%2Ffn");
    expect(consoleHrefForResource("AWS::CloudWatch::Alarm", "high-cpu")).toBe("/cloudwatch/alarms/alarm?name=high-cpu");
    expect(consoleHrefForResource("AWS::EC2::Instance", "i-1234")).toBe("/ec2/instances/instance?id=i-1234");
    expect(consoleHrefForResource("AWS::EC2::LaunchTemplate", "lt-1234")).toBe("/ec2/launch-templates/template?id=lt-1234");
    expect(
      consoleHrefForResource(
        "AWS::ElasticLoadBalancingV2::LoadBalancer",
        "arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/my-alb/1234",
      ),
    ).toBe(
      "/ec2/load-balancers/load-balancer?arn=arn%3Aaws%3Aelasticloadbalancing%3Aus-east-1%3A000000000000%3Aloadbalancer%2Fapp%2Fmy-alb%2F1234",
    );
    expect(
      consoleHrefForResource(
        "AWS::ElasticLoadBalancingV2::TargetGroup",
        "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/my-tg/1234",
      ),
    ).toBe(
      "/ec2/target-groups/target-group?arn=arn%3Aaws%3Aelasticloadbalancing%3Aus-east-1%3A000000000000%3Atargetgroup%2Fmy-tg%2F1234",
    );
    expect(consoleHrefForResource("AWS::AutoScaling::AutoScalingGroup", "web-asg")).toBe("/ec2/auto-scaling/group?name=web-asg");
    expect(consoleHrefForResource("AWS::EC2::SecurityGroup", "sg-1234")).toBe("/ec2/security-groups/group?id=sg-1234");
    expect(consoleHrefForResource("AWS::EC2::VPC", "vpc-1234")).toBe("/vpc/vpcs/vpc?id=vpc-1234");
    expect(consoleHrefForResource("AWS::EC2::Subnet", "subnet-1234")).toBe("/vpc/subnets/subnet?id=subnet-1234");
    expect(consoleHrefForResource("AWS::EC2::RouteTable", "rtb-1234")).toBe("/vpc/route-tables/route-table?id=rtb-1234");
    expect(consoleHrefForResource("AWS::RDS::DBCluster", "aurora-1")).toBe("/rds/databases/cluster?id=aurora-1");
    expect(consoleHrefForResource("AWS::RDS::DBInstance", "db-1")).toBe("/rds/databases/instance?id=db-1");
    expect(consoleHrefForResource("AWS::RDS::DBParameterGroup", "pg-1")).toBe("/rds/parameter-groups/group?kind=instance&name=pg-1");
    expect(consoleHrefForResource("AWS::Kinesis::Stream", "orders-stream")).toBe("/kinesis/streams/stream?name=orders-stream");
    expect(consoleHrefForResource("AWS::Kinesis::Stream", "arn:aws:kinesis:us-east-1:000000000000:stream/orders-stream")).toBe(
      "/kinesis/streams/stream?name=orders-stream",
    );
    expect(
      consoleHrefForResource("AWS::KinesisFirehose::DeliveryStream", "arn:aws:firehose:us-east-1:000000000000:deliverystream/logs-to-s3"),
    ).toBe("/firehose/stream?name=logs-to-s3");
    expect(consoleHrefForResource("AWS::ECR::Repository", "web/api")).toBe("/ecr/repository?name=web%2Fapi");
    expect(
      consoleHrefForResource("AWS::ECR::Repository", "arn:aws:ecr:us-east-1:000000000000:repository/web/api"),
    ).toBe("/ecr/repository?name=web%2Fapi");
    expect(
      consoleHrefForResource("AWS::ECS::Cluster", "arn:aws:ecs:us-east-1:000000000000:cluster/prod-cluster"),
    ).toBe("/ecs/clusters/cluster?name=prod-cluster");
    expect(
      consoleHrefForResource("AWS::ECS::TaskDefinition", "arn:aws:ecs:us-east-1:000000000000:task-definition/web-api:2"),
    ).toBe("/ecs/task-definitions/revision?id=web-api%3A2");
    expect(
      consoleHrefForResource("AWS::ECS::Service", "arn:aws:ecs:us-east-1:000000000000:service/prod-cluster/api-svc"),
    ).toBe("/ecs/services/service?cluster=prod-cluster&service=api-svc");
    expect(consoleHrefForResource("AWS::Route53::HostedZone", "/hostedzone/ZNQFT8S1DAV4995")).toBe(
      "/route53/hosted-zones/zone?id=ZNQFT8S1DAV4995",
    );
    expect(consoleHrefForResource("AWS::Route53::HealthCheck", "hc-1234")).toBe(
      "/route53/health-checks/check?id=hc-1234",
    );
    expect(
      consoleHrefForResource("AWS::CertificateManager::Certificate", "arn:aws:acm:us-east-1:000000000000:certificate/c1"),
    ).toBe("/acm/certificate?arn=arn%3Aaws%3Aacm%3Aus-east-1%3A000000000000%3Acertificate%2Fc1");
    expect(consoleHrefForResource("AWS::CloudFront::Distribution", "E1234567890")).toBe(
      "/cloudfront/distributions/distribution?id=E1234567890",
    );
    expect(
      consoleHrefForResource("AWS::CloudFront::Function", "arn:aws:cloudfront::000000000000:function/add-hdr"),
    ).toBe("/cloudfront/functions/function?name=add-hdr");
    expect(consoleHrefForResource("AWS::CloudFront::OriginAccessControl", "EOAC123")).toBe(
      "/cloudfront/origin-access-controls",
    );
    expect(consoleHrefForResource("AWS::Cognito::UserPool", "us-east-1_abc")).toBe(
      "/cognito/user-pools/pool?id=us-east-1_abc",
    );
    expect(consoleHrefForResource("AWS::Cognito::IdentityPool", "us-east-1:abc")).toBe(
      "/cognito/identity-pools/pool?id=us-east-1%3Aabc",
    );
    expect(consoleHrefForResource("AWS::ElastiCache::ReplicationGroup", "app-valkey")).toBe(
      "/elasticache/caches/cache?kind=replication-group&id=app-valkey",
    );
    expect(consoleHrefForResource("AWS::ElastiCache::ServerlessCache", "app-svl")).toBe(
      "/elasticache/caches/cache?kind=serverless&id=app-svl",
    );
    expect(consoleHrefForResource("AWS::ElastiCache::CacheCluster", "mc-1")).toBe(
      "/elasticache/caches/cache?kind=cache-cluster&id=mc-1",
    );
    expect(consoleHrefForResource("AWS::ElastiCache::SubnetGroup", "sg-1")).toBe("/elasticache/subnet-groups");
    expect(consoleHrefForResource("AWS::ElastiCache::ParameterGroup", "pg-1")).toBe("/elasticache/parameter-groups");
    expect(
      consoleHrefForResource("AWS::CloudTrail::Trail", "arn:aws:cloudtrail:us-east-1:000000000000:trail/org-trail"),
    ).toBe("/cloudtrail/trails/trail?name=org-trail");
    expect(consoleHrefForResource("AWS::CloudTrail::EventDataStore", "eds-1")).toBe("/cloudtrail/event-data-stores");
    expect(consoleHrefForResource("AWS::Config::ConfigRule", "s3-ver")).toBe("/config/rules/rule?name=s3-ver");
    expect(consoleHrefForResource("AWS::Config::ConfigurationRecorder", "default")).toBe("/config");
    expect(consoleHrefForResource("AWS::Config::StoredQuery", "q1")).toBe("/config/advanced-queries");
    expect(consoleHrefForResource("AWS::SES::EmailIdentity", "mail.example.com")).toBe(
      "/ses/identities/identity?identity=mail.example.com",
    );
    expect(consoleHrefForResource("AWS::SES::Template", "welcome-user")).toBe("/ses/templates");
    expect(consoleHrefForResource("AWS::SES::ConfigurationSet", "prod-events")).toBe(
      "/ses/configuration-sets/set?name=prod-events",
    );
    expect(consoleHrefForResource("AWS::SES::ConfigurationSetEventDestination", "sns-dest")).toBe(
      "/ses/configuration-sets",
    );
    expect(consoleHrefForResource("AWS::SES::ContactList", "newsletter")).toBe("/ses/contact-lists");
    expect(consoleHrefForResource("AWS::Athena::WorkGroup", "analytics-wg")).toBe("/athena/workgroups");
    expect(consoleHrefForResource("AWS::Athena::NamedQuery", "nq-1")).toBe("/athena/saved-queries");
    expect(consoleHrefForResource("AWS::Athena::PreparedStatement", "ps-1")).toBe("/athena/saved-queries");
    expect(consoleHrefForResource("AWS::Athena::DataCatalog", "AwsDataCatalog")).toBe("/athena");
    expect(consoleHrefForResource("AWS::Glue::Database", "sample_lake")).toBe("/glue/databases");
    expect(consoleHrefForResource("AWS::Glue::Table", "orders")).toBe("/glue/tables");
    expect(consoleHrefForResource("AWS::Glue::Partition", "2026-12")).toBe("/glue/tables");
    expect(consoleHrefForResource("AWS::Glue::Crawler", "events-crawler")).toBe("/glue/crawlers");
    expect(consoleHrefForResource("AWS::Glue::Job", "etl-1")).toBe("/glue/jobs");
    expect(consoleHrefForResource("AWS::Scheduler::Schedule", "s1")).toBe("/events/schedules");
    expect(consoleHrefForResource("AWS::Scheduler::ScheduleGroup", "ops")).toBe("/events/schedule-groups");
    expect(
      consoleHrefForResource("AWS::Pipes::Pipe", "arn:aws:pipes:us-east-1:000000000000:pipe/orders-pipe"),
    ).toBe("/events/pipes/pipe?name=orders-pipe");
    expect(consoleHrefForResource("AWS::CloudFormation::Stack", "arn:aws:cloudformation:us-east-1:000000000000:stack/child/uuid")).toContain(
      "/cloudformation/stack?id=",
    );
    expect(consoleHrefForResource("AWS::Unknown::Thing", "x")).toBeNull();
    expect(consoleHrefForResource("AWS::S3::Bucket", undefined)).toBeNull();
  });
});

describe("status, drift, and stack name parsing", () => {
  it("maps CloudFormation statuses and polling intervals", () => {
    expect(cfnStatusIndicator("CREATE_COMPLETE").type).toBe("success");
    expect(cfnStatusIndicator("DELETE_COMPLETE").type).toBe("stopped");
    expect(cfnStatusIndicator("ROLLBACK_COMPLETE").type).toBe("warning");
    expect(cfnStatusIndicator("CREATE_FAILED").type).toBe("error");
    expect(cfnStatusIndicator("UPDATE_IN_PROGRESS").type).toBe("in-progress");
    expect(isCfnInProgress("CREATE_IN_PROGRESS")).toBe(true);
    expect(isCfnInProgress("CREATE_PENDING")).toBe(true);
    expect(isCfnInProgress("CREATE_COMPLETE")).toBe(false);
    expect(pollCfn(["CREATE_COMPLETE", "UPDATE_COMPLETE"])).toBe(0);
    expect(pollCfn(["CREATE_COMPLETE", "DELETE_IN_PROGRESS"])).toBe(2000);
  });

  it("maps drift statuses and extracts stack names from ARNs", () => {
    expect(driftIndicator("IN_SYNC").type).toBe("success");
    expect(driftIndicator("DRIFTED").type).toBe("warning");
    expect(driftIndicator("MODIFIED").type).toBe("warning");
    expect(driftIndicator("DELETED").type).toBe("error");
    expect(driftIndicator("NOT_CHECKED").type).toBe("stopped");
    expect(stackNameFromId("arn:aws:cloudformation:us-east-1:000000000000:stack/demo-stack/uuid-123")).toBe("demo-stack");
    expect(stackNameFromId("demo-stack")).toBe("demo-stack");
  });
});

describe("CloudFormation validators and starter templates", () => {
  it("validates stack names and change set names", () => {
    expect(stackNameError("demo-stack-1")).toBeNull();
    expect(stackNameError("")).toMatch(/Enter/);
    expect(stackNameError("1bad")).toMatch(/alphabetic/);
    expect(stackNameError("bad_name")).toMatch(/letters, digits, and hyphens/);
    expect(changeSetNameError("update-1")).toBeNull();
  });

  it("normalizes s3:// URLs and validates template inputs", () => {
    expect(normalizeTemplateUrl("s3://my-bucket/dir/app.yaml")).toBe("https://my-bucket.s3.amazonaws.com/dir/app.yaml");
    expect(templateInputError({ source: "s3", templateBody: "", templateUrl: "s3://b/k.yaml" })).toBeNull();
    expect(templateInputError({ source: "s3", templateBody: "", templateUrl: "http://example.com/a.yaml" })).toMatch(/https/);
    expect(templateInputError({ source: "inline", templateBody: "", templateUrl: "" })).toMatch(/Provide/);
    expect(templateInputError({ source: "inline", templateBody: "Resources: {}", templateUrl: "" })).toBeNull();
  });

  it("validates stack policies, tags, and built-in sample templates", () => {
    expect(stackPolicyError("")).toBeNull();
    expect(stackPolicyError('{"Statement":[]}')).toBeNull();
    expect(stackPolicyError("{}")).toMatch(/Statement/);
    expect(stackPolicyError("not json")).toMatch(/valid JSON/);

    expect(cfnTagsError([{ key: "Env", value: "Dev" }])).toBeNull();
    expect(cfnTagsError([{ key: "aws:cfn", value: "1" }])).toMatch(/aws:/);
    expect(cfnTagsError([{ key: "k", value: "1" }, { key: "k", value: "2" }])).toMatch(/Duplicate/);

    expect(SAMPLE_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const sample of SAMPLE_TEMPLATES) {
      expect(sample.body).toContain("AWSTemplateFormatVersion");
      expect(sample.body).toContain("Resources:");
    }
  });
});
