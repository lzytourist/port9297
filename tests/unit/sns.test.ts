import { describe, expect, it } from "vitest";
import {
  basicTopicPolicy,
  defaultDelivery,
  defaultSubscriptionForm,
  defaultTopicForm,
  deliveryError,
  deliveryFrom,
  deliveryPolicy,
  endpointError,
  parseBasicTopicPolicy,
  parseConfirmationUrl,
  publishError,
  subscriptionAttributes,
  subscriptionFormError,
  topicAttributes,
  topicFormError,
  topicFormFrom,
  topicNameError,
  type TopicForm,
} from "@/lib/sns";

const ARN = "arn:aws:sns:us-east-1:000000000000:orders";
const form = (patch: Partial<TopicForm> = {}): TopicForm => ({ ...defaultTopicForm(), name: "orders", ...patch });

describe("topic names", () => {
  it("checks characters and the .fifo suffix", () => {
    expect(topicNameError("orders", "standard")).toBeNull();
    expect(topicNameError("orders.fifo", "fifo")).toBeNull();
    expect(topicNameError("orders", "fifo")).toMatch(/end with .fifo/);
    expect(topicNameError("orders.fifo", "standard")).toMatch(/Only FIFO/);
    expect(topicNameError("my topic", "standard")).toMatch(/letters, numbers/);
    expect(topicNameError("", "standard")).toMatch(/Enter/);
    expect(topicNameError("a".repeat(257), "standard")).toMatch(/256/);
  });
});

describe("topic access policy", () => {
  it("makes only the owner statement by default", () => {
    const doc = JSON.parse(basicTopicPolicy(form(), ARN));
    expect(doc.Statement).toHaveLength(1);
    expect(doc.Statement[0].Sid).toBe("__default_statement_ID");
    expect(doc.Statement[0].Condition.StringEquals["AWS:SourceOwner"]).toBe("000000000000");
  });
  it("adds publisher and subscriber statements, and parses them back", () => {
    const choices = { publish: { who: "specified" as const, principals: "111122223333, 444455556666" }, subscribe: { who: "endpoints" as const, principals: "", endpoints: "*@example.com" } };
    const policy = basicTopicPolicy(choices, ARN);
    const doc = JSON.parse(policy);
    expect(doc.Statement[1]).toMatchObject({ Sid: "__console_pub_0", Action: "SNS:Publish", Principal: { AWS: ["111122223333", "444455556666"] } });
    expect(doc.Statement[2].Condition.StringLike["SNS:Endpoint"]).toEqual(["*@example.com"]);
    expect(parseBasicTopicPolicy(policy, ARN)).toEqual({ ...choices, publish: { who: "specified", principals: "111122223333, 444455556666" } });
    expect(parseBasicTopicPolicy(basicTopicPolicy({ publish: { who: "everyone", principals: "" }, subscribe: form().subscribe }, ARN), ARN)?.publish.who).toBe("everyone");
  });
  it("treats any other policy as advanced", () => {
    expect(parseBasicTopicPolicy('{"Statement":[{"Sid":"custom"}]}', ARN)).toBeNull();
    expect(parseBasicTopicPolicy("not json", ARN)).toBeNull();
  });
});

describe("delivery policy", () => {
  it("round-trips and checks limits", () => {
    const d = { ...defaultDelivery(), retries: "5", noDelayRetries: "1", backoff: "exponential" as const, maxReceiveRate: "10" };
    expect(deliveryFrom(deliveryPolicy(d))).toEqual(d);
    expect(deliveryError(d)).toBeNull();
    expect(deliveryError({ ...d, retries: "101" })).toMatch(/100/);
    expect(deliveryError({ ...d, retries: "1", noDelayRetries: "1", minDelayRetries: "1" })).toMatch(/add up/);
    expect(deliveryError({ ...d, minDelay: "30", maxDelay: "20" })).toMatch(/minimum delay/);
    expect(deliveryError({ ...d, maxDelay: "4000" })).toMatch(/3,600/);
  });
});

describe("topic form", () => {
  it("validates the sections", () => {
    expect(topicFormError(form(), true)).toBeNull();
    expect(topicFormError(form({ policyMode: "advanced", policyJson: "{" }), true)).toMatch(/JSON/);
    expect(topicFormError(form({ publish: { who: "specified", principals: "" } }), true)).toMatch(/publish/);
    expect(topicFormError(form({ logging: { protocols: ["SQS"], sampleRate: "", successRole: "", failureRole: "" } }), true)).toMatch(/IAM role/);
    expect(topicFormError(form({ type: "fifo", name: "o.fifo", archive: { enabled: true, days: "400" } }), true)).toMatch(/365/);
    expect(topicFormError(form({ tags: [{ key: "a", value: "" }, { key: "a", value: "" }] }), true)).toMatch(/once/);
  });
  it("leaves defaults out on create", () => {
    const a = topicAttributes(form(), ARN, true);
    expect(Object.keys(a)).toEqual(["Policy"]);
  });
  it("sets FIFO, encryption, logging and tracing on create", () => {
    const role = "arn:aws:iam::000000000000:role/sns-logs";
    const a = topicAttributes(
      form({ type: "fifo", name: "o.fifo", contentBasedDeduplication: true, encryption: true, logging: { protocols: ["SQS"], sampleRate: "50", successRole: role, failureRole: role }, tracing: true, archive: { enabled: true, days: "7" } }),
      ARN,
      true,
    );
    expect(a).toMatchObject({
      FifoTopic: "true",
      ContentBasedDeduplication: "true",
      KmsMasterKeyId: "alias/aws/sns",
      SQSSuccessFeedbackRoleArn: role,
      SQSFailureFeedbackRoleArn: role,
      SQSSuccessFeedbackSampleRate: "50",
      TracingConfig: "Active",
      ArchivePolicy: '{"MessageRetentionPeriod":"7"}',
    });
    expect(a.LambdaSuccessFeedbackRoleArn).toBeUndefined();
  });
  it("clears turned-off settings on edit, and round-trips", () => {
    const a = topicAttributes(form(), ARN, false);
    expect(a).toMatchObject({ KmsMasterKeyId: "", DeliveryPolicy: "", SQSSuccessFeedbackRoleArn: "", TracingConfig: "PassThrough", DisplayName: "" });
    const role = "arn:aws:iam::000000000000:role/r";
    const f = form({ displayName: "Orders", encryption: true, kmsKey: "alias/mine", tracing: true, delivery: { ...defaultDelivery(), retries: "6" }, logging: { protocols: ["Lambda", "HTTP"], sampleRate: "10", successRole: role, failureRole: role }, tags: [{ key: "env", value: "dev" }] });
    const attrs: Record<string, string> = { ...topicAttributes(f, ARN, true), TopicArn: ARN };
    const back = topicFormFrom("orders", attrs, f.tags);
    expect({ ...back, policyJson: "" }).toEqual(f);
    expect(JSON.parse(back.policyJson)).toEqual(JSON.parse(attrs.Policy));
  });
});

