import { moduleE2eConfig } from '@shadestack/e2e/module-config'

// SHADE gathers rebuild requests for half a minute: shorter here, for the module's rebuild step.
process.env.REBUILD_DEBOUNCE_MS = '500'

// The admin and the API, against SHADE's test instance with this module installed as a signed package, and its test
// companion beside it (SHADE's e2e/module-config.ts).
export default moduleE2eConfig(new URL('..', import.meta.url), { modules: [new URL('../testing/example-guest', import.meta.url)] })
