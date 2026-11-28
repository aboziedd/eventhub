#!/usr/bin/env bash
# Deploys Mohamed's three Lambdas and wires them up, in the right order.
#   bash infra/deploy-mohamed.sh
# Run infra/setup-all.sh first. Safe to run again.
cd "$(dirname "$0")/.."

for FOLDER in events-catalogue registrations email-sender; do
  echo "===== deploy $FOLDER ====="
  bash infra/deploy-lambda.sh "$FOLDER" || { echo "FAILED: $FOLDER"; exit 1; }
done

echo "===== email trigger ====="
bash infra/setup-email-trigger.sh || exit 1

echo "===== api gateway ====="
bash infra/api-gateway.sh || exit 1

echo "===== ALL DONE ====="
