import { pathOf, type AddressSource, type FieldCheck, type ItemPaths, type PublishedAddress, type ShadeModule } from '@shadestack/module-sdk/server'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { NOTES } from '../shared/collections.ts'
import { exampleNotes as notes } from './collections.generated.sql.ts'
import { exampleHolds } from './tables.sql.ts'

const labelOf = (value: unknown): string => (value && typeof value === 'object' && 'label' in value && typeof value.label === 'string' ? value.label : '')

/** `example:card`: a card is `{ label }`, trimmed; the label is needed to publish, not for a draft. */
export const cardCheck: FieldCheck = {
  check: (value, context) => {
    const card = { label: labelOf(value).trim() }
    return { value: card, issues: context.mode === 'publish' && !card.label ? [{ path: 'label', message: 'A card needs a label' }] : [] }
  },
  empty: () => ({ label: '' }),
  changes: () => ({ changes: [], more: 0 })
}

export const cardText = labelOf

/** Published notes live at `/notes/<slug>`. */
export const noteAddresses: AddressSource = {
  name: 'example.notes',
  covers: slug => slug === NOTES,
  list: async (ctx, languages) => {
    const rows = await ctx.db.select().from(notes).where(and(eq(notes.status, 'published')))
    return rows.flatMap((row): PublishedAddress[] => {
      if (row.slug === null) return []
      const slug = `notes/${row.slug}`
      const published = (row.publishedAt ?? new Date(0)).toISOString()
      return [{ collection: NOTES, id: row.id, locale: languages.default, slug, path: pathOf(languages, languages.default, slug), title: row.title ?? '', noindex: false, publishedAt: published, updatedAt: row.updatedAt.toISOString() }]
    })
  }
}

export const noteItemPaths: ItemPaths = async (_db, collection) => (collection === NOTES ? slug => `/notes/${slug}` : null)

/** The versions this module holds: core's retention keeps them. Content reads the table named in `tables`, and no other. */
export const keptVersions: NonNullable<ShadeModule['keptVersions']> = {
  tables: [exampleHolds],
  versions: (db, collection, entryId) => db.select({ id: sql<string>`lower(${exampleHolds.versionId}::text)` }).from(exampleHolds)
    .where(and(eq(exampleHolds.collection, collection), entryId ? inArray(exampleHolds.entryId, [entryId]) : undefined))
}
