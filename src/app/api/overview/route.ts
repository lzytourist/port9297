import { route, targetOf } from "@/server/http";
import { countTables } from "@/server/services/dynamodb";
import { listRoles, listUsers } from "@/server/services/iam";
import { listFunctions } from "@/server/services/lambda";
import { listQueues, listTopics } from "@/server/services/lambda-extras";
import { listLogGroups } from "@/server/services/logs";
import { listBuckets } from "@/server/services/s3";
import { listSecrets } from "@/server/services/secrets";
import { listParameters } from "@/server/services/ssm";
import { listRules } from "@/server/services/events";
import { listApis } from "@/server/services/apigw";
import { listStateMachines } from "@/server/services/sfn";
import { countCustomerKeys } from "@/server/services/kms";
import { countInstances } from "@/server/services/ec2";
import { countLoadBalancers } from "@/server/services/elb";
import { countAutoScalingGroups } from "@/server/services/autoscaling";
import { countDbInstances } from "@/server/services/rds";
import { countActiveStacks } from "@/server/services/cloudformation";
import { countDataStreams } from "@/server/services/kinesis";
import { countFirehoseStreams } from "@/server/services/firehose";
import { countRepositories } from "@/server/services/ecr";
import { countClusters } from "@/server/services/ecs";
import { countHostedZones } from "@/server/services/route53";
import { countDistributions } from "@/server/services/cloudfront";
import { countCertificates } from "@/server/services/acm";
import { countIdentityPools, countUserPools } from "@/server/services/cognito";
import { countCaches } from "@/server/services/elasticache";
import { countTrails } from "@/server/services/cloudtrail";
import { countConfigRules } from "@/server/services/aws-config";
import { countIdentities } from "@/server/services/ses";
import { countWorkGroups } from "@/server/services/athena";
import { countGlueTables } from "@/server/services/glue";
import { countPipes, countSchedules } from "@/server/services/scheduler-pipes";

/** Counts resources in each service. A service that fails shows as null instead of failing the page. */
export const GET = route(async (request) => {
  const t = targetOf(request);
  const count = (p: Promise<{ length: number } | number>) =>
    p.then((v) => (typeof v === "number" ? v : v.length)).catch(() => null);
  const [buckets, functions, tables, dbInstances, caches, users, roles, logGroups, queues, topics, secrets, parameters, rules, apis, stateMachines, keys, instances, loadBalancers, autoScalingGroups, ecsClusters, ecrRepositories, hostedZones, distributions, certificates, userPools, identityPools, dataStreams, firehoseStreams, stacks, trails, configRules, emailIdentities, athenaWorkgroups, glueTables, schedules, pipes] = await Promise.all([
    count(listBuckets(t)),
    count(listFunctions(t)),
    count(countTables(t)),
    count(countDbInstances(t)),
    count(countCaches(t)),
    count(listUsers(t)),
    count(listRoles(t)),
    count(listLogGroups(t)),
    count(listQueues(t)),
    count(listTopics(t)),
    count(listSecrets(t, false)),
    count(listParameters(t)),
    count(listRules(t, "default")),
    count(listApis(t)),
    count(listStateMachines(t)),
    count(countCustomerKeys(t)),
    count(countInstances(t)),
    count(countLoadBalancers(t)),
    count(countAutoScalingGroups(t)),
    count(countClusters(t)),
    count(countRepositories(t)),
    count(countHostedZones(t)),
    count(countDistributions(t)),
    count(countCertificates(t)),
    count(countUserPools(t)),
    count(countIdentityPools(t)),
    count(countDataStreams(t)),
    count(countFirehoseStreams(t)),
    count(countActiveStacks(t)),
    count(countTrails(t)),
    count(countConfigRules(t)),
    count(countIdentities(t)),
    count(countWorkGroups(t)),
    count(countGlueTables(t)),
    count(countSchedules(t)),
    count(countPipes(t)),
  ]);
  return Response.json({ buckets, functions, tables, dbInstances, caches, users, roles, logGroups, queues, topics, secrets, parameters, rules, apis, stateMachines, keys, instances, loadBalancers, autoScalingGroups, ecsClusters, ecrRepositories, hostedZones, distributions, certificates, userPools, identityPools, dataStreams, firehoseStreams, stacks, trails, configRules, emailIdentities, athenaWorkgroups, glueTables, schedules, pipes });
});
