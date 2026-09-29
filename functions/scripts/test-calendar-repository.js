const assert = require('node:assert/strict')
const { normalizeCalendarFeedUrl } = require('../src/calendarRepository')

const calendarUiUrl =
  'https://calendar.google.com/calendar/u/0?cid=ZmUzdTgzbXQ2bHI2NHNlOG5hbGcyZjA0c2tAZ3JvdXAuY2FsZW5kYXIuZ29vZ2xlLmNvbQ'

assert.equal(
  normalizeCalendarFeedUrl(calendarUiUrl),
  'https://calendar.google.com/calendar/ical/fe3u83mt6lr64se8nalg2f04sk%40group.calendar.google.com/public/basic.ics',
)

assert.equal(
  normalizeCalendarFeedUrl('https://calendar.google.com/calendar/u/0?cid=not-a-calendar-id'),
  'https://calendar.google.com/calendar/u/0?cid=not-a-calendar-id',
)

assert.equal(
  normalizeCalendarFeedUrl('https://calendar.google.com/calendar/ical/example%40gmail.com/public/basic.ics'),
  'https://calendar.google.com/calendar/ical/example%40gmail.com/public/basic.ics',
)

assert.equal(normalizeCalendarFeedUrl('  https://www.vrbo.com/icalendar/feed.ics  '), 'https://www.vrbo.com/icalendar/feed.ics')

console.log('calendar repository tests passed')
