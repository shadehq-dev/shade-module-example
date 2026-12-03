import { pluginE2eConfig } from '@shadestack/e2e/plugin-config'

// SHADE gathers rebuild requests for half a minute: shorter here, for the plugin's rebuild step.
process.env.REBUILD_DEBOUNCE_MS = '500'

// The admin and the API, against SHADE's test instance with this plugin installed as a signed package, and its test
// companion beside it (SHADE's e2e/plugin-config.ts).
export default pluginE2eConfig(new URL('..', import.meta.url), { plugins: [new URL('../testing/example-guest', import.meta.url)] })
