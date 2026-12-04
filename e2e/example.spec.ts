import { createHmac, randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { createTeamMember, onDatabase, setUpEmail } from '@shadestack/e2e/helpers'

/*
 * Each part of the manifest through the running API, signed in as the test admin unless a test says otherwise: fire the
 * request, check what comes back. The tests run in order on one instance; `example-guest` (testing/) is the other side
 * of what modules share. What no endpoint reaches is in test/server/.
 */
const stamp = Date.now()
const SECRET = `whsec_${Buffer.from(`example secret ${stamp}`).toString('base64')}`
const PASSWORD = 'een-lang-wachtwoord'

const enable = async (api: APIRequestContext, name: string, enabled = true) =>
  api.put(`/api/packages/catalog/${name}/enabled`, { data: { enabled } })

const mark = async (api: APIRequestContext, key: string) =>
  ((await (await api.get(`/api/packages/example/marks/${encodeURIComponent(key)}`)).json()) as { mark: unknown }).mark

/** Waits for background work to leave its mark. */
const marked = (api: APIRequestContext, key: string) =>
  expect.poll(() => mark(api, key), { message: key, timeout: 30_000 }).toMatchObject({ by: 'example' })

const addItem = async (api: APIRequestContext, name: string) => {
  const added = await api.post('/api/packages/example/items', { data: { name } })
  expect(added.status(), await added.text()).toBe(200)
  return ((await added.json()) as { id: string }).id
}

const token = async (api: APIRequestContext, data: Record<string, unknown>) => {
  const made = await api.post('/api/tokens', { data })
  expect(made.ok(), await made.text()).toBe(true)
  return ((await made.json()) as { raw: string }).raw
}

// The module needs accounts, and accounts need email, before it can be switched on.
test.beforeEach(async ({ page }) => {
  await setUpEmail(page.request)
  expect((await page.request.put('/api/accounts/settings', { data: { enabled: true } })).ok()).toBe(true)
  for (const name of ['example', 'example-guest']) {
    const on = await enable(page.request, name)
    expect(on.ok(), await on.text()).toBe(true)
  }
})

test('is installed as a signed package, with its capabilities, its own tables and its health', async ({ page }) => {
  expect(await (await page.request.get('/api/packages/trust')).text()).toContain('shade-e2e-plugins')
  const capabilities = await (await page.request.get('/api/packages/capabilities/example')).text()
  expect(capabilities).toContain('webhooks')
  expect(await (await page.request.get('/api/packages/health')).text()).toContain('example')
  expect((await page.request.get('/api/packages/example/items')).status()).toBe(200)
})

test('shows its items on its admin screen', async ({ page }) => {
  const name = `Screen ${stamp}`
  await addItem(page.request, name)
  await page.goto('/modules/example/items')
  await expect(page.getByTestId('example-items')).toContainText(name)
})

test('keeps its settings, the secrets never read back', async ({ page }) => {
  const saved = await page.request.put('/api/packages/catalog/example/settings', { data: { values: { greeting: 'Hallo', hookSecret: SECRET, clientId: 'example-client', clientSecret: 'example-client-secret' } } })
  expect(saved.ok(), await saved.text()).toBe(true)
  const listed = await (await page.request.get('/api/packages/catalog')).text()
  expect(listed).toContain('Hallo')
  expect(listed).not.toContain(SECRET)
  expect(listed).not.toContain('example-client-secret')
})

test('starts its OAuth connection at the provider', async ({ page }) => {
  const started = await page.request.post('/api/packages/oauth/example/provider/start', { data: {} })
  expect(started.ok(), await started.text()).toBe(true)
  expect(await started.text()).toContain('https://auth.example.test/authorize')
})

test('runs its job, tells a plugin that listens, and asks for a rebuild', async ({ page }) => {
  const id = await addItem(page.request, `Job ${stamp}`)
  await marked(page.request, `tallied:${id}`)
  await expect.poll(async () => ((await (await page.request.get(`/api/packages/example-guest/heard/${id}`)).json()) as { mark: unknown }).mark, { timeout: 30_000 }).toEqual({ heard: true })
  // The rebuild step runs as the module, with the reasons gathered.
  await expect.poll(() => mark(page.request, 'rebuilt'), { timeout: 30_000 }).toHaveProperty('reasons')
})

test('runs its process, thread task and data migration, and lists its schedule', async ({ page }) => {
  await marked(page.request, 'watching')
  expect(await (await page.request.get('/api/packages/health')).text()).toContain('tidy')
  expect(await (await page.request.post('/api/packages/example/double', { data: { n: 21 } })).json()).toEqual({ status: 'done', result: { doubled: 42 } })
  expect(await (await page.request.get('/api/packages/processes?plugin=example')).text()).toContain('watch')
  // It waits while the module is off, and goes on once it is switched on.
  await expect.poll(async () => (await page.request.get('/api/data-migrations')).json(), { timeout: 60_000 }).toMatchObject([{ id: 'example:recount', version: 1, state: 'done' }])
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
    expect(await (await page.request.get('/api/packages/example/items')).text()).not.toContain(`Mine ${stamp}`)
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
    expect((await editor.get('/api/packages/example/items')).status()).toBe(200)
    expect((await editor.post('/api/packages/example/items', { data: { name: 'No' } })).status()).toBe(403)
    expect((await editor.post('/api/packages/example/double', { data: { n: 1 } })).status()).toBe(403)
  } finally {
    await editor.dispose()
  }
})

