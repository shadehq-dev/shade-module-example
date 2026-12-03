import { createHmac } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { createTeamMember, onDatabase, setUpEmail } from '@shadestack/e2e/helpers'

/*
 * Each part of the manifest through the running API, signed in as the test admin unless a test says otherwise: fire the
 * request, check what comes back. The tests run in order on one instance; `example-guest` (testing/) is the other side
 * of what plugins share. What no endpoint reaches is in test/server/.
 */
const stamp = Date.now()
const SECRET = `whsec_${Buffer.from(`example secret ${stamp}`).toString('base64')}`
const PASSWORD = 'een-lang-wachtwoord'

const enable = async (api: APIRequestContext, name: string, enabled = true) =>
  api.put(`/api/plugins/catalog/${name}/enabled`, { data: { enabled } })

const mark = async (api: APIRequestContext, key: string) =>
  ((await (await api.get(`/api/plugins/example/marks/${encodeURIComponent(key)}`)).json()) as { mark: unknown }).mark

/** Waits for background work to leave its mark. */
const marked = (api: APIRequestContext, key: string) =>
  expect.poll(() => mark(api, key), { message: key, timeout: 30_000 }).toMatchObject({ by: 'example' })

const addItem = async (api: APIRequestContext, name: string) => {
  const added = await api.post('/api/plugins/example/items', { data: { name } })
  expect(added.status(), await added.text()).toBe(200)
  return ((await added.json()) as { id: string }).id
}

const token = async (api: APIRequestContext, data: Record<string, unknown>) => {
  const made = await api.post('/api/tokens', { data })
  expect(made.ok(), await made.text()).toBe(true)
  return ((await made.json()) as { raw: string }).raw
}

// The plugin needs accounts, and accounts need email, before it can be switched on.
test.beforeEach(async ({ page }) => {
  await setUpEmail(page.request)
  expect((await page.request.put('/api/accounts/settings', { data: { enabled: true } })).ok()).toBe(true)
  for (const name of ['example', 'example-guest']) {
    const on = await enable(page.request, name)
    expect(on.ok(), await on.text()).toBe(true)
  }
})

test('is installed as a signed package, with its capabilities, its own tables and its health', async ({ page }) => {
  expect(await (await page.request.get('/api/plugins/trust')).text()).toContain('shade-e2e-plugins')
  const capabilities = await (await page.request.get('/api/plugins/capabilities/example')).text()
  expect(capabilities).toContain('webhooks')
  expect(await (await page.request.get('/api/plugins/health')).text()).toContain('example')
  expect((await page.request.get('/api/plugins/example/items')).status()).toBe(200)
})

test('shows its items on its admin screen', async ({ page }) => {
  const name = `Screen ${stamp}`
  await addItem(page.request, name)
  await page.goto('/plugins/example/items')
  await expect(page.getByTestId('example-items')).toContainText(name)
})

test('keeps its settings, the secrets never read back', async ({ page }) => {
  const saved = await page.request.put('/api/plugins/catalog/example/settings', { data: { values: { greeting: 'Hallo', hookSecret: SECRET, clientId: 'example-client', clientSecret: 'example-client-secret' } } })
  expect(saved.ok(), await saved.text()).toBe(true)
  const listed = await (await page.request.get('/api/plugins/catalog')).text()
  expect(listed).toContain('Hallo')
  expect(listed).not.toContain(SECRET)
  expect(listed).not.toContain('example-client-secret')
})

test('starts its OAuth connection at the provider', async ({ page }) => {
  const started = await page.request.post('/api/plugins/oauth/example/provider/start', { data: {} })
  expect(started.ok(), await started.text()).toBe(true)
  expect(await started.text()).toContain('https://auth.example.test/authorize')
})

test('runs its job, tells a plugin that listens, and asks for a rebuild', async ({ page }) => {
  const id = await addItem(page.request, `Job ${stamp}`)
  await marked(page.request, `tallied:${id}`)
  await expect.poll(async () => ((await (await page.request.get(`/api/plugins/example-guest/heard/${id}`)).json()) as { mark: unknown }).mark, { timeout: 30_000 }).toEqual({ heard: true })
  // The rebuild step runs as the plugin, with the reasons gathered.
  await expect.poll(() => mark(page.request, 'rebuilt'), { timeout: 30_000 }).toHaveProperty('reasons')
})

