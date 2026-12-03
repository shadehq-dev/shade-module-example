<picture><source media="(prefers-color-scheme: dark)" srcset=".github/brand/shade-logo-white.svg"><img src=".github/brand/shade-logo-ink.svg" alt="SHADE" height="40"></picture>

# The complete example

A SHADE plugin (`example`) for plugin authors to read and copy from. It uses every part of the manifest once, each as
small as the part allows. It does nothing a business needs, so don't install it on a live instance. It uses SHADE only
through `@shadestack/plugin-sdk`, and works with SHADE `^0.1.0`.

Start with [plugin.ts](plugin.ts). The pages about each part are under
[Plugins](https://docs.shadehq.dev/developers/plugins) in the documentation.

## Where each part is

| Manifest part | File |
| --- | --- |
| `name`, `version`, `shade`, `description`, `capabilities` | [plugin.ts](plugin.ts) |
| `db`: own tables, the `contacts` and `accounts` references | [server/tables.sql.ts](server/tables.sql.ts) |
| `db.collectionTables`, migrations | [server/collections.generated.sql.ts](server/collections.generated.sql.ts), [migrations/](migrations/) |
| `collections` | [shared/collections.ts](shared/collections.ts) |
| `fieldChecks`, `searchText`, `paths`, `keptVersions` | [server/content.ts](server/content.ts) |
| `saveChecks`, `publishPrechecks`, `publishChecks`, `previewSets`, `mediaUsers`, `dataSources`, `read`, `rebuild`, `uses` | [plugin.ts](plugin.ts) |
| `server.routes`: public, account, account ability, team, signed webhook | [plugin.ts](plugin.ts) |
| Adding a row with its event, job, contact and rebuild request in one transaction | [server/items.ts](server/items.ts) |
| `permissions` | [shared/actions.ts](shared/actions.ts), [plugin.ts](plugin.ts) |
| `accounts` (roles, profile table) | [plugin.ts](plugin.ts) |
| `settings`, `oauth` | [plugin.ts](plugin.ts) |
| `admin` (page, sidebar), `adminFrames` | [admin/ItemsPage.vue](admin/ItemsPage.vue), [plugin.ts](plugin.ts) |
| The site part: `site/index.ts` exports `head`. `allowedSources`, `consent` hold and gate it | [site/index.ts](site/index.ts), [site/Head.astro](site/Head.astro) |
| `emailTemplates` and their texts | [plugin.ts](plugin.ts), [locales/](locales/) |
| Admin texts, Dutch labels and error messages | [admin/locales/](admin/locales/) |
| `links`, `mcp` | [plugin.ts](plugin.ts) |
| `emits`, `on`, `realtime`, `jobs`, `schedules`, `processes`, `threadTasks`, `dataMigrations`, `contractAfter` | [plugin.ts](plugin.ts) |
| `personalData`, `retention`, `export`, `taxSales`, `alerts`, `errorForwarding` | [plugin.ts](plugin.ts), [server/items.ts](server/items.ts) |
| `guards`, `health`, `onEnable`, `onDisable`, `onUninstall`, `onSecretsRotated` | [plugin.ts](plugin.ts) |
| `shares`, `provides`, `accepts`, `contributes` | [plugin.ts](plugin.ts), [shared/calls.ts](shared/calls.ts) |
| The other side of those: `requires`, hearing the example's event | [testing/example-guest/plugin.ts](testing/example-guest/plugin.ts) |

## A known gap in SHADE

`guards`, `onEnable` and `onDisable` are given the switching admin's context, not the plugin's. Under row-level
security the guard here finds no row of its own tables, and the hooks can't use the plugin's key-value store (SHADE
logs `onEnable failed`). One browser test is marked `test.fail` for it and turns red once SHADE changes this.

## Tests

| Where | What |
| --- | --- |
| [test/plugin.test.ts](test/plugin.test.ts) | The manifest passes the loader's checks; texts in English and Dutch |
| [test/server/](test/server/) | Row-level security against another owner, kept versions and retention, a package signed with a new key, and the parts no endpoint reaches (called directly) |
| [e2e/example.spec.ts](e2e/example.spec.ts) | Requests to the running API, and the admin screen |
| [e2e/site/](e2e/site/) | The site part on SHADE's built site, behind consent |

Called directly, because only SHADE or an outside service reaches them: `previewSets`, `adminFrames`, `mediaUsers`,
`taxSales`, `errorForwarding`, `links`, the schedule's run, `export` (the instance export asks for a second factor),
`keptVersions`, the retention purge, `onSecretsRotated`, `onUninstall` and the realtime topic of an event. `alerts`,
`allowedSources`, `contractAfter` and the realtime stream itself are only checked by the loader.

## Working on it

SHADE's packages are not on npm yet, so this repository installs only inside the SHADE workspace, as
`plugins/example`. From that folder:

```sh
pnpm typecheck
pnpm test          # Docker running, for SHADE's test database
pnpm test:e2e      # the API and the admin in a browser
pnpm test:site     # SHADE's built site with this plugin installed
pnpm collections   # after changing a collection
pnpm db:generate   # after changing a table; commit what it writes
```

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