test('takes a signed webhook, and only a signed one', async ({ page }) => {
  expect((await page.request.put('/api/packages/catalog/example/settings', { data: { values: { hookSecret: SECRET } } })).ok()).toBe(true)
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
  const asked = await (await page.request.get('/api/packages/example-guest/ask')).json()
  expect(asked).toMatchObject({ count: { items: expect.any(Number) }, greetings: [['hello']] })
})

test('reports its data, and stays on while a plugin requires it', async ({ page }) => {
  expect(await (await page.request.get('/api/packages/catalog/example/export')).text()).toContain('example_items')
  const refused = await enable(page.request, 'example', false)
  expect(refused.ok()).toBe(false)
  expect(await refused.text()).toContain('example-guest')
  expect((await enable(page.request, 'example-guest', false)).ok()).toBe(true)
  expect((await enable(page.request, 'example', false)).ok()).toBe(true)
  expect((await page.request.get('/api/packages/example/items')).status()).toBe(404)
})

const readToken = async (api: APIRequestContext) => ({ authorization: `Bearer ${await token(api, { name: `Read ${randomUUID()}`, kind: 'read' })}` })

/** A visitor of the site: no admin session, the site's origin. */
const visitorOf = async (api: APIRequestContext, playwright: { request: { newContext: (options: object) => Promise<APIRequestContext> } }, baseURL: string | undefined) => {
  const origin = new URL(((await (await api.get('/api/settings')).json()) as { siteUrl: string }).siteUrl).origin
  return playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin }, storageState: { cookies: [], origins: [] } })
}

test('warns from its guard, which reads its own rows, and keeps a mark from its enable and disable hooks', async ({ page }) => {
  await addItem(page.request, `Guarded ${stamp}`)
  expect(await (await page.request.get('/api/packages/catalog/example/impact')).text()).toContain('It still has items.')
  // `by: null`: the hooks act with the admin's rights, in a context made for the module.
  expect(await mark(page.request, 'enabled')).toEqual({ by: null })
  expect(await mark(page.request, 'disabled')).toEqual({ by: null })
})

test('shows what it adds to the policies: the admin’s frames and the site’s sources, with its alert', async ({ page }) => {
  const screen = await page.request.get('/settings')
  expect(screen.headers()['content-security-policy']).toContain('https://preview.example.org')
  expect(await (await page.request.get('/api/v1/content/site', { headers: await readToken(page.request) })).text()).toContain('https://map.example.org')
  expect(await (await page.request.get('/api/errors/alert-rules')).text()).toContain('example:refused-items')
})

test('previews its set on a frontend, and gives its published notes their addresses', async ({ page }) => {
  const made = await page.request.post('/api/frontends', { data: { name: `Preview ${stamp}`, address: `https://preview-${stamp}.example.org`, previewPath: '/preview' } })
  expect(made.ok(), await made.text()).toBe(true)
  const frontend = (await made.json()) as { id?: string, frontend?: { id: string } }
  const link = await page.request.post('/api/packages/example/previews', { data: { frontendId: frontend.id ?? frontend.frontend!.id } })
  expect(link.ok(), await link.text()).toBe(true)
  const { token: preview } = (await link.json()) as { token: string }
  const headers = await readToken(page.request)
  expect(await (await page.request.get(`/api/v1/content/preview?token=${encodeURIComponent(preview)}`, { headers })).text()).toContain('Example notes')

  // `paths`: the data source's items carry their path, and switching off counts the pages that would go.
  const slug = `page-${stamp}`
  const created = await page.request.post('/api/collections/example-notes', { data: { data: { title: 'A page', slug, card: { label: 'Page' } } } })
  expect(created.ok(), await created.text()).toBe(true)
  expect((await page.request.post(`/api/collections/example-notes/${((await created.json()) as { id: string }).id}/publish`, { data: {} })).ok()).toBe(true)
  await expect.poll(async () => (await page.request.get('/api/v1/content/data/collection:example-notes', { headers })).text()).toContain(`/notes/${slug}`)
  const impact = (await (await page.request.get('/api/packages/catalog/example/impact')).json()) as { itemPages: number }
  expect(impact.itemPages).toBeGreaterThan(0)
})

