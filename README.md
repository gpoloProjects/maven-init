# Maven-Init Project

This project demonstrates how to set up a Spring Boot application with MongoDB, embedded MongoDB for testing, and Bruno for API testing.

## Deployment & Infrastructure (DevOps as Code)

All infrastructure is code — no console clicking. An AI assistant (or you) edits config files and applies them:

- **[`infra/`](infra/README.md)** — AWS CDK app. Runs the service on App Runner: auto-scales with traffic, costs ~$2–3/month when idle. Edit `infra/config/<env>.json`, run `cdk deploy`.
- **[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)** — CI/CD. Push to `main` → tests run → image built and pushed to ECR → prod redeploys automatically (OIDC auth, no stored AWS keys).
- **[`cloudflare/`](cloudflare/README.md)** — DNS/TLS/security managed declaratively via the Cloudflare API. Edit `cloudflare/config/zone.json`, run `node cloudflare/apply.mjs`.
- **[`Dockerfile`](Dockerfile)** — container build; MongoDB Atlas credentials are injected from AWS Secrets Manager at runtime (see `scripts/set-mongo-secret.sh`).

Start with the one-time setup guide in [`infra/README.md`](infra/README.md).

## Getting Started

### Prerequisites

- Java 17 or higher
- Maven
- Git (optional)

## Database Configuration

This project uses MongoDB with different configurations for different environments:

### Local Development (Embedded MongoDB)
- **Profile**: `local` (default)
- **Database**: Embedded MongoDB using Flapdoodle
- **Port**: Automatically assigned random port
- **Database Name**: `localdb`
- **Setup**: No manual MongoDB installation required

### Production
- **Profile**: `prod`
- **Database**: MongoDB Atlas or external MongoDB instance
- **Configuration**: Reads credentials from file (`/mnt/mongo/write-creds.json`)
- **Connection**: Uses connection string with authentication

### Testing
- **Database**: Embedded MongoDB (automatic)
- **Database Name**: `testdb`
- **Isolation**: Fresh instance for each test run

## Embedded MongoDB Setup (Spring Boot 3+)

This project uses the Spring Boot 3+ compatible embedded MongoDB setup:

### Dependencies
```xml
<dependency>
    <groupId>de.flapdoodle.embed</groupId>
    <artifactId>de.flapdoodle.embed.mongo.spring3x</artifactId>
    <version>4.11.0</version>
    <scope>test</scope>
</dependency>
```

### Configuration
The embedded MongoDB is configured in `application.yml`:

```yaml
# Embedded MongoDB configuration for Spring Boot 3+
de:
  flapdoodle:
    mongodb:
      embedded:
        version: 6.0.11

spring:
  data:
    mongodb:
      database: localdb
      auto-index-creation: true
```

### Benefits
- ✅ No manual MongoDB installation required
- ✅ Automatic startup/shutdown with application
- ✅ Isolated testing environment
- ✅ Random port assignment prevents conflicts
- ✅ Fresh database for each test run

### Running the Application

To run the application in local mode (with embedded MongoDB):

```bash
mvn spring-boot:run
```

To run with production profile:

```bash
mvn spring-boot:run -Dspring.profiles.active=prod
```

### Running Tests

To run all tests (uses embedded MongoDB automatically):

```bash
mvn test
```

The embedded MongoDB will automatically:
- Start before tests begin
- Create a fresh database instance
- Shut down after tests complete

## Health Monitoring

The application includes Spring Boot Actuator endpoints:

- **Health Check**: `GET /actuator/health`
- **Loggers**: `GET /actuator/loggers`
- **Metrics**: `GET /actuator/metrics`

### MongoDB Health Check
When running locally, the health endpoint will show the embedded MongoDB status:

```json
{
  "status": "UP",
  "components": {
    "mongo": {
      "status": "UP",
      "details": {
        "version": "6.0.11"
      }
    }
  }
}
```

## Troubleshooting

### Embedded MongoDB Issues
If you encounter issues with embedded MongoDB:

1. **Port Conflicts**: The embedded MongoDB uses random ports to avoid conflicts
2. **Version Issues**: MongoDB version is specified in configuration (6.0.11)
3. **Debug Logging**: Enable debug logging in `application.yml`:
   ```yaml
   logging:
     level:
       de.flapdoodle.embed: DEBUG
   ```

### Company Network Issues
If embedded MongoDB fails on corporate networks:
- Check firewall settings
- Verify Docker Desktop is running (if required)
- Test with different MongoDB versions
- Check proxy settings

## Running Bruno API Tests

This project includes integration with Bruno API testing through a shell script. The script can be executed through Maven with custom parameters and environment variables.

### Running the Bruno Tests

To run only the Bruno shell script without executing other tests:

```bash
mvn exec:exec@run-bruno-tests -Dbruno.env=local -Dbruno.host=localHost -Dtest.port=8080
```

This command will:
- Execute the runBruno.sh script
- Pass 'arg1Value' as an argument to the script
- Set environment variables:
  - BRUNO_ENV=dev
  - TEST_URL=http://localhost:8080

### Customizing Bruno Parameters

You can customize the parameters passed to the Bruno script:

- `-Dbruno.arg1=[value]` - First argument to pass to the script
- `-Dbruno.arg2=[value]` - Second argument to pass to the script  
- `-Dbruno.env=[value]` - Sets the BRUNO_ENV environment variable
- `-Dtest.url=[value]` - Sets the TEST_URL environment variable

## Project Structure

- `src/main/java/com/example/demo`: Application source code
- `src/test/java/com/example/demo/cucumber`: Cucumber test code
- `src/test/resources/features`: Cucumber feature files
- `bruno/`: Bruno API test files
- `target/cucumber-reports.html`: Generated Cucumber test report
