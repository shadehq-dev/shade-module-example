import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { moduleKv } from '@shadestack/module-sdk/server'
import { testInstance, type TestInstance } from '@shadestack/module-sdk/testing'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// The SDK builds, signs (`shade-module`) but gives no way to verify: this one check reads SHADE's own.
import { signatureOf } from '../../../../shade/shade/modules/packages/packages/server/signatures.ts'
import example from '../../module.ts'
import { exampleItems } from '../../server/tables.sql.ts'
import guest from '../../testing/example-guest/module.ts'

/*
 * What no endpoint shows, on a real database with row-level security. What a request can reach is tested through the
 * running API in `e2e/`.
 */
const folder = fileURLToPath(new URL('../..', import.meta.url))

describe('the example plugin on the server', () => {
  let instance: TestInstance

  beforeAll(async () => {
    instance = await testInstance([example, guest], { moduleDirs: { 'example': folder, 'example-guest': join(folder, 'testing/example-guest') } })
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

  it('is left out by a command until its data migration is done, then asked to seal its own secrets again', async () => {
    await moduleKv(own()).set('enabled', { by: null })
    const [row] = await instance.owner.execute<{ name: string }>(sql`select current_database() as name`)
    const url = new URL(process.env.SHADE_TEST_DATABASE_URL!)
    url.pathname = `/${row!.name}`
    const console = fileURLToPath(new URL('../../../../shade/apps/api/src/console/rotate-secrets.ts', import.meta.url))
    const rotate = () => spawnSync(process.execPath, [console], {
      encoding: 'utf8',
      // MIGRATE_ON_START and DATABASE_OWNER_URL pinned so the repository's .env cannot leak into the child (NODE_ENV
      // is 'development' here for the dev modules): the defaults, as on a machine without a .env. The owner's address
      // names the same database as DATABASE_URL, so the config's same-database check passes whatever .env holds.
      env: { ...process.env, NODE_ENV: 'development', MIGRATE_ON_START: 'false', DATABASE_URL: url.href, DATABASE_OWNER_URL: url.href, REDIS_URL: 'redis://:shade@localhost:6379', APP_SECRET: randomBytes(48).toString('base64'), SHADE_DEV_MODULES: `${folder},${join(folder, 'testing/example-guest')}` }
    })
    // `contractAfter`: this version waits for `recount`, which never ran on this database.
    expect(rotate().stderr).toContain('its data migration recount must be done at version 1 or later first')
    await instance.owner.execute(sql`insert into data_migrations (id, version, state, finished_at) values ('example:recount', 1, 'done', now())`)
    const run = rotate()
    expect(run.stdout, run.stderr).toContain('The example plugin: 1 sealed again.')
  }, 60_000)

  // The one part nothing runs on demand: a schedule is first due after its interval, an hour here.
  it('runs its schedule', async () => {
    await example.schedules![0]!.run(own(), new AbortController().signal)
    expect(await moduleKv(own()).get('tidied')).not.toBeNull()
  })

  it('builds a package that verifies once signed with a new key, and not once changed', () => {
    const work = mkdtempSync(join(tmpdir(), 'shade-example-'))
    const cli = fileURLToPath(new URL('../../../../shade/shade/module-sdk/bin/shade-module.mjs', import.meta.url))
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
      expect(Object.keys(pkg.files)).toEqual(expect.arrayContaining(['module.mjs', 'site/index.ts', 'migrations/meta/_journal.json', 'admin/locales/en.json']))
      expect(Object.keys(pkg.files).some(name => name.startsWith('dash-dist/'))).toBe(true)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }, 180_000)
})
