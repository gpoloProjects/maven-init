#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { loadEnvironmentConfigs, loadFoundationConfig } from '../lib/config';
import { FoundationStack } from '../lib/foundation-stack';
import { ServiceStack } from '../lib/service-stack';

const app = new cdk.App();

const foundationConfig = loadFoundationConfig();

new FoundationStack(app, 'maven-init-foundation', {
  config: foundationConfig,
  env: {
    account: foundationConfig.aws.account || process.env.CDK_DEFAULT_ACCOUNT,
    region: foundationConfig.aws.region || process.env.CDK_DEFAULT_REGION,
  },
  description: 'maven-init shared plumbing: ECR repository + GitHub Actions OIDC deploy role',
});

// One service stack per JSON file in infra/config/ (dev.json, prod.json, ...).
// Deploy a single environment with: cdk deploy maven-init-service-<env>
for (const envConfig of loadEnvironmentConfigs()) {
  new ServiceStack(app, `maven-init-service-${envConfig.envName}`, {
    config: envConfig,
    ecrRepositoryName: foundationConfig.ecrRepositoryName,
    env: {
      account: envConfig.aws.account || process.env.CDK_DEFAULT_ACCOUNT,
      region: envConfig.aws.region || process.env.CDK_DEFAULT_REGION,
    },
    description: `maven-init ${envConfig.envName}: auto-scaling App Runner service + Mongo secret`,
  });
}
