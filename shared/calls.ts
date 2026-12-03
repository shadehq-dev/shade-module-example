import type { PluginCallContract } from '@shadestack/plugin-sdk/shared'
import * as z from 'zod'

/** What a plugin that requires this one may ask it (`provides`, `callPlugin`). */
export const EXAMPLE_CALLS = {
  count: { input: z.strictObject({}), answer: z.strictObject({ items: z.number() }), description: 'How many items there are' }
} satisfies PluginCallContract