describe("subscriptions", () => {
  it("checks endpoints by protocol", () => {
    expect(endpointError("sqs", "arn:aws:sqs:us-east-1:000000000000:q")).toBeNull();
    expect(endpointError("lambda", "arn:aws:sqs:us-east-1:000000000000:q")).toMatch(/Lambda/);
    expect(endpointError("email", "a@example.com")).toBeNull();
    expect(endpointError("http", "https://x")).toMatch(/http:\/\//);
    expect(endpointError("sms", "+12065550100")).toBeNull();
    expect(endpointError("sms", "phone")).toMatch(/E.164/);
  });
  it("limits FIFO topics to FIFO queues", () => {
    const f = { ...defaultSubscriptionForm(`${ARN}.fifo`), endpoint: "arn:aws:sqs:us-east-1:000000000000:q" };
    expect(subscriptionFormError(f, true)).toMatch(/FIFO queues/);
    expect(subscriptionFormError({ ...f, protocol: "email", endpoint: "a@b.co" }, true)).toMatch(/only to Amazon SQS/);
    expect(subscriptionFormError({ ...f, endpoint: "arn:aws:sqs:us-east-1:000000000000:q.fifo" }, true)).toBeNull();
  });
  it("checks the filter policy and dead-letter queue", () => {
    const f = { ...defaultSubscriptionForm(ARN), endpoint: "arn:aws:sqs:us-east-1:000000000000:q" };
    expect(subscriptionFormError({ ...f, filter: { enabled: true, scope: "MessageAttributes", json: "[]" } }, true)).toMatch(/JSON object/);
    expect(subscriptionFormError({ ...f, dlq: { enabled: true, arn: "arn:aws:sqs:us-east-1:000000000000:d.fifo" } }, true)).toMatch(/standard queue/);
  });
  it("builds attributes for create and edit", () => {
    const f = { ...defaultSubscriptionForm(ARN), endpoint: "arn:aws:sqs:us-east-1:000000000000:q", rawDelivery: true, filter: { enabled: true, scope: "MessageBody" as const, json: '{"a":["b"]}' } };
    expect(subscriptionAttributes(f, true)).toEqual({ RawMessageDelivery: "true", FilterPolicyScope: "MessageBody", FilterPolicy: '{"a":["b"]}' });
    expect(subscriptionAttributes({ ...defaultSubscriptionForm(ARN), protocol: "lambda" }, false)).toEqual({ FilterPolicy: "", RedrivePolicy: "" });
  });
  it("reads a confirmation URL", () => {
    expect(parseConfirmationUrl(`https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${ARN}&Token=abc`)).toEqual({ topicArn: ARN, token: "abc" });
    expect(parseConfirmationUrl("https://example.com/?Token=abc")).toBeNull();
    expect(parseConfirmationUrl("nope")).toBeNull();
  });
});

describe("publish", () => {
  const std = { type: "standard" as const, contentBasedDeduplication: false };
  const base = { subject: "", groupId: "", deduplicationId: "", bodyMode: "identical" as const, body: "hi", attributes: [] };
  it("checks the body and subject", () => {
    expect(publishError(base, std)).toBeNull();
    expect(publishError({ ...base, body: "" }, std)).toMatch(/body/);
    expect(publishError({ ...base, subject: "a\nb" }, std)).toMatch(/line breaks/);
    expect(publishError({ ...base, bodyMode: "custom", body: '{"sqs":"x"}' }, std)).toMatch(/default/);
    expect(publishError({ ...base, bodyMode: "custom", body: '{"default":"x","sqs":"y"}' }, std)).toBeNull();
  });
  it("needs group and deduplication IDs for FIFO", () => {
    expect(publishError(base, { type: "fifo", contentBasedDeduplication: false })).toMatch(/group ID/);
    expect(publishError({ ...base, groupId: "g" }, { type: "fifo", contentBasedDeduplication: false })).toMatch(/deduplication/);
    expect(publishError({ ...base, groupId: "g" }, { type: "fifo", contentBasedDeduplication: true })).toBeNull();
  });
  it("checks attributes", () => {
    expect(publishError({ ...base, attributes: [{ name: "n", type: "Number", value: "x" }] }, std)).toMatch(/number/);
    expect(publishError({ ...base, attributes: [{ name: "n", type: "String.Array", value: "a" }] }, std)).toMatch(/JSON array/);
    expect(publishError({ ...base, attributes: [{ name: "n", type: "String.Array", value: '["a"]' }] }, std)).toBeNull();
  });
});
