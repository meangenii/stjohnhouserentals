function parseDateOnly(value) {
  const normalized = String(value ?? '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null
  const date = new Date(`${normalized}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === normalized ? date : null
}

function formatDateOnly(date) {
  return date.toISOString().slice(0, 10)
}

function shiftYear(date, years) {
  const result = new Date(date)
  const month = result.getUTCMonth()
  result.setUTCFullYear(result.getUTCFullYear() + years)
  // Keep February 29 anniversaries in February in non-leap years.
  if (result.getUTCMonth() !== month) result.setUTCDate(0)
  return result
}

function previousDay(date) {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() - 1)
  return result
}

export function getAnnualServiceEndDate(startDate) {
  const start = parseDateOnly(startDate)
  return start ? formatDateOnly(previousDay(shiftYear(start, 1))) : ''
}

export function getAnnualInvoicePeriods(property, today = new Date()) {
  const renewal = parseDateOnly(property?.renewalDueAt)
  const subscription = parseDateOnly(property?.subscriptionStartAt)
  let start = renewal || subscription
  if (!start) {
    return { serviceStartDate: '', serviceEndDate: '', analyticsStartDate: '', analyticsEndDate: '' }
  }
  let cycleAnchor = start
  let cycleYear = 0
  if (!renewal && subscription) {
    const currentDate = parseDateOnly(typeof today === 'string' ? today : formatDateOnly(today))
    if (currentDate && subscription < currentDate) {
      cycleAnchor = subscription
      cycleYear = Math.max(1, currentDate.getUTCFullYear() - subscription.getUTCFullYear())
      // Use the renewal following the last completed year, including overdue renewals.
      // Always calculate from the original anniversary to preserve leap-day cycles.
      if (cycleYear > 1 && shiftYear(subscription, cycleYear) > currentDate) cycleYear -= 1
      start = shiftYear(subscription, cycleYear)
    }
  }
  return {
    serviceStartDate: formatDateOnly(start),
    serviceEndDate: formatDateOnly(previousDay(shiftYear(cycleAnchor, cycleYear + 1))),
    analyticsStartDate: formatDateOnly(shiftYear(cycleAnchor, cycleYear - 1)),
    analyticsEndDate: formatDateOnly(previousDay(start)),
  }
}