test('lists its items as uses of a media item', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')
  const uploaded = await page.request.post('/api/media', { multipart: { file: { name: `dot-${stamp}.png`, mimeType: 'image/png', buffer: png } } })
  expect(uploaded.ok(), await uploaded.text()).toBe(true)
  const [media] = (await uploaded.json()) as [{ id: string }]
  expect((await page.request.post('/api/packages/example/items', { data: { name: `Pictured ${stamp}`, imageId: media.id } })).ok()).toBe(true)
  expect(await (await page.request.get(`/api/media/${media.id}/usage`)).text()).toContain(`Pictured ${stamp}`)
})

test('feeds the One-Stop-Shop report, hears of a failure, and reads what others contribute and share', async ({ page, playwright, baseURL }) => {
  const report = (await (await page.request.get('/api/tax/oss?quarter=2026-Q4')).json()) as { sources: string[] }
  expect(report.sources).toContain('example')
  expect((await page.request.post('/api/packages/example/fail', { data: {} })).status()).toBe(500)
  await expect.poll(() => mark(page.request, 'forwarded'), { timeout: 30_000 }).toMatchObject({ message: expect.stringContaining('on purpose') })
  // `accepts`: the guest's tips. `shares`: the guest reads the notes, and checks the shared role's ability.
  expect(await (await page.request.get('/api/packages/example/tips')).text()).toContain('Read the README')
  const notes = await page.request.get('/api/packages/example-guest/notes')
  expect(notes.ok(), await notes.text()).toBe(true)
  const visitor = await visitorOf(page.request, playwright, baseURL)
  try {
    const email = `sam-${stamp}@voorbeeld.test`
    expect((await visitor.post('/api/v1/account/sign-up', { data: { name: 'Sam Voorbeeld', email, password: PASSWORD } })).ok()).toBe(true)
    await onDatabase(sql => sql.unsafe('update account_logins set email_verified = true where email = $1', [email]))
    expect((await visitor.post('/api/v1/account/sign-in', { data: { email, password: PASSWORD } })).ok()).toBe(true)
    const look = await visitor.get('/api/v1/account/example-guest/look')
    expect(await look.text()).toContain('example:member')
  } finally {
    await visitor.dispose()
  }
})

test('serves a signed link of its purpose, which works once', async ({ page, playwright, baseURL }) => {
  const issued = await page.request.post('/api/packages/example/links', { data: {} })
  expect(issued.ok(), await issued.text()).toBe(true)
  const { token: secret } = (await issued.json()) as { token: string }
  const link = { owner: 'example', purpose: 'confirm', token: secret }
  const visitor = await visitorOf(page.request, playwright, baseURL)
  try {
    expect(await (await visitor.post('/api/v1/account/links/peek', { data: link })).json()).toMatchObject({ status: 'open', title: 'Confirm' })
    expect(await (await visitor.post('/api/v1/account/links/redeem', { data: link })).json()).toMatchObject({ status: 'closed', title: 'Confirmed' })
    expect(await (await visitor.post('/api/v1/account/links/redeem', { data: link })).text()).not.toContain('"closed"')
  } finally {
    await visitor.dispose()
  }
})

test('streams its realtime route again when its event changes the topic', async ({ page, baseURL }) => {
  const origin = new URL(((await (await page.request.get('/api/settings')).json()) as { siteUrl: string }).siteUrl).origin
  const stop = new AbortController()
  // Node's own fetch: Playwright's waits for an answer to end, and a stream does not.
  const stream = await fetch(`${baseURL}/api/v1/account/example/count`, { headers: { accept: 'text/event-stream', origin }, signal: stop.signal })
  expect(stream.headers.get('content-type')).toContain('text/event-stream')
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  let heard = ''
  const reading = (async () => {
    for (let part = await reader.read(); !part.done; part = await reader.read()) heard += part.value
  })().catch(() => {})
  try {
    await expect.poll(() => heard, { timeout: 10_000 }).toContain('\n')
    await addItem(page.request, `Live ${stamp}`)
    await expect.poll(() => heard, { timeout: 30_000 }).toContain('changed')
  } finally {
    stop.abort()
    await reading
  }
})

