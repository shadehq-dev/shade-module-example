import { defineConfig } from 'drizzle-kit'

// `pnpm db:generate` after changing server/tables.sql.ts or a collection (`pnpm collections` first). Its own tables and
// its collection's, tracked in its own history table; the migrations ship in the package. No database is needed.
export default defineConfig({
  dialect: 'postgresql',
  schema: ['./server/tables.sql.ts', './server/collections.generated.sql.ts'],
  out: './migrations',
  migrations: { table: '__drizzle_migrations_example' },
  strict: true
})
