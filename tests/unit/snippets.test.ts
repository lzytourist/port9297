import { describe, expect, it } from "vitest";
import { cliCommand, jsSnippet, pythonSnippet, shellQuote, xformName } from "@/lib/snippets";
import { recordCall, sanitize, withoutSdkDefaults } from "@/server/recorder/recorder";

describe("xformName", () => {
  it.each([
    ["ListBuckets", "list-buckets"],
    ["ListObjectsV2", "list-objects-v2"],
    ["FunctionName", "function-name"],
    ["GetBucketAcl", "get-bucket-acl"],
    ["DescribeDBInstances", "describe-db-instances"],
    ["CreateDBSnapshot", "create-db-snapshot"],
    ["ListAccessKeys", "list-access-keys"],
    ["DescribeVPCs", "describe-vpcs"],
    ["ContentMD5", "content-md5"],
    ["SSEKMSKeyId", "ssekms-key-id"],
    ["already-kebab", "already-kebab"],
  ])("%s → %s", (input, expected) => {
    expect(xformName(input)).toBe(expected);
  });

  it("makes snake_case for boto3", () => {
    expect(xformName("ListObjectsV2", "_")).toBe("list_objects_v2");
  });
});

describe("shellQuote", () => {
  it("leaves safe values alone and quotes the rest", () => {
    expect(shellQuote("my-bucket")).toBe("my-bucket");
    expect(shellQuote("folder/file.txt")).toBe("folder/file.txt");
    expect(shellQuote("hello world")).toBe("'hello world'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote('{"a":1}')).toBe(`'{"a":1}'`);
  });
});

describe("cliCommand", () => {
  it("maps S3 to s3api with kebab-case options", () => {
    expect(cliCommand("s3", "ListObjectsV2", { Bucket: "demo", Prefix: "photos/", Delimiter: "/" })).toBe(
      "aws s3api list-objects-v2 --bucket demo --prefix photos/ --delimiter /",
    );
  });

  it("uses a file for binary bodies and adds required output files", () => {
    expect(cliCommand("s3", "PutObject", { Bucket: "b", Key: "k.txt", Body: { __blob: true, bytes: 5 } })).toBe(
      "aws s3api put-object --bucket b --key k.txt --body ./file-to-upload",
    );
    expect(cliCommand("s3", "GetObject", { Bucket: "b", Key: "k.txt" })).toBe(
      "aws s3api get-object --bucket b --key k.txt downloaded-file",
    );
  });

  it("leaves out an empty body", () => {
    expect(cliCommand("s3", "PutObject", { Bucket: "b", Key: "photos/", Body: { __blob: true, bytes: 0 } })).toBe(
      "aws s3api put-object --bucket b --key photos/",
    );
  });

  it("handles Lambda zip files and payloads", () => {
    expect(
      cliCommand("lambda", "CreateFunction", {
        FunctionName: "hello",
        Runtime: "nodejs22.x",
        Code: { ZipFile: { __blob: true } },
      }),
    ).toBe("aws lambda create-function --function-name hello --runtime nodejs22.x --zip-file fileb://function.zip");
    expect(cliCommand("lambda", "Invoke", { FunctionName: "hello", Payload: { __blob: true } })).toBe(
      "aws lambda invoke --function-name hello --payload file://event.json --cli-binary-format raw-in-base64-out response.json",
    );
  });

  it("passes structures as JSON, and booleans and numbers natively", () => {
    expect(
      cliCommand("dynamodb", "PutItem", { TableName: "Movies", Item: { pk: { S: "a b" } } }),
    ).toBe(`aws dynamodb put-item --table-name Movies --item '{"pk":{"S":"a b"}}'`);
    expect(cliCommand("logs", "GetLogEvents", { limit: 50, startFromHead: true, logGroupName: "g" })).toBe(
      "aws logs get-log-events --limit 50 --start-from-head --log-group-name g",
    );
    expect(cliCommand("logs", "GetLogEvents", { startFromHead: false })).toBe(
      "aws logs get-log-events --no-start-from-head",
    );
  });
  it("handles RDS and RDS Data API commands", () => {
    expect(
      cliCommand("rds", "CreateDBInstance", {
        DBInstanceIdentifier: "mydb",
        Engine: "postgres",
        MultiAZ: false,
      }),
    ).toBe("aws rds create-db-instance --db-instance-identifier mydb --engine postgres --no-multi-az");
    expect(
      cliCommand("rds-data", "ExecuteStatement", {
        resourceArn: "arn:aws:rds:us-east-1:000000000000:cluster:c1",
        secretArn: "arn:aws:secretsmanager:us-east-1:000000000000:secret:s1",
        sql: "SELECT 1",
        includeResultMetadata: true,
      }),
    ).toBe(
      "aws rds-data execute-statement --resource-arn arn:aws:rds:us-east-1:000000000000:cluster:c1 --secret-arn arn:aws:secretsmanager:us-east-1:000000000000:secret:s1 --sql 'SELECT 1' --include-result-metadata",
    );
    expect(jsSnippet("rds-data", "ExecuteStatement", { sql: "SELECT 1" })).toContain('from "@aws-sdk/client-rds-data"');
    expect(pythonSnippet("rds-data", "ExecuteStatement", { sql: "SELECT 1" })).toContain('boto3.client("rds-data")');
  });

  it("handles CloudFormation commands", () => {
    expect(
      cliCommand("cloudformation", "CreateStack", {
        StackName: "demo",
        Capabilities: ["CAPABILITY_IAM"],
      }),
    ).toBe(`aws cloudformation create-stack --stack-name demo --capabilities '["CAPABILITY_IAM"]'`);
    expect(jsSnippet("cloudformation", "CreateStack", { StackName: "demo" })).toContain('from "@aws-sdk/client-cloudformation"');
    expect(pythonSnippet("cloudformation", "CreateStack", { StackName: "demo" })).toContain('boto3.client("cloudformation")');
  });

  it("handles ELBv2 and EC2 Auto Scaling commands", () => {
    expect(cliCommand("elbv2", "CreateLoadBalancer", { Name: "web-alb", Type: "application" })).toBe(
      "aws elbv2 create-load-balancer --name web-alb --type application",
    );
    expect(jsSnippet("elbv2", "CreateLoadBalancer", { Name: "web-alb" })).toContain(
      'from "@aws-sdk/client-elastic-load-balancing-v2"',
    );
    expect(pythonSnippet("elbv2", "CreateLoadBalancer", { Name: "web-alb" })).toContain('boto3.client("elbv2")');

    expect(
      cliCommand("autoscaling", "CreateAutoScalingGroup", { AutoScalingGroupName: "web-asg", MinSize: 1, MaxSize: 4 }),
    ).toBe("aws autoscaling create-auto-scaling-group --auto-scaling-group-name web-asg --min-size 1 --max-size 4");
    expect(jsSnippet("autoscaling", "CreateAutoScalingGroup", { AutoScalingGroupName: "web-asg" })).toContain(
      'from "@aws-sdk/client-auto-scaling"',
    );
    expect(pythonSnippet("autoscaling", "CreateAutoScalingGroup", { AutoScalingGroupName: "web-asg" })).toContain(
      'boto3.client("autoscaling")',
    );
  });

  it("handles Kinesis Data Streams and Firehose commands with base64 binary payloads", () => {
    expect(cliCommand("kinesis", "CreateStream", { StreamName: "orders", ShardCount: 2 })).toBe(
      "aws kinesis create-stream --stream-name orders --shard-count 2",
    );
    expect(jsSnippet("kinesis", "PutRecord", { StreamName: "orders", PartitionKey: "k1" })).toContain(
      'from "@aws-sdk/client-kinesis"',
    );
    expect(pythonSnippet("kinesis", "PutRecord", { StreamName: "orders", PartitionKey: "k1" })).toContain(
      'boto3.client("kinesis")',
    );

    const kEntry = recordCall({
      port: 99999,
      region: "us-east-1",
      service: "kinesis",
      operation: "PutRecord",
      input: { StreamName: "orders", PartitionKey: "k1", Data: new TextEncoder().encode("hello") },
      ok: true,
      durationMs: 5,
    });
    expect(kEntry.snippets.cli).toBe("aws kinesis put-record --stream-name orders --partition-key k1 --data aGVsbG8=");

    const fhEntry = recordCall({
      port: 99999,
      region: "us-east-1",
      service: "firehose",
      operation: "PutRecord",
      input: { DeliveryStreamName: "logs-to-s3", Record: { Data: new TextEncoder().encode("hi\n") } },
      ok: true,
      durationMs: 5,
    });
    expect(fhEntry.snippets.cli).toBe(`aws firehose put-record --delivery-stream-name logs-to-s3 --record '{"Data":"aGkK"}'`);
    expect(fhEntry.snippets.javascript).toContain('from "@aws-sdk/client-firehose"');
    expect(fhEntry.snippets.python).toContain('boto3.client("firehose")');
  });

  it("handles Amazon ECR and Amazon ECS commands", () => {
    expect(cliCommand("ecr", "CreateRepository", { repositoryName: "web/api" })).toBe(
      "aws ecr create-repository --repository-name web/api",
    );
    expect(jsSnippet("ecr", "CreateRepository", { repositoryName: "web/api" })).toContain('from "@aws-sdk/client-ecr"');
    expect(pythonSnippet("ecr", "CreateRepository", { repositoryName: "web/api" })).toContain('boto3.client("ecr")');

    expect(cliCommand("ecs", "CreateCluster", { clusterName: "prod-cluster" })).toBe(
      "aws ecs create-cluster --cluster-name prod-cluster",
    );
    expect(jsSnippet("ecs", "CreateCluster", { clusterName: "prod-cluster" })).toContain('from "@aws-sdk/client-ecs"');
    expect(pythonSnippet("ecs", "CreateCluster", { clusterName: "prod-cluster" })).toContain('boto3.client("ecs")');
  });

  it("handles Route 53 commands", () => {
    expect(cliCommand("route53", "ListHostedZones", {})).toBe("aws route53 list-hosted-zones");
    expect(jsSnippet("route53", "CreateHostedZone", { Name: "example.com." })).toContain(
      'from "@aws-sdk/client-route-53"',
    );
    expect(pythonSnippet("route53", "CreateHostedZone", { Name: "example.com." })).toContain('boto3.client("route53")');
  });
});

describe("SDK snippets", () => {
  it("writes JavaScript v3 code", () => {
    expect(jsSnippet("s3", "CreateBucket", { Bucket: "demo" })).toBe(
      [
        'import { S3Client, CreateBucketCommand } from "@aws-sdk/client-s3";',
        "",
        "const client = new S3Client({});",
        "const response = await client.send(new CreateBucketCommand({",
        '  Bucket: "demo",',
        "}));",
      ].join("\n"),
    );
  });

  it("handles ACM and CloudFront commands including file blobs and outfile", () => {
    expect(
      cliCommand("acm", "ImportCertificate", {
        Certificate: { __blob: true },
        PrivateKey: { __blob: true },
      }),
    ).toBe("aws acm import-certificate --certificate fileb://certificate.pem --private-key fileb://private-key.pem");
    expect(cliCommand("cloudfront", "GetFunction", { Name: "add-hdr", Stage: "LIVE" })).toBe(
      "aws cloudfront get-function --name add-hdr --stage LIVE function.js",
    );
    expect(
      cliCommand("cloudfront", "CreateFunction", {
        Name: "add-hdr",
        FunctionCode: { __blob: true },
      }),
    ).toBe("aws cloudfront create-function --name add-hdr --function-code fileb://function.js");
    expect(jsSnippet("acm", "RequestCertificate", { DomainName: "cdn.example.com" })).toContain(
      'from "@aws-sdk/client-acm"',
    );
    expect(pythonSnippet("cloudfront", "ListDistributions", {})).toContain('boto3.client("cloudfront")');
  });

  it("handles Cognito User Pools and Identity Pools commands", () => {
    expect(cliCommand("cognito-idp", "CreateUserPool", { PoolName: "app-users" })).toBe(
      "aws cognito-idp create-user-pool --pool-name app-users",
    );
    expect(jsSnippet("cognito-idp", "CreateUserPool", { PoolName: "app-users" })).toContain(
      'from "@aws-sdk/client-cognito-identity-provider"',
    );
    expect(pythonSnippet("cognito-idp", "CreateUserPool", { PoolName: "app-users" })).toContain(
      'boto3.client("cognito-idp")',
    );
    expect(cliCommand("cognito-identity", "CreateIdentityPool", { IdentityPoolName: "app_id_pool" })).toBe(
      "aws cognito-identity create-identity-pool --identity-pool-name app_id_pool",
    );
    expect(jsSnippet("cognito-identity", "CreateIdentityPool", { IdentityPoolName: "app_id_pool" })).toContain(
      'from "@aws-sdk/client-cognito-identity"',
    );
    expect(pythonSnippet("cognito-identity", "CreateIdentityPool", { IdentityPoolName: "app_id_pool" })).toContain(
      'boto3.client("cognito-identity")',
    );
  });

  it("handles ElastiCache commands", () => {
    expect(
      cliCommand("elasticache", "CreateReplicationGroup", {
        ReplicationGroupId: "app-valkey",
        Engine: "valkey",
      }),
    ).toBe("aws elasticache create-replication-group --replication-group-id app-valkey --engine valkey");
    expect(jsSnippet("elasticache", "CreateReplicationGroup", { ReplicationGroupId: "app-valkey" })).toContain(
      'from "@aws-sdk/client-elasticache"',
    );
    expect(pythonSnippet("elasticache", "DescribeReplicationGroups", {})).toContain('boto3.client("elasticache")');
  });

  it("handles CloudTrail and AWS Config commands (configservice CLI vs config boto3)", () => {
    expect(cliCommand("cloudtrail", "CreateTrail", { Name: "org-trail", S3BucketName: "audit-bkt" })).toBe(
      "aws cloudtrail create-trail --name org-trail --s3-bucket-name audit-bkt",
    );
    expect(jsSnippet("cloudtrail", "LookupEvents", { MaxResults: 10 })).toContain('from "@aws-sdk/client-cloudtrail"');
    expect(pythonSnippet("cloudtrail", "DescribeTrails", {})).toContain('boto3.client("cloudtrail")');

    expect(cliCommand("configservice", "StartConfigurationRecorder", { ConfigurationRecorderName: "default" })).toBe(
      "aws configservice start-configuration-recorder --configuration-recorder-name default",
    );
    expect(jsSnippet("configservice", "DescribeConfigRules", {})).toContain('from "@aws-sdk/client-config-service"');
    expect(pythonSnippet("configservice", "DescribeConfigRules", {})).toContain('boto3.client("config")');
  });

  it("handles SES v2 commands", () => {
    expect(cliCommand("sesv2", "CreateEmailIdentity", { EmailIdentity: "mail.example.com" })).toBe(
      "aws sesv2 create-email-identity --email-identity mail.example.com",
    );
    expect(jsSnippet("sesv2", "SendEmail", { FromEmailAddress: "a@example.com" })).toContain(
      'from "@aws-sdk/client-sesv2"',
    );
    expect(pythonSnippet("sesv2", "TestRenderEmailTemplate", { TemplateName: "welcome" })).toContain(
      'boto3.client("sesv2")',
    );
  });

  it("handles Athena and Glue commands", () => {
    expect(cliCommand("athena", "StartQueryExecution", { QueryString: "SELECT 1", WorkGroup: "primary" })).toBe(
      "aws athena start-query-execution --query-string 'SELECT 1' --work-group primary",
    );
    expect(jsSnippet("athena", "GetQueryResults", { QueryExecutionId: "q1" })).toContain(
      'from "@aws-sdk/client-athena"',
    );
    expect(pythonSnippet("athena", "ListWorkGroups", {})).toContain('boto3.client("athena")');

    expect(cliCommand("glue", "GetTables", { DatabaseName: "sample_lake" })).toBe(
      "aws glue get-tables --database-name sample_lake",
    );
    expect(jsSnippet("glue", "CreateTable", { DatabaseName: "sample_lake" })).toContain(
      'from "@aws-sdk/client-glue"',
    );
    expect(pythonSnippet("glue", "StartCrawler", { Name: "c1" })).toContain('boto3.client("glue")');
  });

  it("handles EventBridge Scheduler and Pipes commands", () => {
    expect(cliCommand("scheduler", "CreateSchedule", { Name: "s1", GroupName: "default" })).toBe(
      "aws scheduler create-schedule --name s1 --group-name default",
    );
    expect(jsSnippet("scheduler", "ListSchedules", {})).toContain('from "@aws-sdk/client-scheduler"');
    expect(pythonSnippet("scheduler", "ListScheduleGroups", {})).toContain('boto3.client("scheduler")');

    expect(cliCommand("pipes", "DescribePipe", { Name: "p1" })).toBe("aws pipes describe-pipe --name p1");
    expect(jsSnippet("pipes", "CreatePipe", { Name: "p1" })).toContain('from "@aws-sdk/client-pipes"');
    expect(pythonSnippet("pipes", "ListPipes", {})).toContain('boto3.client("pipes")');
  });

  it("writes boto3 code", () => {
    expect(pythonSnippet("s3", "ListObjectsV2", { Bucket: "demo", MaxKeys: 10 })).toBe(
      [
        "import boto3",
        "",
        'client = boto3.client("s3")',
        "response = client.list_objects_v2(",
        '    Bucket="demo",',
        "    MaxKeys=10,",
        ")",
      ].join("\n"),
    );
    expect(pythonSnippet("s3", "ListBuckets", {})).toContain("client.list_buckets()");
  });
});

describe("sanitize", () => {
  it("masks secrets and replaces bytes", () => {
    expect(
      sanitize({
        AccessKey: { AccessKeyId: "AKIA", SecretAccessKey: "shh" },
        Password: "pw",
        MasterUserPassword: "super-secret-db-password",
        Body: new Uint8Array(3),
        $metadata: { httpStatusCode: 200 },
        When: new Date("2026-01-01T00:00:00Z"),
      }),
    ).toEqual({
      AccessKey: { AccessKeyId: "AKIA", SecretAccessKey: "********" },
      Password: "********",
      MasterUserPassword: "********",
      Body: { __blob: true, bytes: 3 },
      When: "2026-01-01T00:00:00.000Z",
    });
  });
});

describe("sanitize for DynamoDB", () => {
  it("writes binary attribute values as base64, like the CLI", () => {
    expect(sanitize({ Item: { bin: { B: new TextEncoder().encode("hello") } } }, 0, { binaryAsBase64: true })).toEqual({
      Item: { bin: { B: "aGVsbG8=" } },
    });
  });
});

describe("withoutSdkDefaults", () => {
  it("drops checksum settings the S3 client adds by itself", () => {
    expect(withoutSdkDefaults("s3", { Bucket: "b", ChecksumAlgorithm: "CRC32", ChecksumMode: "ENABLED" })).toEqual({
      Bucket: "b",
    });
    expect(withoutSdkDefaults("s3", { Bucket: "b", ChecksumAlgorithm: "SHA256" })).toEqual({
      Bucket: "b",
      ChecksumAlgorithm: "SHA256",
    });
  });
});
