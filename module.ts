import {
  assertCan, createSetPreview, defineModule, defineModuleCalls, defineMcpTool, inTransaction, issueLink, parseInput, moduleContributions, moduleKv, recordAudit,
  runThreadTask, type ModuleRequest, type ServiceContext
} from '@shadestack/module-sdk/server'
import { lt } from 'drizzle-orm'
import * as z from 'zod'
import { collectionTables } from './server/collections.generated.sql.ts'
import { cardCheck, cardText, keptVersions, noteAddresses, noteItemPaths } from './server/content.ts'
import { addItem, countItems, erasePersonal, findPersonal, ItemInput, itemsShowing, listItems, mark, myItems } from './server/items.ts'
import { exampleHolds, exampleItems, exampleProfiles } from './server/tables.sql.ts'
import { ACTIONS } from './shared/actions.ts'
import { EXAMPLE_CALLS } from './shared/calls.ts'
import { exampleNotes, NOTES } from './shared/collections.ts'

const DoubleInput = z.strictObject({ n: z.number() })
const PreviewInput = z.strictObject({ frontendId: z.uuid() })

const byIp = { limit: 60, windowMs: 60_000, key: 'ip' } as const

async function addByTeam(ctx: ServiceContext, request: ModuleRequest) {
  assertCan(ctx.actor, 'example.manage')
  return addItem(ctx, request.body)
}

const untilStopped = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) resolve()
  else signal.addEventListener('abort', () => resolve(), { once: true })
})

/**
 * The complete example: one module that uses every part of the manifest once, as small as each allows. It is for
 * reading and copying, not for a live instance. The README says which part is in which file; the parts are in the
 * order the README gives them.
 */
