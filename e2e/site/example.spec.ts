import { expect, test } from '@playwright/test'

/*
 * The site part on SHADE's built site: `site/index.ts` exports `head`, rendered in every page's <head> while the plugin
 * is on. The manifest's `consent.head` holds it back until the visitor allows the plugin's category.
 */
test('its head part is in the head only once the visitor allows it', async ({ page }) => {
  await page.goto('/nieuws')
  const part = page.locator('head meta[name="example-plugin"]')
  const banner = page.locator('.shade-consent')
  await expect(banner).toBeVisible()
  await expect(part).toHaveCount(0)
  await banner.locator('[data-consent-action="all"]').click()
  await expect(part).toHaveAttribute('content', 'nl')
})
