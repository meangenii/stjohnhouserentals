const assert = require('node:assert/strict')
const { createSocialPost, _test: socialTest } = require('../src/socialPostRepository')

function assertHttpError(callback, expectedStatus, expectedMessage) {
  assert.throws(callback, (error) => error?.status === expectedStatus && error.message === expectedMessage)
}

async function assertAsyncHttpError(callback, expectedStatus, expectedMessage) {
  await assert.rejects(callback, (error) => error?.status === expectedStatus && error.message === expectedMessage)
}

async function main() {
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-bucket.firebasestorage.app'

  assert.deepEqual(socialTest.normalizePlatforms(['facebook', 'FACEBOOK', 'instagram', 'unsupported']), ['facebook', 'instagram'])
  assertHttpError(
    () => socialTest.normalizePlatforms([]),
    400,
    'Select at least one platform to post to (Facebook and/or Instagram).',
  )
  assert.deepEqual(socialTest.normalizePublishedProperty({ slug: 'desert-rose-villa', name: 'Desert Rose Villa' }), {
    slug: 'desert-rose-villa',
    name: 'Desert Rose Villa',
    path: '/rental-properties/desert-rose-villa',
  })
  assert.deepEqual(socialTest.normalizePublishedProperty({ slug: 'villa-without-name' }), {
    slug: 'villa-without-name',
    name: 'villa-without-name',
    path: '/rental-properties/villa-without-name',
  })
  assert.deepEqual(socialTest.normalizePublishedProperty({ slug: 'villa-one', path: '1bedroom/villa-one' }), {
    slug: 'villa-one',
    name: 'villa-one',
    path: '/1bedroom/villa-one',
  })
  assert.equal(
    socialTest.buildDownloadUrl('demo-bucket.firebasestorage.app', 'social-post-conversions/2026-10-05/villa one.jpg', 'token/value'),
    'https://firebasestorage.googleapis.com/v0/b/demo-bucket.firebasestorage.app/o/social-post-conversions%2F2026-10-05%2Fvilla%20one.jpg?alt=media&token=token%2Fvalue',
  )
  assert.equal(socialTest.getDateFromSocialPostImagePath('social-post-conversions/2026-10-05/villa.jpg'), '2026-10-05')
  assert.equal(socialTest.getDateFromSocialPostImagePath('media/2026-10-05/villa.jpg'), '')
  assert.deepEqual(
    socialTest.normalizeSocialPostRecord('post-one', {
      propertySlug: 'villa-one',
      message: 'Caption',
      hidden: true,
      hiddenAt: '2026-10-05T12:00:00.000Z',
      deletedAt: '2026-10-06T12:00:00.000Z',
      platformResults: [{ platform: 'facebook', status: 'published', externalId: '123' }],
    }),
    {
      id: 'post-one',
      propertySlug: 'villa-one',
      propertyName: '',
      message: 'Caption',
      imageUrl: '',
      videoUrl: '',
      status: 'failed',
      platformResults: [{ platform: 'facebook', status: 'published', externalId: '123', message: '', metrics: null, metricsRefreshedAt: '' }],
      createdAt: '',
      updatedAt: '',
      updatedBy: '',
      createdBy: '',
      hidden: true,
      hiddenAt: '2026-10-05T12:00:00.000Z',
      hiddenBy: '',
      deletedAt: '2026-10-06T12:00:00.000Z',
      deletedBy: '',
    },
  )
  assert.equal(
    socialTest.normalizeImageUrl('https://firebasestorage.googleapis.com/v0/b/demo-bucket.firebasestorage.app/o/media%2Fvilla.jpg?alt=media'),
    'https://firebasestorage.googleapis.com/v0/b/demo-bucket.firebasestorage.app/o/media%2Fvilla.jpg?alt=media',
  )
  assert.equal(
    socialTest.normalizeImageUrl('https://static.abcstatic.com/media/example/v1/fill/w_1080,h_1080/image.jpg'),
    'https://static.abcstatic.com/media/example/v1/fill/w_1080,h_1080/image.jpg',
  )
  assertHttpError(
    () => socialTest.normalizeImageUrl('https://firebasestorage.googleapis.com/v0/b/other-bucket.firebasestorage.app/o/media%2Fvilla.jpg?alt=media'),
    400,
    'The post image must be a URL from the property media library (pick one from the property gallery).',
  )
  assertHttpError(() => socialTest.normalizePublishedProperty(null), 400, 'A property is required.')
  assert.deepEqual(
    socialTest.normalizeSummaryDateRange({ startDate: '2026-01-01', endDate: '2026-03-31' }),
    { startDate: '2026-01-01', endDate: '2026-03-31' },
  )
  assert.equal(
    socialTest.postMentionsProperty(
      { caption: 'A fresh look at Villa One on St. John.', permalink: 'https://www.instagram.com/p/example/' },
      ['villa one'],
    ),
    true,
  )
  const solLaVieTerms = socialTest.getPropertyMatchTerms({ name: 'Sol La Vie', slug: 'sol-la-vie', path: '/rental-properties/sol-la-vie' })
  assert.equal(solLaVieTerms.includes('sol la vie'), true)
  assert.equal(solLaVieTerms.includes('sol-la-vie'), true)
  assert.equal(solLaVieTerms.includes('sollavie'), true)
  assert.equal(solLaVieTerms.includes('rentalpropertiessollavie'), true)
  const serenityTerms = socialTest.getPropertyMatchTerms({
    name: 'Serenity Vista Villa',
    slug: 'serenity-vista-villa',
    path: '/rental-properties/serenity-vista-villa',
  })
  for (const message of [
    'Book Serenity Villa on St. John.',
    'A new look at Serenity Vista Villa.',
    'Sunset at #SerenityVilla!',
    'SERENITY VILLA is ready for your visit.',
    'https://www.stjohnhouserentals.com/rental-properties/serenity-vista-villa',
    'https://www.stjohnhouserentals.com/serenity-villa',
  ]) {
    assert.equal(socialTest.postMentionsProperty({ message }, serenityTerms), true, message)
    assert.equal(socialTest.postMentionsProperty({ caption: message }, serenityTerms), true, message)
  }
  for (const message of ['Enjoy serenity at this villa.', 'Visit Vista Villa.', 'Serenity Bay has a new listing.']) {
    assert.equal(socialTest.postMentionsProperty({ message }, serenityTerms), false, message)
  }
  assert.equal(
    socialTest.postMentionsProperty({ message: 'Book Serenity Villa.' }, solLaVieTerms),
    false,
  )
  assert.equal(
    socialTest.getPropertyMatchTerms({ slug: 'serenity-vista-villa' }).includes('serenity villa'),
    true,
  )
  assert.equal(
    socialTest.getPropertyMatchTerms({ slug: 'renamed-property', adminOriginalSlug: 'serenity-vista-villa' }).includes('serenity villa'),
    true,
  )
  assert.equal(
    socialTest.postMentionsProperty(
      { caption: 'Sunset season at #SolLaVie in Coral Bay.' },
      socialTest.getPropertyMatchTerms({ name: 'Sol La Vie', slug: 'sol-la-vie' }),
    ),
    true,
  )
  assert.equal(
    socialTest.postMentionsProperty(
      { message: 'See the listing: https://www.stjohnhouserentals.com/rental-properties/sol-la-vie' },
      socialTest.getPropertyMatchTerms({ name: 'Sol La Vie', slug: 'sol-la-vie' }),
    ),
    true,
  )
  assert.equal(
    socialTest.postIsWithinDateRange(
      { timestamp: '2026-08-31T23:59:59+0000' },
      { startDate: '2026-08-01', endDate: '2026-08-31' },
    ),
    true,
  )
  assert.equal(
    socialTest.postIsWithinDateRange(
      { timestamp: '2026-09-01T00:00:00+0000' },
      { startDate: '2026-08-01', endDate: '2026-08-31' },
    ),
    false,
  )
  assert.equal(
    socialTest.postIsWithinDateRange(
      { createdAt: '2026-08-15T12:00:00.000Z' },
      { startDate: '2026-08-01', endDate: '2026-08-31' },
    ),
    true,
  )
  assert.equal(
    socialTest.appendPropertyLinkToMessage('A fresh look at Villa One', { slug: 'villa-one', path: '/rental-properties/villa-one' }),
    'A fresh look at Villa One\n\nhttps://www.stjohnhouserentals.com/rental-properties/villa-one',
  )
  assert.equal(
    socialTest.appendPropertyLinkToMessage(
      'A fresh look at Villa One\n\nhttps://www.stjohnhouserentals.com/rental-properties/villa-one',
      { slug: 'villa-one', path: '/rental-properties/villa-one' },
    ),
    'A fresh look at Villa One\n\nhttps://www.stjohnhouserentals.com/rental-properties/villa-one',
  )
  assert.equal(
    socialTest.createPlatformMessage('A fresh look at Villa One', { slug: 'villa-one', path: '/rental-properties/villa-one' }, 'facebook'),
    'A fresh look at Villa One\n\nhttps://www.stjohnhouserentals.com/rental-properties/villa-one',
  )
  assert.equal(
    socialTest.createPlatformMessage('A fresh look at Villa One', { slug: 'villa-one', path: '/rental-properties/villa-one' }, 'instagram'),
    'A fresh look at Villa One\n\nhttps://www.stjohnhouserentals.com/rental-properties/villa-one',
  )
  assert.equal(
    socialTest.getSocialPublishErrorMessage(
      new Error(
        'Facebook Graph API error: (#200) The permission(s) publish_actions are not available. It has been deprecated.',
      ),
      'facebook',
    ),
    'Facebook publishing needs a Page access token with Page publishing permission. Regenerate FACEBOOK_PAGE_ACCESS_TOKEN for the St. John House Rentals Page with pages_manage_posts access, then redeploy.',
  )

  // An unconfigured platform is a setup issue, not a publish failure - it must not
  // be reported the same way as an actual Graph API failure.
  assert.equal(socialTest.computePostStatus([{ status: 'published' }, { status: 'not_connected' }]), 'published')
  assert.equal(socialTest.computePostStatus([{ status: 'not_connected' }, { status: 'not_connected' }]), 'not_connected')
  assert.equal(socialTest.computePostStatus([{ status: 'failed' }, { status: 'not_connected' }]), 'failed')
  assert.equal(socialTest.computePostStatus([{ status: 'failed' }]), 'failed')

  await assertAsyncHttpError(
    () =>
      createSocialPost(
        {
          propertySlug: 'client-supplied-slug',
          propertyName: 'Client Supplied Name',
          message: 'Caption',
          platforms: ['facebook'],
        },
        { email: 'admin@example.com' },
      ),
    400,
    'A property is required.',
  )
  await assertAsyncHttpError(
    () => createSocialPost({ message: 'Caption', platforms: [] }, { email: 'admin@example.com' }, { slug: 'villa-one', name: 'Villa One' }),
    400,
    'Select at least one platform to post to (Facebook and/or Instagram).',
  )

  console.log('Social post contract checks passed.')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
