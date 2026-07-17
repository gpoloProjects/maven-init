import * as cdk from 'aws-cdk-lib';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { FoundationConfig } from './config';

export interface FoundationStackProps extends cdk.StackProps {
  config: FoundationConfig;
}

/**
 * One-time, environment-agnostic plumbing:
 *  - ECR repository that holds the app's container images
 *  - GitHub OIDC identity provider + deploy role so GitHub Actions can
 *    push images and run `cdk deploy` WITHOUT any long-lived AWS keys.
 */
export class FoundationStack extends cdk.Stack {
  public readonly repository: ecr.Repository;

  constructor(scope: Construct, id: string, props: FoundationStackProps) {
    super(scope, id, props);
    const cfg = props.config;

    this.repository = new ecr.Repository(this, 'AppRepository', {
      repositoryName: cfg.ecrRepositoryName,
      imageScanOnPush: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          description: 'Keep only the most recent 20 images to control storage cost',
          maxImageCount: 20,
        },
      ],
    });

    // GitHub Actions authenticates via OIDC federation — no stored secrets.
    const oidcProvider = cfg.github.createOidcProvider
      ? new iam.OpenIdConnectProvider(this, 'GithubOidcProvider', {
          url: 'https://token.actions.githubusercontent.com',
          clientIds: ['sts.amazonaws.com'],
        })
      : iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
          this,
          'GithubOidcProvider',
          `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`,
        );

    const deployRole = new iam.Role(this, 'GithubDeployRole', {
      roleName: `${cfg.ecrRepositoryName}-github-deploy`,
      description: 'Assumed by GitHub Actions to push images and deploy CDK stacks',
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(oidcProvider.openIdConnectProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        },
        StringLike: {
          'token.actions.githubusercontent.com:sub': `repo:${cfg.github.owner}/${cfg.github.repo}:*`,
        },
      }),
    });

    // Push/pull images to the app repository only.
    this.repository.grantPullPush(deployRole);
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ecr:GetAuthorizationToken'],
        resources: ['*'],
      }),
    );

    // CDK deployments work by assuming the roles created by `cdk bootstrap`;
    // granting sts:AssumeRole on cdk-* is the standard CI pattern.
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-*`],
      }),
    );

    new cdk.CfnOutput(this, 'EcrRepositoryUri', { value: this.repository.repositoryUri });
    new cdk.CfnOutput(this, 'GithubDeployRoleArn', { value: deployRole.roleArn });
  }
}
