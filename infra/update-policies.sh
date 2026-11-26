#!/usr/bin/env bash
# Pushes the latest infra/iam/*-policy.json files to Floci after you change one.
#   bash infra/update-policies.sh
# IAM keeps old versions of a policy (max 5), so we delete the old ones and add the new one as default.
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

for NAME in identity events-manage events-catalogue registrations email-sender; do
  ARN=arn:aws:iam::000000000000:policy/eventhub-$NAME-policy

  for VERSION in $(aws iam list-policy-versions --policy-arn $ARN \
      --query 'Versions[?IsDefaultVersion==`false`].VersionId' --output text); do
    aws iam delete-policy-version --policy-arn $ARN --version-id $VERSION
  done

  aws iam create-policy-version --policy-arn $ARN \
    --policy-document file://infra/iam/$NAME-policy.json --set-as-default > /dev/null \
    && echo "  updated eventhub-$NAME-policy"
done
