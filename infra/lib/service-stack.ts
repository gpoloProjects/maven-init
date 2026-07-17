import * as cdk from 'aws-cdk-lib';
import * as apprunner from 'aws-cdk-lib/aws-apprunner';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { EnvironmentConfig } from './config';

export interface ServiceStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  ecrRepositoryName: string;
}

/**
 * One App Runner service per environment.
 *
 * Why App Runner: it autoscales on request concurrency between
 * minInstances and maxInstances with zero cluster/load-balancer management,
 * and when idle you pay only for the memory of the provisioned instances
 * (~$2-3/month at 0.5 GB) — ideal for "lean now, scales later".
 *
 * MongoDB credentials flow: Secrets Manager secret -> injected as the
 * MONGO_CREDS_JSON env var -> docker-entrypoint.sh writes it to the
 * /mnt/mongo/write-creds.json file that MongoConfig.java already reads.
 */
export class ServiceStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ServiceStackProps) {
    super(scope, id, props);
    const cfg = props.config;
    const serviceName = `maven-init-${cfg.envName}`;

    const repository = ecr.Repository.fromRepositoryName(this, 'AppRepository', props.ecrRepositoryName);

    // Placeholder secret; set the real Atlas credentials once with
    // scripts/set-mongo-secret.sh (never committed to git).
    const mongoSecret = new secretsmanager.Secret(this, 'MongoWriteCreds', {
      secretName: `maven-init/${cfg.envName}/mongo-write-creds`,
      description: `MongoDB Atlas credentials for maven-init ${cfg.envName} ({"username":...,"password":...})`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'CHANGE_ME' }),
        generateStringKey: 'password',
        excludeCharacters: '"@/\\',
      },
    });

    // Role App Runner's build plane uses to pull the image from ECR.
    const accessRole = new iam.Role(this, 'EcrAccessRole', {
      assumedBy: new iam.ServicePrincipal('build.apprunner.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSAppRunnerServicePolicyForECRAccess'),
      ],
    });

    // Role the running instances use — only needs to read the Mongo secret.
    const instanceRole = new iam.Role(this, 'InstanceRole', {
      assumedBy: new iam.ServicePrincipal('tasks.apprunner.amazonaws.com'),
    });
    mongoSecret.grantRead(instanceRole);

    const autoScaling = new apprunner.CfnAutoScalingConfiguration(this, 'AutoScaling', {
      autoScalingConfigurationName: serviceName,
      minSize: cfg.service.autoScaling.minInstances,
      maxSize: cfg.service.autoScaling.maxInstances,
      maxConcurrency: cfg.service.autoScaling.maxConcurrency,
    });

    const environment: Record<string, string> = {
      SPRING_PROFILES_ACTIVE: cfg.app.springProfile,
      MONGO_ENDPOINT: cfg.app.mongoEndpoint,
      MONGO_DB_NAME: cfg.app.mongoDbName,
      MONGO_WRITE_CREDS: '/mnt/mongo/write-creds.json',
      ...cfg.app.extraEnvironment,
    };

    const service = new apprunner.CfnService(this, 'Service', {
      serviceName,
      sourceConfiguration: {
        // With auto-deployments on, CI only has to push a new image to the
        // tracked tag (e.g. :prod) and App Runner rolls it out on its own.
        autoDeploymentsEnabled: cfg.service.autoDeployOnImagePush,
        authenticationConfiguration: { accessRoleArn: accessRole.roleArn },
        imageRepository: {
          imageRepositoryType: 'ECR',
          imageIdentifier: `${repository.repositoryUri}:${cfg.service.imageTag}`,
          imageConfiguration: {
            port: String(cfg.service.port),
            runtimeEnvironmentVariables: Object.entries(environment).map(([name, value]) => ({ name, value })),
            runtimeEnvironmentSecrets: [{ name: 'MONGO_CREDS_JSON', value: mongoSecret.secretArn }],
          },
        },
      },
      instanceConfiguration: {
        cpu: cfg.service.cpu,
        memory: cfg.service.memory,
        instanceRoleArn: instanceRole.roleArn,
      },
      autoScalingConfigurationArn: autoScaling.attrAutoScalingConfigurationArn,
      healthCheckConfiguration: {
        protocol: 'HTTP',
        path: cfg.service.healthCheckPath,
        interval: 10,
        timeout: 5,
        healthyThreshold: 1,
        unhealthyThreshold: 5,
      },
    });

    new cdk.CfnOutput(this, 'ServiceUrl', {
      value: `https://${service.attrServiceUrl}`,
      description: 'Public HTTPS endpoint of the App Runner service (point Cloudflare CNAME here)',
    });
    new cdk.CfnOutput(this, 'MongoSecretName', { value: mongoSecret.secretName });
  }
}
