// Reads the JWT secret from AWS Secrets Manager.
// The secret is never in the code or in .env: only its NAME is (JWT_SECRET_NAME).
// It is read once and kept in memory, so a warm Lambda does not ask Secrets Manager on every request.
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const client = new SecretsManagerClient({});
let cachedJwtSecret = null;

async function getJwtSecret() {
  if (!cachedJwtSecret) {
    const result = await client.send(new GetSecretValueCommand({
      SecretId: process.env.JWT_SECRET_NAME
    }));
    cachedJwtSecret = result.SecretString;
  }
  return cachedJwtSecret;
}

module.exports = { getJwtSecret };
