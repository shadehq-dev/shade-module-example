import { defineCollection } from '@shadestack/plugin-sdk/shared'

export const NOTES = 'example-notes'

/** One collection: a title, an address and a json field this plugin checks (`example:card`). */
export const exampleNotes = defineCollection({
  slug: 'example-notes',
  labels: { singular: 'Note', plural: 'Notes' },
  titleField: 'title',
  slugField: 'slug',
  fields: [
    { kind: 'text', name: 'title', label: 'Title', required: true, maxLength: 200, index: true },
    { kind: 'slug', name: 'slug', label: 'Slug', required: true, allowEmpty: true, unique: true, from: 'title' },
    { kind: 'json', name: 'card', label: 'Card', check: 'example:card' }
  ],
  admin: { group: 'Example', icon: 'i-lucide-sticky-note', listColumns: ['title', 'status', 'updatedAt'] },
  publicApi: {},
  linkable: true,
  // Each published note has a page (manifest `paths`).
  itemPages: true,
  access: { editor: ['read', 'create', 'update', 'publish', 'delete'] }
})