test('runs its process, thread task and data migration, and lists its schedule', async ({ page }) => {
  await marked(page.request, 'watching')
  expect(await (await page.request.get('/api/plugins/health')).text()).toContain('tidy')
  expect(await (await page.request.post('/api/plugins/example/double', { data: { n: 21 } })).json()).toEqual({ status: 'done', result: { doubled: 42 } })
  expect(await (await page.request.get('/api/plugins/processes?plugin=example')).text()).toContain('watch')
  await expect.poll(async () => (await page.request.get('/api/data-migrations')).text(), { timeout: 30_000 }).toContain('recount')
})

test('checks and publishes its collection, hears the event, and offers it to readers', async ({ page }) => {
  const notes = '/api/collections/example-notes'
  expect((await page.request.post(notes, { data: { data: { title: 'refused', card: { label: 'x' } } } })).status()).toBe(422)
  const short = await (await page.request.post(notes, { data: { data: { title: 'ab', slug: `ab-${stamp}`, card: { label: 'x' } } } })).json() as { id: string }
  expect((await page.request.post(`${notes}/${short.id}/publish`, { data: {} })).status()).toBe(422)
  const slug = `summer-${stamp}`
  const created = await page.request.post(notes, { data: { data: { title: 'Summer', slug, card: { label: ` Sun${stamp} ` } } } })
  expect(created.ok(), await created.text()).toBe(true)
  const note = await created.json() as { id: string, data: { card: unknown } }
  expect(note.data.card).toEqual({ label: `Sun${stamp}` })
  const published = await page.request.post(`${notes}/${note.id}/publish`, { data: {} })
  expect(published.ok(), await published.text()).toBe(true)
  await marked(page.request, `heard:${note.id}`)
  // `searchText`: the card is found, though no text field holds it.
  await expect.poll(async () => (await page.request.get(`${notes}?search=Sun${stamp}`)).text(), { timeout: 30_000 }).toContain(note.id)

  await addItem(page.request, `Read ${stamp}`)
  const headers = { authorization: `Bearer ${await token(page.request, { name: `Read ${stamp}`, kind: 'read' })}` }
  expect(await (await page.request.get(`/api/v1/content/collections/example-notes/${slug}`, { headers })).text()).toContain('Summer')
  // The read model and the data source.
  expect(await (await page.request.get('/api/v1/content/example/count', { headers })).json()).toMatchObject({ items: expect.any(Number) })
  expect(await (await page.request.get('/api/v1/content/data/example.items', { headers })).text()).toContain(`Read ${stamp}`)
})

test('answers its public and account routes, and keeps an account’s own rows, its contact and its data', async ({ page, playwright, baseURL }) => {
  const site = new URL(((await (await page.request.get('/api/settings')).json()) as { siteUrl: string }).siteUrl).origin
  const visitor = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: site }, storageState: { cookies: [], origins: [] } })
  try {
    expect(await (await visitor.get('/api/v1/account/example/count')).json()).toMatchObject({ items: expect.any(Number) })
    expect((await visitor.get('/api/v1/account/example/mine')).status()).toBe(401)

    const email = `vera-${stamp}@voorbeeld.test`
    expect((await visitor.post('/api/v1/account/sign-up', { data: { name: 'Vera Voorbeeld', email, password: PASSWORD } })).ok()).toBe(true)
    // The link in the confirmation email is never sent here: confirmed in the database.
    await onDatabase(sql => sql.unsafe('update account_logins set email_verified = true where email = $1', [email]))
    expect((await visitor.post('/api/v1/account/sign-in', { data: { email, password: PASSWORD } })).ok()).toBe(true)

    const added = await visitor.post('/api/v1/account/example/mine', { data: { name: `Mine ${stamp}` } })
    expect(added.status(), await added.text()).toBe(200)
    expect(await (await visitor.get('/api/v1/account/example/mine')).json()).toMatchObject([{ name: `Mine ${stamp}` }])
    // The account role `member`, given at sign-up, holds the ability the route asks.
    expect((await visitor.get('/api/v1/account/example/look')).status()).toBe(200)
    // The references into core: the item belongs to the account and to a contact with its address.
    expect(await (await page.request.get(`/api/contacts?search=${encodeURIComponent(email)}`)).text()).toContain(email)
    expect(await (await visitor.get('/api/v1/account/data')).text()).toContain(`Mine ${stamp}`)

    const found = await page.request.post('/api/privacy/find', { data: { email } })
    expect(await found.text()).toContain(`Mine ${stamp}`)
    const erased = await page.request.post('/api/privacy/erase', { data: { email } })
    expect(erased.ok(), await erased.text()).toBe(true)
    expect(await (await page.request.get('/api/plugins/example/items')).text()).not.toContain(`Mine ${stamp}`)
  } finally {
    await visitor.dispose()
  }
})

