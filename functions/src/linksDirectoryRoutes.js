const { requireAdminUser } = require('./firebaseAdmin')
const { getLinksDirectory, saveLinksDirectory } = require('./linksDirectoryRepository')

async function handleLinksDirectoryRequest(request, response, path) {
  if (request.method === 'GET' && path === 'sites/stjohnlinks/directory') {
    response.json(await getLinksDirectory())
    return true
  }
  if (path !== 'admin/sites/stjohnlinks/directory') return false
  const user = await requireAdminUser(request)
  if (request.method === 'GET') response.json(await getLinksDirectory(true))
  else if (request.method === 'PUT') response.json(await saveLinksDirectory(request.body, user))
  else response.status(405).json({ message: 'Method not allowed.' })
  return true
}

module.exports = { handleLinksDirectoryRequest }
