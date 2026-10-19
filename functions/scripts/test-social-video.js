const assert = require('node:assert/strict')
const firebaseAdmin = require('../src/firebaseAdmin')
const originalGetStorageBucket = firebaseAdmin.getStorageBucket
const uploadRequests = []
firebaseAdmin.getStorageBucket = () => ({
  name: 'demo-bucket.firebasestorage.app',
  file: (path) => ({
    createResumableUpload: async (options) => {
      uploadRequests.push({ path, options })
      return ['https://storage.googleapis.com/upload/session']
    },
  }),
})
const { _test: social, createSocialVideoUpload } = require('../src/socialPostRepository')
firebaseAdmin.getStorageBucket = originalGetStorageBucket

async function main() {
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-bucket.firebasestorage.app'
  const upload = await createSocialVideoUpload(
    { fileName: '../../villa clip.MOV', contentType: 'video/quicktime', size: 123456 },
    { email: 'admin@example.com' }, { slug: 'villa-one' }, 'https://www.stjohnhouserentals.com',
  )
  assert.equal(upload.uploadUrl, 'https://storage.googleapis.com/upload/session')
  assert.match(upload.videoUrl, /alt=media&token=/)
  assert.match(uploadRequests[0].path, /^social-videos\/villa-one\/[a-f0-9-]+-/)
  assert.equal(uploadRequests[0].options.origin, 'https://www.stjohnhouserentals.com')
  assert.equal(uploadRequests[0].options.metadata.contentType, 'video/quicktime')
  assert.equal(uploadRequests[0].options.metadata.contentLength, 123456)
  assert.ok(uploadRequests[0].options.metadata.metadata.firebaseStorageDownloadTokens)
  assert.deepEqual(uploadRequests[0].options.preconditionOpts, { ifGenerationMatch: 0 })
  await assert.rejects(() => createSocialVideoUpload({ size: 100, contentType: 'image/png' }, {}, { slug: 'villa-one' }), { status: 400 })
  await assert.rejects(() => createSocialVideoUpload({ size: 0, contentType: 'video/mp4' }, {}, { slug: 'villa-one' }), { status: 400 })
  await assert.rejects(() => createSocialVideoUpload({ size: 100, contentType: 'video/mp4' }, {}, null), { status: 400 })
  assert.equal(uploadRequests.length, 1)
  const videoUrl = 'https://firebasestorage.googleapis.com/v0/b/demo-bucket.firebasestorage.app/o/media%2Fvilla.mp4?alt=media'
  assert.equal(social.normalizeVideoUrl(videoUrl), videoUrl)
  assert.equal(social.normalizeVideoUrl(''), '')
  assert.throws(() => social.normalizeVideoUrl('https://example.com/video.mp4'), { status: 400 })
  assert.throws(() => social.normalizeVideoUrl(videoUrl.replace('demo-bucket', 'other-bucket')), { status: 400 })
  assert.throws(() => social.normalizePostMedia({ imageUrl: videoUrl, videoUrl }), { status: 400 })
  assert.equal(social.normalizeSocialPostRecord('video', { videoUrl }).videoUrl, videoUrl)
  const originalFetch = global.fetch
  const requests = []
  let responses = []
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), params: new URLSearchParams(options.body) })
    assert.ok(responses.length, 'Unexpected Graph API request')
    return { ok: true, json: async () => responses.shift() }
  }
  try {
    responses = [{ id: 'fb-video' }]
    assert.deepEqual(await social.publishFacebookPost({ pageId: 'page', accessToken: 'token', message: 'Caption', videoUrl }), { externalId: 'fb-video' })
    assert.match(requests[0].url, /\/page\/videos$/)
    assert.equal(requests[0].params.get('file_url'), videoUrl)
    assert.equal(requests[0].params.get('description'), 'Caption')
    requests.length = 0
    responses = [{ id: 'container' }, { status_code: 'FINISHED' }, { id: 'ig-video' }]
    assert.deepEqual(await social.publishInstagramPost({ igUserId: 'ig', accessToken: 'token', message: 'Caption', videoUrl }), { externalId: 'ig-video' })
    assert.equal(requests[0].params.get('media_type'), 'REELS')
    assert.equal(requests[0].params.get('video_url'), videoUrl)
    assert.match(requests[1].url, /container\?fields=status_code%2Cstatus$/)
    assert.equal(requests[2].params.get('creation_id'), 'container')
    requests.length = 0
    responses = [{ status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }]
    let pauses = 0
    await social.waitForInstagramVideo('container', 'token', { pause: async () => { pauses += 1 } })
    assert.equal(pauses, 1)
    responses = [{ status_code: 'ERROR', status: 'Unsupported codec' }]
    await assert.rejects(() => social.waitForInstagramVideo('container', 'token'), /Unsupported codec/)
    responses = [{ status_code: 'IN_PROGRESS' }]
    await assert.rejects(() => social.waitForInstagramVideo('container', 'token', { attempts: 1 }), { status: 504 })
    requests.length = 0
    responses = [{ id: 'image-container' }, { id: 'ig-image' }]
    await social.publishInstagramPost({ igUserId: 'ig', accessToken: 'token', message: 'Caption', imageUrl: 'image.jpg' })
    assert.equal(requests[0].params.get('image_url'), 'image.jpg')
    assert.equal(requests.length, 2)
  } finally {
    global.fetch = originalFetch
  }
  console.log('Social video checks passed.')
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
