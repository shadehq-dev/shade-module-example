import { moduleSiteE2eConfig } from '@shadestack/e2e/module-config'

// SHADE's built site with this module installed and on. The site's pages are the website module's, installed first from
// the SHADE workspace's plugins/website, with its content.
export default moduleSiteE2eConfig(new URL('..', import.meta.url), { plugins: [new URL('../../website', import.meta.url)] })
