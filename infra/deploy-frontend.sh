#!/usr/bin/env bash
# Uploads the website (frontend/) to the S3 bucket eventhub-web as a static website (Lab 07 S3 part).
#   bash infra/deploy-frontend.sh
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

echo "1/3 Find the API address"
source infra/api-vars.sh > /dev/null
if [ -z "$API_URL" ]; then
  echo "  No API found. Run bash infra/api-gateway.sh first."
  exit 1
fi
echo "  $API_URL"

echo "2/3 Copy the site and put the current API address in js/config.js"
rm -rf out/web && mkdir -p out && cp -r frontend out/web
rm -f out/web/README.md
sed -i "s|^const API_BASE_URL = .*|const API_BASE_URL = '$API_URL';|" out/web/js/config.js

echo "3/3 Upload to s3://eventhub-web and turn on static website hosting"
aws s3 sync out/web s3://eventhub-web --delete > /dev/null
aws s3 website s3://eventhub-web --index-document index.html

echo "Website: http://localhost:4566/eventhub-web/index.html"
