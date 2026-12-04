import { callModule, defineModule, listEntries, moduleContributions, moduleKv } from '@shadestack/module-sdk/server'
import * as z from 'zod'
import { EXAMPLE_CALLS } from '../../shared/calls.ts'

/**
 * The other side of the example, for its tests: a module never hears its own event, and what modules share takes two.
 * It requires the example, calls it, takes its greetings, hands it tips and listens to `example.item.added`.
 */
export default defineModule({
  name: 'example-guest',
  version: '0.1.0',
  shade: '^0.1.0-next.0',
  description: 'Test only: the other side of the example plugin.',
  requires: { example: '^0.1.0' },
  accepts: { greetings: z.array(z.string()) },
  contributes: { example: { tips: ['Read the README'] } },
  capabilities: { http: {}, subscribe: {}, accounts: {}, content: {}, kv: { data: { purpose: 'What it heard', personal: 'none' } } },
  // The example's shared collection and shared account role (`shares`).
  uses: ['content.read', 'collections.example-notes.read'],
  on: { 'example.item.added': async (ctx, event) => moduleKv(ctx).set(`heard:${event.subject.id}`, { heard: true }) },
  server: {
    routes: [
      { method: 'GET', path: '/heard/:id', handler: async (ctx, request) => ({ mark: await moduleKv(ctx).get(`heard:${request.params.id}`) }) },
      { method: 'GET', path: '/notes', handler: async ctx => listEntries(ctx, 'example-notes', {}) },
      { method: 'GET', path: '/look', auth: { account: 'example:look' }, handler: async (_ctx, request) => ({ roles: request.account?.roles }) },
      { method: 'GET', path: '/ask', handler: async ctx => ({ count: await callModule(ctx, 'example', EXAMPLE_CALLS, 'count', {}), greetings: moduleContributions('example-guest', 'greetings').map(from => from.value) }) }
    ]
  }
})
