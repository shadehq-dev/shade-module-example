import { accountReference, contactReference, createdAt, id } from '@shadestack/module-sdk/server'
import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core'

/** The module's own rows. An item may belong to a contact (an address) and to an account (a signed-in person), and show a media item. */
export const exampleItems = pgTable('example_items', {
  id: id(),
  name: text('name').notNull(),
  contactId: contactReference('contact_id'),
  accountId: accountReference('account_id'),
  imageId: uuid('image_id'),
  createdAt: createdAt()
}, t => [
  index('example_items_contact_id_idx').on(t.contactId),
  index('example_items_account_id_idx').on(t.accountId)
])

/** One row per account that set a nickname (manifest `accounts.profile`). */
export const exampleProfiles = pgTable('example_profiles', {
  accountId: accountReference('account_id').primaryKey(),
  nickname: text('nickname').notNull()
})

/** Versions of entries this module waits to publish: content keeps them from retention (manifest `keptVersions`). */
export const exampleHolds = pgTable('example_holds', {
  id: id(),
  collection: text('collection').notNull(),
  entryId: uuid('entry_id').notNull(),
  versionId: uuid('version_id').notNull(),
  createdAt: createdAt()
})