test('keeps the versions it holds when retention runs, and purges its own old holds', async ({ page }) => {
  const notes = '/api/collections/example-notes'
  const created = await page.request.post(notes, { data: { data: { title: 'First', slug: `kept-${stamp}`, card: { label: 'Kept' } } } })
  expect(created.ok(), await created.text()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  // Three versions, all made years ago; the oldest two are neither the latest nor published.
  const [held, loose] = await onDatabase(async (sql) => {
    for (const title of ['Second', 'Third']) {
      await sql.unsafe(`insert into example_notes_versions select (jsonb_populate_record(v, jsonb_build_object('id', gen_random_uuid(), 'title', $2::text))).* from example_notes_versions v where parent_id = $1 limit 1`, [id, title])
    }
    const rows = await sql.unsafe(`select v.id from example_notes_versions v where parent_id = $1 and v.id not in (select latest_version_id from example_notes where id = $1)`, [id])
    await sql.unsafe(`update example_notes_versions set version_created_at = now() - interval '3 years' where parent_id = $1`, [id])
    const [first, second] = rows.map(row => String(row.id))
    await sql.unsafe(`insert into example_holds (collection, entry_id, version_id) values ('example-notes', $1, $2)`, [id, first!])
    await sql.unsafe(`insert into example_holds (collection, entry_id, version_id, created_at) values ('example-notes', $1, gen_random_uuid(), now() - interval '1 year')`, [id])
    return [first!, second!]
  })
  const ran = await page.request.post('/api/retention/run', { data: {} })
  expect(ran.ok(), await ran.text()).toBe(true)
  await onDatabase(async (sql) => {
    const left = (await sql.unsafe('select id from example_notes_versions where parent_id = $1', [id])).map(row => String(row.id))
    expect(left).toContain(held)
    expect(left).not.toContain(loose)
    // The old hold is gone (`retention`), the new one stays.
    expect(await sql.unsafe('select 1 from example_holds where entry_id = $1', [id])).toHaveLength(1)
  })
})

/** The authenticator app's code for a two-factor secret (RFC 6238). */
function totp(secret: string, at = Date.now()): string {
  let bits = ''
  for (const char of secret.replace(/=+$/, '').toUpperCase()) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0')
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const hmac = createHmac('sha1', Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)))).update(counter).digest()
  return String((hmac.readUInt32BE(hmac[hmac.length - 1]! & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

test('writes its own files into the instance export', async ({ page, playwright, baseURL }) => {
  const exported = `Exported ${stamp}`
  await addItem(page.request, exported)
  // The export asks an admin with a second factor to sign in again: one of their own, so the test admin stays as it is.
  const email = `ada-${stamp}@voorbeeld.test`
  await createTeamMember(page.request, { email, name: 'Ada Admin', role: 'admin', password: PASSWORD })
  const admin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'origin': new URL(baseURL!).origin, 'x-forwarded-for': '198.51.100.78' }, storageState: { cookies: [], origins: [] } })
  try {
    expect((await admin.post('/api/auth/login', { data: { email, password: PASSWORD } })).ok()).toBe(true)
    const started = await admin.post('/api/me/two-factor/start', { data: { password: PASSWORD } })
    expect(started.ok(), await started.text()).toBe(true)
    const text = await started.text()
    const secret = /secret=([A-Z2-7]+)/.exec(text)?.[1] ?? (JSON.parse(text) as { secret: string }).secret
    const confirmed = await admin.post('/api/me/two-factor/confirm', { data: { code: totp(secret) } })
    expect(confirmed.ok(), await confirmed.text()).toBe(true)
    const again = await admin.post('/api/instance/data/instance/confirm', { data: { password: PASSWORD, code: totp(secret, Date.now() + 30_000), options: {} } })
    expect(again.ok(), await again.text()).toBe(true)
    const { ticket } = (await again.json()) as { ticket: string }
    const tar = await admin.post('/api/instance/data/instance', { form: { ticket } })
    expect(tar.status()).toBe(200)
    const body = (await tar.body()).toString('utf8')
    expect(body).toContain('items.json')
    expect(body).toContain(exported)
  } finally {
    await admin.dispose()
  }
})

// Last: it deletes the module's data.
test('is uninstalled with its data, saying so from its uninstall hook', async ({ page }) => {
  await addItem(page.request, `Last ${stamp}`)
  expect((await enable(page.request, 'example-guest', false)).ok()).toBe(true)
  expect((await enable(page.request, 'example', false)).ok()).toBe(true)
  for (const name of ['example-guest', 'example']) {
    const gone = await page.request.post(`/api/packages/catalog/${name}/uninstall`, { data: { confirm: name } })
    expect(gone.ok(), await gone.text()).toBe(true)
  }
  expect(await (await page.request.get('/api/audit?action=example.plugin.removed')).text()).toMatch(/Uninstalled the example with [1-9]\d* items/)
  await onDatabase(async sql => expect(await sql.unsafe('select 1 from example_items')).toHaveLength(0))
})
