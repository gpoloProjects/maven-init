import * as fs from 'fs';
import * as path from 'path';

/**
 * All tunable knobs live in JSON files under infra/config/.
 * To change the infrastructure (scaling limits, instance size, env vars,
 * Mongo endpoint, ...) edit the JSON and run `cdk diff` / `cdk deploy`.
 * This is the file an AI operator should edit — not the stack code.
 */

export interface AutoScalingConfig {
  /** Instances kept warm at all times. 1 = leanest (pay memory-only when idle). */
  minInstances: number;
  /** Hard ceiling on instances. Raise as your user base grows. */
  maxInstances: number;
  /** Concurrent requests per instance before App Runner adds another one. */
  maxConcurrency: number;
}

export interface ServiceConfig {
  /** e.g. "0.25 vCPU", "0.5 vCPU", "1 vCPU", "2 vCPU", "4 vCPU" */
  cpu: string;
  /** e.g. "0.5 GB", "1 GB", "2 GB", ... (must be valid for the chosen cpu) */
  memory: string;
  /** Port the Spring Boot app listens on. */
  port: number;
  /** ECR image tag this environment tracks (CI pushes to this tag). */
  imageTag: string;
  /** When true, pushing a new image to `imageTag` redeploys automatically. */
  autoDeployOnImagePush: boolean;
  /** HTTP path App Runner probes for instance health. */
  healthCheckPath: string;
  autoScaling: AutoScalingConfig;
}

export interface AppConfig {
  springProfile: string;
  /** MongoDB Atlas SRV host, e.g. "cluster0.abc123.mongodb.net" (no scheme, no creds). */
  mongoEndpoint: string;
  mongoDbName: string;
  /** Any additional plain (non-secret) environment variables for the container. */
  extraEnvironment: Record<string, string>;
}

export interface EnvironmentConfig {
  envName: string;
  aws: {
    /** Empty string = use CDK_DEFAULT_ACCOUNT (whatever credentials are active). */
    account: string;
    region: string;
  };
  service: ServiceConfig;
  app: AppConfig;
}

export interface FoundationConfig {
  aws: { account: string; region: string };
  ecrRepositoryName: string;
  github: {
    owner: string;
    repo: string;
    /**
     * Set to false if your AWS account already has the GitHub OIDC provider
     * (arn:aws:iam::<account>:oidc-provider/token.actions.githubusercontent.com).
     */
    createOidcProvider: boolean;
  };
}

const CONFIG_DIR = path.join(__dirname, '..', 'config');

export function loadEnvironmentConfigs(): EnvironmentConfig[] {
  return fs
    .readdirSync(CONFIG_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'foundation.json')
    .map((f) => {
      const cfg = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8')) as EnvironmentConfig;
      validateEnvironmentConfig(cfg, f);
      return cfg;
    });
}

export function loadFoundationConfig(): FoundationConfig {
  return JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'foundation.json'), 'utf8')) as FoundationConfig;
}

function validateEnvironmentConfig(cfg: EnvironmentConfig, file: string): void {
  const problems: string[] = [];
  if (!cfg.envName) problems.push('envName is required');
  const scaling = cfg.service?.autoScaling;
  if (!scaling || scaling.minInstances < 1) problems.push('service.autoScaling.minInstances must be >= 1');
  if (scaling && scaling.maxInstances < scaling.minInstances)
    problems.push('service.autoScaling.maxInstances must be >= minInstances');
  if (scaling && (scaling.maxConcurrency < 1 || scaling.maxConcurrency > 200))
    problems.push('service.autoScaling.maxConcurrency must be between 1 and 200');
  if (!cfg.app?.mongoEndpoint) problems.push('app.mongoEndpoint is required');
  if (problems.length > 0) {
    throw new Error(`Invalid config ${file}:\n - ${problems.join('\n - ')}`);
  }
}
