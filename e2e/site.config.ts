import { pluginSiteE2eConfig } from '@shadestack/e2e/plugin-config'

// SHADE's built site with this plugin installed and on. The site's pages are the website plugin's, installed first from
// the SHADE workspace's plugins/website, with its content.
export default pluginSiteE2eConfig(new URL('..', import.meta.url), { plugins: [new URL('../../website', import.meta.url)] })