test('refuses a member without the permission', async ({ page, playwright, baseURL }) => {
  const email = `editor-${stamp}@voorbeeld.test`
  await createTeamMember(page.request, { email, name: 'Eddie Editor', role: 'editor', password: PASSWORD })
  const editor = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'origin': new URL(baseURL!).origin, 'x-forwarded-for': '198.51.100.77' }, storageState: { cookies: [], origins: [] } })
  try {
    expect((await editor.post('/api/auth/login', { data: { email, password: PASSWORD } })).ok()).toBe(true)
    expect((await editor.get('/api/plugins/example/items')).status()).toBe(200)
    expect((await editor.post('/api/plugins/example/items', { data: { name: 'No' } })).status()).toBe(403)
    expect((await editor.post('/api/plugins/example/double', { data: { n: 1 } })).status()).toBe(403)
  } finally {
    await editor.dispose()
  }
})

test('takes a signed webhook, and only a signed one', async ({ page }) => {
  expect((await page.request.put('/api/plugins/catalog/example/settings', { data: { values: { hookSecret: SECRET } } })).ok()).toBe(true)
  const body = JSON.stringify({ hello: stamp })
  const id = `msg_${stamp}`
  const at = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', Buffer.from(SECRET.slice('whsec_'.length), 'base64')).update(`${id}.${at}.${body}`).digest('base64')
  const headers = { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(at), 'webhook-signature': `v1,${signature}` }
  expect((await page.request.post('/api/v1/account/example/hook', { data: body, headers: { ...headers, 'webhook-signature': 'v1,bm8=' } })).ok()).toBe(false)
  expect(await mark(page.request, 'hooked')).toBeNull()
  const taken = await page.request.post('/api/v1/account/example/hook', { data: body, headers })
  expect(taken.status(), await taken.text()).toBe(200)
  await marked(page.request, 'hooked')
})

test('answers its MCP tool', async ({ page, playwright, baseURL }) => {
  const ai = await createTeamMember(page.request, { email: `ai-${stamp}@voorbeeld.test`, name: 'Assistant', role: 'ai' })
  await addItem(page.request, `Bot ${stamp}`)
  const raw = await token(page.request, { name: `Bot ${stamp}`, kind: 'mcp', teamMemberId: ai.id })
  const bot = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { authorization: `Bearer ${raw}`, accept: 'application/json, text/event-stream' }, storageState: { cookies: [], origins: [] } })
  try {
    const answer = await bot.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'example_list_items', arguments: {} } } })
    expect(await answer.text()).toContain(`Bot ${stamp}`)
  } finally {
    await bot.dispose()
  }
})

test('is listed where SHADE looks, and shares with a plugin that requires it', async ({ page }) => {
  expect(await (await page.request.get('/api/email/templates')).text()).toContain('item-added')
  expect(await (await page.request.get('/api/retention')).text()).toContain('Example holds')
  const asked = await (await page.request.get('/api/plugins/example-guest/ask')).json()
  expect(asked).toMatchObject({ count: { items: expect.any(Number) }, greetings: [['hello']] })
})

test('reports its data, and stays on while a plugin requires it', async ({ page }) => {
  expect(await (await page.request.get('/api/plugins/catalog/example/export')).text()).toContain('example_items')
  const refused = await enable(page.request, 'example', false)
  expect(refused.ok()).toBe(false)
  expect(await refused.text()).toContain('example-guest')
  expect((await enable(page.request, 'example-guest', false)).ok()).toBe(true)
  expect((await enable(page.request, 'example', false)).ok()).toBe(true)
  expect((await page.request.get('/api/plugins/example/items')).status()).toBe(404)
})

/*
 * A known gap in SHADE: `guards`, `onEnable` and `onDisable` get the switching admin's context, not the plugin's, so
 * under row-level security the guard sees no row of the plugin's tables and the hooks may not use its key-value store.
 * `test.fail` keeps the run green while that is so, and turns it red once SHADE hands them the plugin's context.
 */
test('warns from its guard and keeps a mark from its enable hook', async ({ page }) => {
  test.fail()
  await addItem(page.request, `Guarded ${stamp}`)
  expect(await (await page.request.get('/api/plugins/catalog/example/impact')).text()).toContain('It still has items.')
  expect(await mark(page.request, 'enabled')).not.toBeNull()
})