export default defineModule({
  name: 'example',
  version: '0.1.0',
  shade: '^0.1.0-next.0',
  description: 'The complete example: every part of the manifest once.',

  capabilities: {
    http: {},
    schedule: {},
    kv: { data: { purpose: 'What its job, schedule, listener and hooks did', personal: 'none' } },
    cache: {},
    queue: { queues: { tally: { retries: 2, backoffMs: 1_000, concurrency: 1 } }, data: { purpose: 'Items to count', personal: 'none' } },
    process: { processes: { watch: { mode: 'singleton', stopTimeoutMs: 2_000 } } },
    network: { hosts: ['auth.example.test', 'api.example.test'] },
    files: { maxBytes: 100_000, data: { purpose: 'Files an item came with', personal: 'none' } },
    webhooks: {},
    channels: { kinds: { item: 'An item was added' } },
    subscribe: {},
    realtime: {},
    notify: { methods: ['email'] },
    email: { need: 'optional' },
    accounts: {},
    content: {},
    rebuild: {},
    personalData: {},
    allowedSources: {},
    consent: {},
    sharedCollections: {},
    teamRoles: {},
    adminPlaces: {},
    programs: { names: ['example-model'] }
  },

  // Tables, collections and what content does with them.
  db: { tables: { exampleItems, exampleProfiles, exampleHolds }, migrationsFolder: 'migrations', collectionTables },
  collections: [exampleNotes],
  fieldChecks: { card: cardCheck },
  searchText: { card: cardText },
  saveChecks: { [NOTES]: async (_tx, entry) => (entry.data.title === 'refused' ? [{ path: 'title', message: 'This title is refused' }] : []) },
  publishPrechecks: { [NOTES]: async entry => ({ length: String(entry.data.title ?? '').length }) },
  publishChecks: { [NOTES]: async (_tx, entry) => ((entry.prechecked as { length: number }).length < 3 ? [{ path: 'title', message: 'A published title has at least three letters' }] : []) },
  keptVersions,
  paths: { addresses: [noteAddresses], itemPaths: noteItemPaths },
  previewSets: async (_ctx, subject) => (subject === 'notes' ? { name: 'Example notes', items: [] } : null),
  mediaUsers: itemsShowing,
  dataSources: [{
    name: 'example.items',
    label: 'Example items',
    parameters: [],
    item: [{ kind: 'text', name: 'name', label: 'Name' }],
    resolve: async ctx => (await listItems(ctx)).map(item => ({ id: item.id, data: { name: item.name }, media: {}, links: {} }))
  }],
  read: { routes: [{ path: '/count', summary: 'How many items there are', handler: async ctx => ({ items: await countItems(ctx) }) }] },
  uses: ['content.read', 'rebuild.request'],
  rebuild: async (ctx, { reasons }) => mark(ctx, 'rebuilt', { reasons: [...reasons] }),

  // Routes: public, account, the team's, and a signed webhook.
  server: {
    routes: [
      { method: 'GET', path: '/count', auth: 'public', rateLimit: byIp, answer: z.object({ items: z.number() }), realtime: () => 'items', handler: async ctx => ({ items: await countItems(ctx) }) },
      { method: 'GET', path: '/mine', auth: 'account', handler: (ctx, request) => myItems(ctx, request.account) },
      { method: 'POST', path: '/mine', auth: 'account', doc: { summary: 'Adds an item of the account\'s own', body: ItemInput }, handler: (ctx, request) => addItem(ctx, request.body, request.account) },
      { method: 'GET', path: '/look', auth: { account: 'look' }, handler: async () => ({ looked: true }) },
      { method: 'GET', path: '/items', handler: async (ctx) => {
        assertCan(ctx.actor, 'example.read')
        return listItems(ctx)
      } },
      { method: 'POST', path: '/items', handler: addByTeam },
      // What the work in the background left behind, and the thread task asked for by a request.
      { method: 'GET', path: '/marks/:key', handler: async (ctx, request) => {
        assertCan(ctx.actor, 'example.read')
        return { mark: await moduleKv(ctx).get(request.params.key!) }
      } },
      { method: 'POST', path: '/double', handler: async (ctx, request) => {
        assertCan(ctx.actor, 'example.manage')
        return runThreadTask(ctx, 'double', parseInput(DoubleInput, request.body), { timeoutMs: 10_000 })
      } },
      // A preview link for the set `previewSets` gives, a signed link of the purpose in `links`, what other modules
      // contribute to `accepts`, and a failure for `errorForwarding` to hear of.
      { method: 'POST', path: '/previews', handler: async (ctx, request) => {
        assertCan(ctx.actor, 'example.manage')
        return createSetPreview(ctx, { subject: 'notes', ...parseInput(PreviewInput, request.body) })
      } },
      { method: 'POST', path: '/links', handler: async (ctx) => {
        assertCan(ctx.actor, 'example.manage')
        return issueLink(ctx, { purpose: 'confirm', subject: 'example', expiresInMs: 60 * 60_000 })
      } },
      { method: 'GET', path: '/tips', handler: async (ctx) => {
        assertCan(ctx.actor, 'example.read')
        return { tips: moduleContributions('example', 'tips') }
      } },
      { method: 'POST', path: '/fail', handler: async (ctx) => {
        assertCan(ctx.actor, 'example.manage')
        throw new Error('The example failed on purpose')
      } },
      { method: 'POST', path: '/hook', auth: 'public', rateLimit: byIp, webhook: { scheme: 'standard', secret: 'hookSecret' }, handler: async ctx => mark(ctx, 'hooked') }
    ]
  },

  // Who may do what.
  permissions: {
    actions: ACTIONS,
    grants: { editor: ['example.read'], ai: ['example.read'] },
    roles: { keeper: { label: 'example.title', required: ['example.read'], actions: ['example.manage'] } }
  },
  accounts: {
    roles: { member: { default: true, can: ['look'] } },
    profile: { table: 'example_profiles', column: 'account_id' }
  },

  // Settings, the admin and the site.
  settings: {
    fields: [
      { kind: 'text', name: 'greeting', label: 'Greeting', maxLength: 80 },
      { kind: 'text', name: 'hookSecret', label: 'Webhook signing secret' },
      { kind: 'text', name: 'clientId', label: 'OAuth client id' },
      { kind: 'text', name: 'clientSecret', label: 'OAuth client secret' }
    ],
    secrets: ['hookSecret', 'clientSecret']
  },
  oauth: {
    provider: { authorizeUrl: 'https://auth.example.test/authorize', tokenUrl: 'https://auth.example.test/token', revokeUrl: 'https://auth.example.test/revoke', scopes: ['profile.read'], clientId: 'clientId', clientSecret: 'clientSecret' }
  },
  admin: {
    locales: 'admin/locales',
    pages: [{ path: '/modules/example/items', name: 'example-items', file: 'admin/ItemsPage.vue' }],
    sidebar: [{ label: 'example.sidebar', icon: 'i-lucide-box', to: '/modules/example/items', requires: 'example.read' }]
  },
  adminFrames: async () => ['https://preview.example.org'],
  allowedSources: { site: { frame: ['https://map.example.org'] } },
  consent: {
    categories: [{ key: 'map', label: 'consent.map.label', description: 'consent.map.description', purpose: 'consent.map.purpose', hosts: ['https://map.example.org'], privacyUrl: 'https://map.example.org/privacy' }],
    head: 'map'
  },
  emailTemplates: { 'item-added': { placeholders: [{ name: 'name', required: true }] } },
  links: {
    purposes: {
      confirm: {
        view: async () => ({ status: 'open', language: 'en', title: 'Confirm', text: ['Confirm the item.'] }),
        redeem: async (_ctx, link) => ({ status: (await link.use(_ctx)) ? 'closed' : 'invalid', language: 'en', title: 'Confirmed', text: [] })
      }
    }
  },
  mcp: {
    tools: [defineMcpTool({ name: 'example_list_items', description: 'Lists the example items', action: 'example.read', readOnly: true, input: z.object({}), handler: ctx => listItems(ctx) })]
  },

  // Work in the background, and events.
  emits: { 'item.added': { description: 'An item was added', external: true } },
  on: { 'entries.entry.published': async (ctx, event) => mark(ctx, `heard:${event.subject.id}`) },
  realtime: { events: { 'example.item.added': () => 'items' } },
  jobs: [{ name: 'tally', run: async (ctx, data) => mark(ctx, `tallied:${(data as { item: string }).item}`) }],
  schedules: [{ name: 'tidy', intervalMs: 60 * 60_000, run: async ctx => mark(ctx, 'tidied') }],
  processes: [{ name: 'watch', run: async (ctx, signal) => {
    await mark(ctx, 'watching')
    await untilStopped(signal)
  } }],
  threadTasks: { double: input => ({ doubled: (input as { n: number }).n * 2 }) },
  dataMigrations: { recount: { version: 1, pauseMs: 0, run: async ctx => ({ cursor: null, done: true, processed: await countItems(ctx), total: await countItems(ctx) }) } },
  contractAfter: { recount: 1 },

  // What the instance asks of every module's data.
  personalData: [{
    key: 'items',
    label: 'Example items',
    tables: [exampleItems, exampleProfiles],
    accounts: true,
    contacts: true,
    find: (ctx, _email, accountIds, contactIds) => findPersonal(ctx, accountIds, contactIds),
    erase: (ctx, _email, accountIds, contactIds) => erasePersonal(ctx, accountIds, contactIds)
  }],
  retention: [{ key: 'holds', label: 'Example holds', defaultDays: 30, minDays: 1, purge: async (db, before) => (await db.delete(exampleHolds).where(lt(exampleHolds.createdAt, before)).returning({ id: exampleHolds.id })).length }],
  export: async (ctx, write) => write('items.json', JSON.stringify(await listItems(ctx))),
  taxSales: async () => [],
  alerts: { rules: [{ name: 'refused-items', title: { en: 'Many refused items', nl: 'Veel geweigerde items' }, help: { en: 'Check who is adding items.', nl: 'Kijk wie items toevoegt.' }, burst: { action: 'example.item.refused', count: 20, windowMinutes: 5 } }] },
  // `declined`: SHADE sends the error on itself, if the operator set that up.
  errorForwarding: { forward: async (ctx, error) => {
    await mark(ctx, 'forwarded', { message: error.message })
    return 'declined'
  } },

  // Its life and its health.
  guards: async ctx => ((await countItems(ctx)) ? [{ level: 'warn', message: 'It still has items.' }] : []),
  health: async ctx => ({ ok: true, note: `${await countItems(ctx)} items` }),
  onEnable: async ctx => mark(ctx, 'enabled'),
  onDisable: async ctx => mark(ctx, 'disabled'),
  // Its key-value store goes with the uninstall: what it leaves behind is an audit entry.
  onUninstall: async ctx => inTransaction(ctx, async tx => recordAudit(tx.db, tx, { action: 'example.plugin.removed', targetType: 'package', targetId: 'example', summary: `Uninstalled the example with ${await countItems(tx)} items` })),
  onSecretsRotated: async ctx => ((await moduleKv(ctx).get('enabled')) ? 1 : 0),

  // Between modules: what it shares, offers, takes and hands over. `requires` is the other side, in its test's guest.
  shares: { collections: [NOTES], accountRoles: ['member'] },
  provides: defineModuleCalls(EXAMPLE_CALLS, { count: async ctx => ({ items: await countItems(ctx) }) }),
  accepts: { tips: z.array(z.string().max(80)).max(10) },
  contributes: { 'example-guest': { greetings: ['hello'] } }
})
