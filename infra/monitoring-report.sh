#!/usr/bin/env bash
# Shows the monitoring evidence: metric totals for the last hour, the alarm state,
# and a log query of the most recent failed logins grouped by account and IP.
#   bash infra/monitoring-report.sh
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

START=$(node -e "console.log(new Date(Date.now()-60*60e3).toISOString())")
END=$(node -e "console.log(new Date(Date.now()+60e3).toISOString())")

echo "== Metrics, last hour (namespace EventHub)"
for METRIC in FailedLogins BlockedLogins AccessDenied ServerErrors; do
  TOTAL=$(aws cloudwatch get-metric-statistics --namespace EventHub --metric-name $METRIC \
    --start-time $START --end-time $END --period 3600 --statistics Sum \
    --query 'sum(Datapoints[].Sum)' --output text 2>/dev/null)
  printf "  %-14s %s\n" "$METRIC" "${TOTAL:-0}"
done

echo "== Alarm"
aws cloudwatch describe-alarms --alarm-names eventhub-failed-logins-high \
  --query 'MetricAlarms[0].[AlarmName,StateValue,StateReason]' --output text

echo "== Log query: failed logins in the last hour, per account and IP (no passwords are logged)"
aws logs filter-log-events --log-group-name /aws/lambda/eventhub-identity \
  --filter-pattern '"LOGIN_FAILED"' --start-time $(node -e "console.log(Date.now()-60*60e3)") \
  --query 'events[].message' --output text \
  | tr '\t' '\n' | grep -o '"ip":"[^"]*".*"email":"[^"]*"' \
  | sed -E 's/"ip":"([^"]*)".*"email":"([^"]*)"/\2 from \1/' \
  | sort | uniq -c | sort -rn | head -10
