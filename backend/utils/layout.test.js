import test from 'node:test'
import assert from 'node:assert/strict'
import { assignLocations } from './layout.js'

const fileEntry = (path) => ({ name: path.split('/').pop(), path, type: 'file', sha: 'x' })
const dirEntry = (name, path) => ({ name, path, type: 'dir', sha: 'x' })
const listing = (tree) => async (dir) => new Map((tree[dir] || []).map((e) => [e.name, e]))
const file = (name, folder = 'Photos') => ({ path: `/local/${name}`, name, targetPath: `${folder}/${name}` })

test('small folder stays flat', async () => {
  const out = await assignLocations([file('a.jpg'), file('b.jpg')], 'Photos', listing({
    Photos: [fileEntry('Photos/old.jpg')],
  }))
  assert.deepEqual(out.map((f) => f.targetPath), ['Photos/a.jpg', 'Photos/b.jpg'])
})

test('700 existing + 500 new: new files go to part-001', async () => {
  const tree = {
    Photos: Array.from({ length: 700 }, (_, i) => fileEntry(`Photos/old${i}.jpg`)),
  }
  const out = await assignLocations(
    Array.from({ length: 500 }, (_, i) => file(`new${i}.jpg`)),
    'Photos',
    listing(tree)
  )
  assert.equal(out.length, 500)
  assert.ok(out.every((f) => f.targetPath.startsWith('Photos/part-001/')))
})

test('next 500 fills part-001 to 900, then creates part-002', async () => {
  const tree = {
    Photos: [
      dirEntry('part-001', 'Photos/part-001'),
      ...Array.from({ length: 700 }, (_, i) => fileEntry(`Photos/old${i}.jpg`)),
    ],
    'Photos/part-001': Array.from({ length: 500 }, (_, i) => fileEntry(`Photos/part-001/new${i}.jpg`)),
  }
  const out = await assignLocations(
    Array.from({ length: 500 }, (_, i) => file(`next${i}.jpg`)),
    'Photos',
    listing(tree)
  )
  assert.equal(out.filter((f) => f.targetPath.includes('/part-001/')).length, 400)
  assert.equal(out.filter((f) => f.targetPath.includes('/part-002/')).length, 100)
})

test('files already on GitHub keep their location', async () => {
  const tree = {
    Photos: [dirEntry('part-001', 'Photos/part-001'), fileEntry('Photos/flat.jpg')],
    'Photos/part-001': [fileEntry('Photos/part-001/in-part.jpg')],
  }
  const out = await assignLocations([file('in-part.jpg'), file('flat.jpg')], 'Photos', listing(tree))
  assert.deepEqual(out.map((f) => f.targetPath), [
    'Photos/part-001/in-part.jpg',
    'Photos/flat.jpg',
  ])
})

test('first upload of 1604 files splits 900/704', async () => {
  const out = await assignLocations(
    Array.from({ length: 1604 }, (_, i) => file(`p${String(i).padStart(4, '0')}.jpg`)),
    'Photos',
    listing({})
  )
  assert.equal(out.filter((f) => f.targetPath.startsWith('Photos/part-001/')).length, 900)
  assert.equal(out.filter((f) => f.targetPath.startsWith('Photos/part-002/')).length, 704)
})

test('once parts exist, new files keep going into them', async () => {
  const tree = {
    Photos: [dirEntry('part-001', 'Photos/part-001'), dirEntry('part-002', 'Photos/part-002')],
    'Photos/part-001': [fileEntry('Photos/part-001/a.jpg')],
    'Photos/part-002': [],
  }
  const out = await assignLocations([file('z.jpg')], 'Photos', listing(tree))
  assert.equal(out[0].targetPath, 'Photos/part-001/z.jpg')
})
