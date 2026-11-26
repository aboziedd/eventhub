// Frontend configuration: the ONLY place with the API address.
// Nothing here is secret: every visitor can read this file.
// infra/deploy-frontend.sh fills in the current API address when it uploads the site to S3.
const API_BASE_URL = 'http://70a71e8aab.execute-api.localhost.floci.io:4566';
