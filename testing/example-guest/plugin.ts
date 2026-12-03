import { callPlugin, definePlugin, pluginContributions, pluginKv } from '@shadestack/plugin-sdk/server'
import * as z from 'zod'
import { EXAMPLE_CALLS } from '../../shared/calls.ts'

/**
 * The other side of the example, for its tests: a plugin never hears its own event, and what plugins share takes two.
 * It requires the example, calls it, takes its greetings, hands it tips and listens to `example.item.added`.
 */
export default definePlugin({
  name: 'example-guest',
  version: '0.1.0',
  shade: '^0.1.0',
  description: 'Test only: the other side of the example plugin.',
  requires: { example: '^0.1.0' },
  accepts: { greetings: z.array(z.string()) },
  contributes: { example: { tips: ['Read the README'] } },
  capabilities: { http: {}, subscribe: {}, kv: { data: { purpose: 'What it heard', personal: 'none' } } },
  on: { 'example.item.added': async (ctx, event) => pluginKv(ctx).set(`heard:${event.subject.id}`, { heard: true }) },
  server: {
    routes: [
      { method: 'GET', path: '/heard/:id', handler: async (ctx, request) => ({ mark: await pluginKv(ctx).get(`heard:${request.params.id}`) }) },
      { method: 'GET', path: '/ask', handler: async ctx => ({ count: await callPlugin(ctx, 'example', EXAMPLE_CALLS, 'count', {}), greetings: pluginContributions('example-guest', 'greetings').map(from => from.value) }) }
    ]
  }
})
