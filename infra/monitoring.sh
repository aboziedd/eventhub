#!/usr/bin/env bash
# CloudWatch monitoring: metric filters that count security events in the Lambda logs, and an alarm.
#   bash infra/monitoring.sh
# Run it after the Lambdas exist (their log groups must exist). Safe to run again.
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

echo "1/2 Metric filters (namespace EventHub)"
# A metric filter reads every new log line of a log group, and adds 1 to a metric when the line matches.
# Our audit lines look like: {"type":"audit","action":"LOGIN_FAILED",...}
# Our request lines look like: {"type":"request","path":"/api/...","status":403,...}

# Failed and blocked logins only happen in the identity Lambda
aws logs put-metric-filter --log-group-name /aws/lambda/eventhub-identity \
  --filter-name eventhub-failed-logins --filter-pattern '"LOGIN_FAILED"' \
  --metric-transformations metricName=FailedLogins,metricNamespace=EventHub,metricValue=1
aws logs put-metric-filter --log-group-name /aws/lambda/eventhub-identity \
  --filter-name eventhub-blocked-logins --filter-pattern '"LOGIN_BLOCKED"' \
  --metric-transformations metricName=BlockedLogins,metricNamespace=EventHub,metricValue=1

# Access denied (wrong role or not the owner) and server errors can happen in every Lambda
for FN in eventhub-identity eventhub-events-manage eventhub-events-catalogue eventhub-registrations eventhub-email-sender; do
  aws logs put-metric-filter --log-group-name /aws/lambda/$FN \
    --filter-name eventhub-access-denied --filter-pattern '"ACCESS_DENIED"' \
    --metric-transformations metricName=AccessDenied,metricNamespace=EventHub,metricValue=1
  aws logs put-metric-filter --log-group-name /aws/lambda/$FN \
    --filter-name eventhub-server-errors --filter-pattern '"\"status\":5"' \
    --metric-transformations metricName=ServerErrors,metricNamespace=EventHub,metricValue=1
  echo "  filters on /aws/lambda/$FN"
done

echo "2/2 Alarm: 5 or more failed logins in 5 minutes (possible password guessing)"
aws cloudwatch put-metric-alarm --alarm-name eventhub-failed-logins-high \
  --alarm-description "5 or more failed logins in 5 minutes: possible brute-force attack" \
  --namespace EventHub --metric-name FailedLogins --statistic Sum \
  --period 300 --evaluation-periods 1 --threshold 5 \
  --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching

echo "Done. Check with: bash infra/monitoring-report.sh"
