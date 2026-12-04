import type { ModuleCallContract } from '@shadestack/module-sdk/shared'
import * as z from 'zod'

/** What a module that requires this one may ask it (`provides`, `callModule`). */
export const EXAMPLE_CALLS = {
  count: { input: z.strictObject({}), answer: z.strictObject({ items: z.number() }), description: 'How many items there are' }
} satisfies ModuleCallContract
