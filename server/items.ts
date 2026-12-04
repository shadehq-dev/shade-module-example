import {
  emit, enqueueJob, findOrAddContact, inTransaction, ownedBy, parseInput, moduleKv, requestRebuild, type ModuleAccount, type ServiceContext, type ShadeModule
} from '@shadestack/module-sdk/server'
import { count, desc, eq, sql } from 'drizzle-orm'
import * as z from 'zod'
import { exampleItems, exampleProfiles } from './tables.sql.ts'

export const ItemInput = z.strictObject({ name: z.string().trim().min(1).max(200), email: z.email().optional(), imageId: z.uuid().optional() })

export async function countItems(ctx: ServiceContext): Promise<number> {
  const [row] = await ctx.db.select({ total: count() }).from(exampleItems)
  return row?.total ?? 0
}

export const listItems = (ctx: ServiceContext) =>
  ctx.db.select({ id: exampleItems.id, name: exampleItems.name }).from(exampleItems).orderBy(desc(exampleItems.createdAt))

/**
 * Adds an item in one transaction with its event (`example.item.added`) and its queued job (`tally`), so neither is
 * lost nor sent for a row that was rolled back. An address becomes core's contact; the item refers to it.
 */
export async function addItem(ctx: ServiceContext, body: unknown, account?: ModuleAccount): Promise<{ id: string }> {
  const input = parseInput(ItemInput, body)
  const id = await inTransaction(ctx, async (tx) => {
    const email = input.email ?? account?.email
    const contactId = email ? await findOrAddContact(tx, { email }) : null
    const [row] = await tx.db.insert(exampleItems).values({ name: input.name, imageId: input.imageId ?? null, contactId, accountId: account?.id ?? null }).returning({ id: exampleItems.id })
    await emit(tx, 'item.added', { type: 'item', id: row!.id }, { name: input.name })
    await enqueueJob(tx, 'tally', { item: row!.id }, { key: `item:${row!.id}` })
    return row!.id
  })
  requestRebuild(ctx, 'an example item was added')
  return { id }
}

/** The items that show a media item: SHADE lists them as its uses (manifest `mediaUsers`). */
export const itemsShowing: NonNullable<ShadeModule['mediaUsers']> = async (db, mediaId) =>
  (await db.select({ name: exampleItems.name }).from(exampleItems).where(eq(exampleItems.imageId, mediaId)))
    .map(item => ({ title: item.name, locations: ['Example item'] }))

/** The signed-in account's own items, never another's. */
export const myItems = (ctx: ServiceContext, account: ModuleAccount | undefined) =>
  ctx.db.select({ id: exampleItems.id, name: exampleItems.name }).from(exampleItems).where(ownedBy(exampleItems.accountId, account))

export const findPersonal = (ctx: ServiceContext, accountIds: readonly string[], contactIds: readonly string[]) =>
  ctx.db.select().from(exampleItems).where(sql`${exampleItems.accountId} = any(${sql.param([...accountIds])}::uuid[]) or ${exampleItems.contactId} = any(${sql.param([...contactIds])}::uuid[])`)

export async function erasePersonal(ctx: ServiceContext, accountIds: readonly string[], contactIds: readonly string[]): Promise<number> {
  const found = await findPersonal(ctx, accountIds, contactIds)
  for (const row of found) await ctx.db.delete(exampleItems).where(eq(exampleItems.id, row.id))
  for (const id of accountIds) await ctx.db.delete(exampleProfiles).where(eq(exampleProfiles.accountId, id))
  return found.length
}

/** Where jobs, schedules and listeners leave a mark in the module's key-value store. */
export const mark = (ctx: ServiceContext, key: string, value: Record<string, unknown> = {}) => moduleKv(ctx).set(key, { by: ctx.actor?.plugin ?? null, ...value })
