const { requireAdminUser, HttpError } = require('./firebaseAdmin')
const { listMediaLibrary, uploadMediaAsset, createMediaFolder, deleteMediaAsset } = require('./mediaRepository')
const { LINKS_MEDIA_ROOT } = require('./mediaScope')

async function handleLinksMediaRequest(request, response, path) {
  const root = 'admin/sites/stjohnlinks/media'
  if (path !== root && !path.startsWith(`${root}/`)) return false
  const user = await requireAdminUser(request)
  if (path === root && request.method === 'GET') response.json(await listMediaLibrary('stjohnlinks'))
  else if (path === `${root}/folder` && request.method === 'POST') response.json({ folder: await createMediaFolder('media', 'stjohnlinks', user, 'stjohnlinks') })
  else if (path === `${root}/upload` && request.method === 'POST') {
    if (request.body?.folderPath && request.body.folderPath !== LINKS_MEDIA_ROOT) throw new HttpError(403, 'Uploads must stay inside the St. John Links folder.')
    response.json({ media: await uploadMediaAsset({ ...request.body, folderPath: LINKS_MEDIA_ROOT, ownerType: 'site', ownerKey: 'stjohnlinks', ownerName: 'St. John Links' }, user, 'stjohnlinks') })
  } else if (request.method === 'DELETE' && path.startsWith(`${root}/assets/`)) {
    const mediaId = path.slice(`${root}/assets/`.length)
    if (!/^media-[a-f0-9]{20}$/.test(mediaId)) throw new HttpError(400, 'Invalid media ID.')
    response.json({ media: await deleteMediaAsset(mediaId, 'stjohnlinks') })
  } else response.status(405).json({ message: 'Method not allowed.' })
  return true
}

module.exports = { handleLinksMediaRequest }
