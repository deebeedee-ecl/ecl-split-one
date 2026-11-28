export const INHOUSE_REPORTING_STATUS = "REPORTING" as const;
export const REPORTABLE_INHOUSE_STATUSES = ["ASSIGNED", INHOUSE_REPORTING_STATUS] as const;

export function isReportableInhouseStatus(status: string) {
  return (REPORTABLE_INHOUSE_STATUSES as readonly string[]).includes(status);
}
