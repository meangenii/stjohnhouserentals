const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
function load(name, dependencies) {
  const filename = path.resolve(__dirname, '../functions/src', name)
  const module = new Module(filename); module.filename = filename
  module.require = (key) => { assert.ok(key in dependencies, `Unexpected dependency ${key}`); return dependencies[key] }
  module._compile(fs.readFileSync(filename, 'utf8'), filename)
  return module.exports
}
let mutations = 0
let sourceReads = 0
let authorized = false
const linksUrl = 'https://firebasestorage.googleapis.com/v0/b/test/o/media%2Fstjohnlinks%2Fphoto.webp?alt=media'
const records = {
  rental: {storagePath: 'media/rentals/a.jpg', folderPath: 'media/rentals', managedUrl: 'https://storage.googleapis.com/test/media/rentals/a.jpg'},
  links: {storagePath: 'media/stjohnlinks/photo.webp', folderPath: 'media/stjohnlinks', managedUrl: linksUrl},
  renamed: {storagePath: 'media/stjohnlinks/renamed.webp', folderPath: 'media/rentals', managedUrl: linksUrl},
}
const folders = { rental: {path:'media/rentals'}, links: {path:'media/stjohnlinks'}, nested: {path:'media/stjohnlinks/weddings'} }
function snapshot(id, data) { return {id, exists: !!data, data: () => data, ref: {set: async () => {mutations++}}} }
const db = {collection(name) {
  const values = name === 'cmsMediaLibrary' ? records : folders
  const get = async () => Object.freeze({docs:Object.freeze(Object.entries(values).map(([id,data]) => snapshot(id,data)))})
  return {get, orderBy: () => ({get}), doc: (id) => ({get: async () => snapshot(id,values[id])})}
}, batch() { mutations++; throw new Error('Unexpected mutation') }}
const admin = { HttpError, getDb: () => db, getStorageBucket: () => ({name:'test', file: () => {mutations++; throw new Error('Unexpected storage access')}}), isStagingRuntime: () => false, getServerTimestamp: () => '', requireAdminUser: async () => {if (!authorized) throw new HttpError(403,'Forbidden'); return {uid:'admin'}} }
const scope = load('mediaScope.js', {'./firebaseAdmin':admin})
const policy = load('imagePolicy.js', {'./firebaseAdmin':admin, './mediaScope':scope})
const readSource = async () => {sourceReads++; return []}
const repository = load('mediaRepository.js', {
  'node:crypto': require('node:crypto'), 'node:path':path, sharp: () => {throw new Error('Unexpected conversion')}, './firebaseAdmin':admin,
  './mediaUploadConfig.json': require('../functions/src/mediaUploadConfig.json'), './mediaScope':scope,
  './propertyRepository': {listAllProperties:readSource}, './charterRepository':{listAllCharters:readSource},
  './siteContentRepository':{listAllStructuredPageContent:readSource,getAdminSiteShellContent:readSource},
})
const routes = load('linksMediaRoutes.js', {'./firebaseAdmin':admin,'./mediaRepository':repository,'./mediaScope':scope})
const forbidden = (error) => error.status === 403
async function main() {
  assert.equal(scope.isLinksMediaPath('media/stjohnlinks-other/a.jpg'),false)
  for (const value of [`${linksUrl}&bad=%ZZ`, linksUrl, linksUrl.replace(/%2F/g,'%252F'), 'media/stjohnlinks/a.jpg', '<img src="media&#47;stjohnlinks&#47;a.jpg">', '<img src="media&#47stjohnlinks&#47a.jpg">', 'media\\stjohnlinks\\photo.webp']) {
    assert.throws(() => scope.assertNoLinksMediaReferences({nested:[{image:value}]}),forbidden)
    assert.throws(() => policy.assertStorageImagesInValue({html:value}),forbidden)
  }
  const rental = await repository.listMediaLibrary()
  assert.deepEqual(rental.entries.map((item) => item.mediaId),['rental'])
  assert.deepEqual(rental.folders.map((item) => item.path),['media/rentals'])
  const links = await repository.listMediaLibrary('stjohnlinks')
  assert.deepEqual(links.entries.map((item) => item.mediaId),['links','renamed'])
  assert.ok(links.folders.every((folder) => folder.path.startsWith('media/stjohnlinks')))
  await assert.rejects(repository.createMediaFolder('media','stjohnlinks',{}),forbidden)
  await assert.rejects(repository.createMediaFolder('media/stjohnlinks','child',{}),forbidden)
  await assert.rejects(repository.uploadMediaAsset({folderPath:'media/stjohnlinks'},{}),forbidden)
  await assert.rejects(repository.uploadMediaAsset({folderPath:'media/rentals'},{},'stjohnlinks'),forbidden)
  await assert.rejects(repository.deleteMediaAssets(['rental','links']),forbidden)
  await assert.rejects(repository.deleteMediaAssets(['links','rental'],'stjohnlinks'),forbidden)
  await assert.rejects(repository.moveMediaAssets(['rental'],'media/stjohnlinks',{}),forbidden)
  await assert.rejects(repository.moveMediaAssets(['rental','renamed'],'media/rentals',{}),forbidden)
  await assert.rejects(repository.convertMediaAssetsToAvif(['links'],{}),forbidden)
  await assert.rejects(repository.deleteMediaFolder('media/stjohnlinks',{}),forbidden)
  await assert.rejects(repository.findMediaUsage('links'),forbidden)
  assert.equal(sourceReads,0,'Scope validation must precede reading other CMS content')
  const response = {json(value) {this.body=value}, status() {return this}}
  await assert.rejects(routes.handleLinksMediaRequest({method:'GET'},response,'admin/sites/stjohnlinks/media'),forbidden)
  authorized = true
  await routes.handleLinksMediaRequest({method:'GET'},response,'admin/sites/stjohnlinks/media')
  assert.equal(response.body.entries.length,2)
  await assert.rejects(routes.handleLinksMediaRequest({method:'POST',body:{folderPath:'media/rentals',scope:'rentals'}},response,'admin/sites/stjohnlinks/media/upload'),forbidden)
  assert.equal(await routes.handleLinksMediaRequest({method:'GET'},response,'admin/media'),false)
  assert.equal(mutations,0,'Reads and rejected cross-editor operations must never mutate data')
  delete folders.links
  const emptyRoot = await repository.listMediaLibrary('stjohnlinks')
  assert.ok(emptyRoot.folders.some((item) => item.path === 'media/stjohnlinks' && item.reserved))
  assert.equal(mutations,0,'A missing reserved folder must not be created by GET')
  const generalPicker = new Module(__filename)
  const pickerSource = fs.readFileSync(path.resolve(__dirname,'../src/lib/adminMediaLibrary.js'),'utf8').replace(/^import .*$/gm,'').replace(/export /g,'')
  generalPicker._compile(`${pickerSource}\nmodule.exports = {buildMediaLibrary}`,__filename)
  const fallback = generalPicker.exports.buildMediaLibrary(Object.entries(records).map(([id,record]) => ({...record,mediaId:id})),Object.values(folders))
  assert.equal(fallback.entries.length,1,'The general picker must also filter fallback manifests')
  assert.ok(fallback.folders.every((folder) => !folder.path.startsWith('media/stjohnlinks')))
  const writes = []
  const objects = []
  const uploadDb = {collection(name) {return {doc(id) {return {set: async (value) => writes.push({name,id,value}), name, id}}}}, batch() {return {set(ref,value) {writes.push({...ref,value})}, commit:async () => {}}}}
  const uploadAdmin = {...admin, getDb:() => uploadDb, getStorageBucket:() => ({name:'test',file: (storagePath) => ({save: async (buffer,options) => objects.push({storagePath,buffer,options})})})}
  const uploadRepository = load('mediaRepository.js', {
    'node:crypto':require('node:crypto'),'node:path':path,sharp:()=>{throw new Error('Not used for SVG')},'./firebaseAdmin':uploadAdmin,
    './mediaUploadConfig.json':require('../functions/src/mediaUploadConfig.json'),'./mediaScope':scope,
    './propertyRepository':{},'./charterRepository':{},'./siteContentRepository':{},
  })
  const uploadRoutes = load('linksMediaRoutes.js',{'./firebaseAdmin':uploadAdmin,'./mediaRepository':uploadRepository,'./mediaScope':scope})
  await uploadRoutes.handleLinksMediaRequest({method:'POST',body:{fileName:'island.svg',contentType:'image/svg+xml',dataBase64:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64'),ownerType:'property',ownerKey:'spoofed'}},response,'admin/sites/stjohnlinks/media/upload')
  assert.equal(objects[0].storagePath,'media/stjohnlinks/island.svg')
  assert.equal(objects[0].options.preconditionOpts.ifGenerationMatch,0)
  assert.ok(writes.some((write) => write.name === 'cmsMediaFolders' && write.value.path === 'media/stjohnlinks'))
  assert.equal(response.body.media.ownerKey,'stjohnlinks','The route must override client-supplied ownership')
  assert.equal(response.body.media.ownerType,'site')
  assert.equal(response.body.media.folderPath,'media/stjohnlinks')
  console.log('Links media: authenticated routes, scoped listing, upload/move/delete/convert/usage isolation, encoded pasted URL rejection, and read-only folder preview passed.')
}
main().catch((error) => {console.error(error);process.exitCode=1})
