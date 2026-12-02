const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')

// Entirely in memory: no credentials, network, emulators, or live data access.
let stored
let operations = 0
let sharedEntries = []
const paths = []
class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
const ref = { get: async () => ({ data: () => stored }) }
const db = {
  collection(name) { paths.push(name); return { doc(id) { paths.push(id); return { collection(name) { paths.push(name); return { doc(id) { paths.push(id); return ref } } } } } } },
  async runTransaction(callback) { return callback({ get: ref.get, set(target, value) { assert.equal(target, ref); stored = { ...stored, ...value }; operations++ } }) },
}
let allowed = false
const user = { uid: 'admin-1' }
const admin = { HttpError, getDb: () => db, getServerTimestamp: () => 'timestamp', requireAdminUser: async () => { if (!allowed) throw new HttpError(403, 'Forbidden'); return user } }
function load(filename, dependencies) {
  const filenamePath = path.join(__dirname, '../functions/src', filename)
  const loaded = new Module(filenamePath)
  loaded.filename = filenamePath
  loaded.paths = Module._nodeModulePaths(path.dirname(filenamePath))
  loaded.require = (key) => { assert.ok(key in dependencies, `Unexpected dependency ${key}`); return dependencies[key] }
  loaded._compile(fs.readFileSync(filenamePath, 'utf8'), filenamePath)
  return loaded.exports
}
const initialImport = { entries: [] }
const scope = load('mediaScope.js', {'./firebaseAdmin': admin})
const categorySchema = load('linksCategorySchema.js', {'./firebaseAdmin': admin, './imagePolicy': {isFirebaseStorageUrl: (url) => url.startsWith('https://firebasestorage.googleapis.com/v0/b/test/o/')}, './mediaScope': scope, './linksCategoryDefaults.json': require('../functions/src/linksCategoryDefaults.json')})
const repository = load('linksDirectoryRepository.js', { './linksCategorySchema': categorySchema, './firebaseAdmin': admin, './linksSharedSources': { getSharedLinksCatalog: async () => sharedEntries }, './linksImportedEntries.json': initialImport })
const routes = load('linksDirectoryRoutes.js', { './firebaseAdmin': admin, './linksDirectoryRepository': repository })
const entry = { id: 'boat-1', title: 'Boat', category: 'charter-boats', url: 'https://example.com/', imageUrl: '', description: 'A directory listing.', published: true }
const status = (code) => (error) => error.status === code

