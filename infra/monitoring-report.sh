#!/usr/bin/env bash
# Shows the monitoring evidence: metric totals for the last hour, the alarm state,
# and the last 10 failed-login lines from the identity Lambda's logs.
#   bash infra/monitoring-report.sh
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

START=$(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%SZ)
END=$(date -u -d '1 minute' +%Y-%m-%dT%H:%M:%SZ)
START_MS=$(( $(date +%s) - 3600 ))000      # the logs command wants milliseconds

echo "== Metrics, last hour (namespace EventHub)"
for METRIC in FailedLogins BlockedLogins AccessDenied ServerErrors; do
  TOTAL=$(aws cloudwatch get-metric-statistics --namespace EventHub --metric-name $METRIC \
    --start-time $START --end-time $END --period 3600 --statistics Sum \
    --query 'sum(Datapoints[].Sum)' --output text 2>/dev/null)
  echo "  $METRIC: ${TOTAL:-0}"
done

echo "== Alarm"
aws cloudwatch describe-alarms --alarm-names eventhub-failed-logins-high \
  --query 'MetricAlarms[0].[AlarmName,StateValue]' --output text

echo "== Last 10 failed logins (email and IP are logged, passwords never)"
aws logs filter-log-events --log-group-name /aws/lambda/eventhub-identity \
  --filter-pattern '"LOGIN_FAILED"' --start-time $START_MS \
  --query 'events[-10:].message' --output text | tr '\t' '\n' | grep LOGIN_FAILED
