import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pluginKv, versionsAwaitingPublish } from '@shadestack/plugin-sdk/server'
import { createEntry, publishEntry, runQueuedJobs, testInstance, type TestInstance } from '@shadestack/plugin-sdk/testing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// The SDK builds, signs (`shade-plugin`) but gives no way to verify: this one check reads SHADE's own.
import { signatureOf } from '../../../../shade/shade/features/plugin-manager/server/signatures.ts'
import example from '../../plugin.ts'
import { exampleHolds, exampleItems } from '../../server/tables.sql.ts'
import { NOTES } from '../../shared/collections.ts'
import guest from '../../testing/example-guest/plugin.ts'

/*
 * What no endpoint shows, on a real database with row-level security. What a request can reach is tested through the
 * running API in `e2e/`.
 */
const folder = fileURLToPath(new URL('../..', import.meta.url))

describe('the example plugin on the server', () => {
  let instance: TestInstance

  beforeAll(async () => {
    instance = await testInstance([example, guest], { pluginDirs: { 'example': folder, 'example-guest': join(folder, 'testing/example-guest') } })
  })
  afterAll(async () => {
    await instance.close()
  })

  const own = () => instance.ctx(null, { plugin: 'example' })

  it('keeps its rows from another owner, who reads none and writes none', async () => {
    await instance.owner.insert(exampleItems).values({ name: 'Seeded' })
    expect(await own().db.select().from(exampleItems)).toHaveLength(1)
    const other = instance.ctx(null, { plugin: 'example-guest' })
    expect(await other.db.select().from(exampleItems)).toEqual([])
    await expect(other.db.insert(exampleItems).values({ name: 'Theirs' })).rejects.toThrow()
    await instance.owner.delete(exampleItems)
  })

  it('tells content which versions it keeps', async () => {
    const admin = instance.ctx('admin')
    const note = await createEntry(admin, NOTES, { data: { title: 'Summer', slug: 'summer', card: { label: 'Sun' } } })
    await publishEntry(admin, NOTES, note.id, {})
    await runQueuedJobs(own())
    expect(await versionsAwaitingPublish(admin.db, NOTES, note.id)).toEqual([])
    const version = '11111111-1111-4111-8111-111111111111'
    await own().db.insert(exampleHolds).values({ collection: NOTES, entryId: note.id, versionId: version })
    expect(await versionsAwaitingPublish(admin.db, NOTES, note.id)).toEqual([version])
    expect(await example.retention![0]!.purge!(own().db as never, new Date(Date.now() + 1000), new Date())).toBe(1)
  })

  // Parts SHADE calls itself, which no endpoint reaches without an outside service or an emailed link: called directly.
  it('answers the parts only SHADE calls', async () => {
    const ctx = own()
    expect(await example.previewSets!(ctx, 'notes')).toMatchObject({ name: 'Example notes' })
    expect(await example.adminFrames!(ctx)).toEqual([])
    expect(await example.mediaUsers!(ctx.db as never, 'none')).toEqual([])
    expect(await example.taxSales!(ctx, {} as never)).toEqual([])
    expect(await example.errorForwarding!.forward(ctx, {} as never)).toBe('declined')
    expect(await example.links!.purposes!.confirm!.view(ctx, {} as never)).toMatchObject({ status: 'open' })
    expect(example.realtime!.events!['example.item.added']!({} as never)).toBe('items')
    // The schedule is due only after an hour; the instance export asks for a second factor.
    await example.schedules![0]!.run(ctx, new AbortController().signal)
    expect(await pluginKv(ctx).get('tidied')).not.toBeNull()
    const written: string[] = []
    await example.export!(ctx, (async (name: string) => void written.push(name)) as never)
    expect(written).toEqual(['items.json'])
    expect(await example.onSecretsRotated!(ctx)).toBe(0)
    await example.onUninstall!(ctx)
  })

  it('builds a package that verifies once signed with a new key, and not once changed', () => {
    const work = mkdtempSync(join(tmpdir(), 'shade-example-'))
    const cli = fileURLToPath(new URL('../../../../shade/shade/plugin-sdk/bin/shade-plugin.mjs', import.meta.url))
    const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { cwd: work, encoding: 'utf8' })
    try {
      run('build', folder, '--out', work)
      const file = join(work, readdirSync(work).find(name => name.endsWith('.json'))!)
      const made = run('keys', '--out', join(work, 'key.pem'))
      run('sign', file, '--name', 'test', '--key', join(work, 'key.pem'))
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      const trusted = [{ name: 'test', publicKey: /[A-Za-z0-9+/]{40,}={0,2}/.exec(made)![0] }]
      expect(signatureOf(pkg, trusted)).toEqual({ status: 'trusted', key: 'test' })
      expect(() => signatureOf({ ...pkg, version: '9.9.9' }, trusted)).toThrow('does not match')
      expect(Object.keys(pkg.files)).toEqual(expect.arrayContaining(['plugin.mjs', 'site/index.ts', 'migrations/meta/_journal.json', 'admin/locales/en.json']))
      expect(Object.keys(pkg.files).some(name => name.startsWith('admin-dist/'))).toBe(true)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }, 180_000)
})