async function main() {
  let revision = 0
  const save = async (patch = {}) => {
    const result = await repository.saveLinksDirectory({entries: [entry], ...patch, revision, publish: false}, user)
    revision = result.revision
    return result
  }
  const publish = async () => {
    const result = await repository.saveLinksDirectory({revision, publish: true}, user)
    revision = result.revision
    return result
  }
  assert.equal((await repository.getLinksDirectory()).entries.length, 0)
  assert.equal((await repository.getLinksDirectory(true)).publication.hasUnpublishedChanges, false)
  await assert.rejects(publish(), status(409))
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'https://user:password@example.com/', '/relative']) assert.throws(() => repository.normalizeDirectoryEntries([{...entry,url}]),status(400))
  for (const update of [{category:'properties'},{id:'../rentals'},{title:''},{description:'x'.repeat(601)},{published:'true'}]) assert.throws(() => repository.normalizeDirectoryEntries([{...entry,...update}]),status(400))
  assert.throws(() => repository.normalizeDirectoryEntries([entry,entry]),status(400))
  assert.throws(() => repository.normalizeDirectoryEntries(Array(301).fill(entry)),status(400))
  const draft = await save({entries:[entry,{...entry,id:'hidden',published:false}]})
  assert.equal(draft.publication.hasUnpublishedChanges,true)
  assert.equal((await repository.getLinksDirectory()).entries.length,0,'Draft stays private')
  const beforeRejectedPublish = operations
  for (const patch of [{entries:[]},{categories:[]},{settings:{}}]) await assert.rejects(repository.saveLinksDirectory({revision,publish:true,...patch},user),status(400))
  assert.equal(operations,beforeRejectedPublish,'Publishing cannot carry or save browser edits')
  const published = await publish()
  assert.equal(published.publication.hasUnpublishedChanges,false)
  assert.equal((await repository.getLinksDirectory()).entries.length,1)
  assert.equal((await repository.getLinksDirectory(true)).entries.length,2,'Unchecked records remain in the saved draft')
  assert.equal((await save({entries:published.entries})).publication.hasUnpublishedChanges,false,'Saving identical content does not require publication')
  await save({entries:[]})
  assert.equal((await repository.getLinksDirectory()).entries.length,1,'Saving removal leaves the live record intact')
  const beforeConflict = operations
  await assert.rejects(repository.saveLinksDirectory({revision:revision-1,publish:true},user),status(409))
  await assert.rejects(repository.saveLinksDirectory({entries:[],revision:revision-1,publish:false},user),status(409))
  assert.equal(operations,beforeConflict)
  await assert.rejects(repository.saveLinksDirectory({publish:true},user),status(400))
  await publish()
  assert.equal((await repository.getLinksDirectory()).entries.length,0)
  assert.ok(paths.every((value,index)=>value===['cmsSites','stjohnlinks','content','directory'][index%4]),'All reads and writes use the fixed Links path')
  const response={json(value){this.body=value},status(code){this.code=code;return this}}
  for(const method of ['GET','PUT','DELETE']) await assert.rejects(routes.handleLinksDirectoryRequest({method,body:{revision,publish:true}},response,'admin/sites/stjohnlinks/directory'),status(403))
  assert.equal(await routes.handleLinksDirectoryRequest({method:'GET'},response,'sites/stjohnlinks/directory'),true)
  assert.equal(await routes.handleLinksDirectoryRequest({method:'GET'},response,'sites/rentals/directory'),false)
  allowed=true
  await routes.handleLinksDirectoryRequest({method:'GET'},response,'admin/sites/stjohnlinks/directory')
  assert.equal(response.body.revision,revision)
  assert.equal(response.body.publication.hasUnpublishedChanges,false)
  await routes.handleLinksDirectoryRequest({method:'DELETE'},response,'admin/sites/stjohnlinks/directory')
  assert.equal(response.code,405)
  sharedEntries=[{...entry,id:'shared-boat-source',sourceLabel:'Charters',sourceKey:'charters'}]
  assert.equal((await repository.getLinksDirectory()).entries.length,1)
  await save({settings:{excludedSharedIds:['shared-boat-source'],order:[entry.id]}})
  assert.equal((await repository.getLinksDirectory()).entries[0].id,'shared-boat-source','Draft exclusions stay private')
  await publish()
  assert.deepEqual((await repository.getLinksDirectory()).entries.map(item=>item.id),[entry.id])
  await save({settings:{excludedSharedIds:[],order:[entry.id,'shared-boat-source']}})
  await publish()
  sharedEntries[0]={...sharedEntries[0],title:'Updated at source'}
  const merged=(await repository.getLinksDirectory()).entries
  assert.deepEqual(merged.map(item=>item.id),[entry.id,'shared-boat-source'])
  assert.equal(merged[1].title,'Updated at source')
  assert.ok(merged.every(item=>!('sourceLabel' in item)&&!('sourceKey' in item)))
  assert.equal((await repository.getLinksDirectory(true)).publication.hasUnpublishedChanges,false,'Shared source changes do not dirty the Links draft')
  for(const settings of [{order:['../private']},{excludedSharedIds:[entry.id]},{order:'wrong'}]) assert.throws(()=>repository.normalizeDirectorySettings(settings),status(400))
  const imported=JSON.parse(fs.readFileSync(path.join(__dirname,'../functions/src/linksImportedEntries.json'),'utf8'))
  assert.equal(repository.normalizeDirectoryEntries(imported.entries).length,imported.entries.length)
  initialImport.entries=[{...entry,id:'imported-test',title:'Initial import',url:'https://initial.example/'},{...entry,id:'imported-held',published:false}]
  stored=undefined;revision=0
  const beforeRead=operations
  assert.ok((await repository.getLinksDirectory()).entries.some(item=>item.id==='imported-test'))
  assert.ok(!(await repository.getLinksDirectory()).entries.some(item=>item.id==='imported-held'))
  assert.equal((await repository.getLinksDirectory(true)).entries.length,2)
  assert.equal(operations,beforeRead,'Reading import defaults never writes')
  await save({entries:[]})
  assert.ok((await repository.getLinksDirectory()).entries.some(item=>item.id==='imported-test'))
  await publish()
  assert.ok(!(await repository.getLinksDirectory()).entries.some(item=>item.id==='imported-test'))
  const defaults=structuredClone(categorySchema.defaultCategories)
  const imageUrl='https://firebasestorage.googleapis.com/v0/b/test/o/media%2Fstjohnlinks%2Fphoto.webp?alt=media'
  const custom={...structuredClone(defaults[0]),id:'island-art',label:'Island Art',color:'#123456',backgroundColor:'#ABCDEF',listingLayout:'weddings',card:{imageUrl,imageKey:'',title:'Local art',subtitle:'Meet artists'},header:{imageUrl:'',imageKey:'',title:'Ignored',subtitle:''}}
  const categories=[...defaults,custom]
  categories.find(item=>item.id==='charter-boats').visible=false
  await save({entries:[entry,{...entry,id:'art-1',category:'island-art'}],categories})
  assert.equal((await repository.getLinksDirectory()).categories.length,9)
  await publish()
  const publicDirectory=await repository.getLinksDirectory()
  assert.ok(!publicDirectory.categories.some(item=>item.id==='charter-boats'))
  assert.ok(!publicDirectory.entries.some(item=>item.category==='charter-boats'))
  const art=publicDirectory.categories.find(item=>item.id==='island-art')
  assert.deepEqual(art.header,art.card)
  assert.equal(art.color,'#123456');assert.equal(art.backgroundColor,'#abcdef');assert.equal(art.listingLayout,'weddings');assert.equal(art.layout,custom.layout)
  assert.equal((await repository.getLinksDirectory(true)).categories.length,10)
  await assert.rejects(save({entries:[],categories:defaults}),status(400))
  const withoutImage=structuredClone(categories);withoutImage[9].card.imageUrl=''
  await save({entries:[],categories:withoutImage})
  const beforeInvalidPublish=operations
  await assert.rejects(publish(),status(400))
  assert.equal(operations,beforeInvalidPublish,'Invalid saved drafts cannot be published')
  assert.equal(categorySchema.normalizeCategories(withoutImage).length,10)
  const hiddenWithoutImage=structuredClone(withoutImage);hiddenWithoutImage[9].visible=false
  assert.equal(categorySchema.normalizeCategories(hiddenWithoutImage,{publish:true}).length,10)
  assert.equal(categorySchema.assertLinksImage(imageUrl.replace('stjohnlinks','rentals')),imageUrl.replace('stjohnlinks','rentals'))
  for(const image of ['https://example.com/photo.jpg','https://firebasestorage.googleapis.com/v0/b/test/o/private%2Fphoto.webp?x=/media/stjohnlinks/test',imageUrl.replace('https:','http:'),imageUrl.replace('test/o/','other/o/')]) assert.throws(()=>categorySchema.assertLinksImage(image),status(400))
  for(const change of [{id:'../bad'},{id:'charter-boats'},{column:3},{layout:'unknown'},{listingLayout:'unknown'},{listingLayout:42},{color:'#xyz'},{color:'red'},{backgroundColor:'red'},{backgroundColor:'#1234567'},{visible:'yes'},{label:''}]) assert.throws(()=>categorySchema.normalizeCategories([...defaults,{...custom,...change}]),status(400))
  console.log('Links directory: draft-only saving, saved-revision publication, publication state, conflicts, auth, privacy, validation, and visibility passed.')
}
main().catch(error=>{console.error(error);process.exitCode=1})
