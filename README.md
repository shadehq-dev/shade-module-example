<picture><source media="(prefers-color-scheme: dark)" srcset=".github/brand/shade-logo-white.svg"><img src=".github/brand/shade-logo-ink.svg" alt="SHADE" height="40"></picture>

# The complete example

A SHADE module (`example`) for module authors to read and copy from. It uses every part of the manifest once, each as
small as the part allows — every part but `errorForwarding`: the [error-forwarding module](https://github.com/shadehq-dev/shade-module-error-forwarding)
owns that one, and only one module may forward errors. It does nothing a business needs, so don't install it on a live
instance. It uses SHADE only through `@shadestack/module-sdk`, and works with SHADE `^0.1.0`.

Start with [module.ts](module.ts). The pages about each part are under
[Modules](https://docs.shadehq.dev/developers/modules) in the documentation.

## Where each part is

| Manifest part | File |
| --- | --- |
| `name`, `version`, `shade`, `description`, `capabilities` | [module.ts](module.ts) |
| `db`: own tables, the `contacts` and `accounts` references | [server/tables.sql.ts](server/tables.sql.ts) |
| `db.collectionTables`, migrations | [server/collections.generated.sql.ts](server/collections.generated.sql.ts), [migrations/](migrations/) |
| `collections` | [shared/collections.ts](shared/collections.ts) |
| `fieldChecks`, `searchText`, `paths`, `keptVersions` | [server/content.ts](server/content.ts) |
| `saveChecks`, `publishPrechecks`, `publishChecks`, `previewSets`, `dataSources`, `read`, `rebuild`, `uses` | [module.ts](module.ts) |
| `mediaUsers` | [server/items.ts](server/items.ts) |
| `server.routes`: public, account, account ability, team, signed webhook | [module.ts](module.ts) |
| Adding a row with its event, job, contact and rebuild request in one transaction | [server/items.ts](server/items.ts) |
| `permissions` | [shared/actions.ts](shared/actions.ts), [module.ts](module.ts) |
| `accounts` (roles, profile table) | [module.ts](module.ts) |
| `settings`, `oauth` | [module.ts](module.ts) |
| `admin` (page, sidebar), `adminFrames` | [admin/ItemsPage.vue](admin/ItemsPage.vue), [module.ts](module.ts) |
| The site part: `site/index.ts` exports `head`. `allowedSources`, `consent` hold and gate it | [site/index.ts](site/index.ts), [site/Head.astro](site/Head.astro) |
| `emailTemplates` and their texts | [module.ts](module.ts), [locales/](locales/) |
| Admin texts, Dutch labels and error messages | [admin/locales/](admin/locales/) |
| `links`, `mcp` | [module.ts](module.ts) |
| `emits`, `on`, `realtime`, `jobs`, `schedules`, `processes`, `threadTasks`, `dataMigrations`, `contractAfter` | [module.ts](module.ts) |
| `personalData`, `retention`, `export`, `taxSales`, `alerts` | [module.ts](module.ts), [server/items.ts](server/items.ts) |
| `guards`, `health`, `onEnable`, `onDisable`, `onUninstall`, `onSecretsRotated` | [module.ts](module.ts) |
| `shares`, `provides`, `accepts`, `contributes` | [module.ts](module.ts), [shared/calls.ts](shared/calls.ts) |
| The other side of those: `requires`, hearing the example's event | [testing/example-guest/module.ts](testing/example-guest/module.ts) |

There is no `island` part in the manifest: a module's part of the site is its `site/` folder, and here
[site/index.ts](site/index.ts) exports the `head` part.

## Tests

| Where | What |
| --- | --- |
| [test/module.test.ts](test/module.test.ts) | The manifest passes the loader's checks; texts in English and Dutch |
| [test/server/](test/server/) | Row-level security against another owner, the `rotate-secrets` command (`contractAfter`, `onSecretsRotated`), the schedule's run, a package signed with a new key |
| [e2e/example.spec.ts](e2e/example.spec.ts) | Every other part through the running API as SHADE reaches it, the admin screen, and uninstall last |
| [e2e/site/](e2e/site/) | The site part on SHADE's built site, behind consent |

Only the schedule is called directly: nothing runs one on demand, and it is first due after its interval, an hour here.
Some tests set the clock back in the database (retention) or confirm an account's email there, as no email is sent.

## Working on it

SHADE's packages are not on npm yet, so this repository installs only inside the SHADE workspace, as
`modules/example`. From that folder:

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
