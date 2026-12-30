import { expect, test, type Page } from '@playwright/test'

async function login(page: Page, username: string) {
  await page.goto('/login')

  await page
    .getByRole('textbox', {
      name: 'Username',
      exact: true,
    })
    .fill(username)

  await page.getByLabel(/^Password/).fill('Browser-Only-Password-123!')

  await page
    .getByRole('button', {
      name: 'Sign in',
      exact: true,
    })
    .click()

  await expect(page).not.toHaveURL(/\/login/)
}

test.describe('AWB-20: BEL and JUL role-based menu and route separation', () => {
  test('customer sees JUL menu, does not see BEL menu, and cannot access /bel routes', async ({
    page,
  }) => {
    await login(page, 'browser_test_customer')

    const sidebar = page.getByRole('complementary', { name: 'Sidebar' })

    // Menu checks
    await expect(sidebar.getByRole('link', { name: 'JUL registrations' })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: 'BEL registrations' })).not.toBeVisible()

    // Route checks: accessing /jul is allowed
    await page.goto('/jul')
    await expect(page).toHaveURL(/\/jul$/)

    // Route checks: accessing /bel redirects to /forbidden
    await page.goto('/bel')
    await expect(page).toHaveURL(/\/forbidden$/)
  })

  test('vendor sees BEL menu, does not see JUL menu, and cannot access /jul routes', async ({
    page,
  }) => {
    await login(page, 'browser_test_bel_vendor')

    const sidebar = page.getByRole('complementary', { name: 'Sidebar' })

    // Menu checks
    await expect(sidebar.getByRole('link', { name: 'BEL registrations' })).toBeVisible()
    await expect(sidebar.getByRole('link', { name: 'JUL registrations' })).not.toBeVisible()

    // Route checks: accessing /bel is allowed
    await page.goto('/bel')
    await expect(page).toHaveURL(/\/bel$/)

    // Route checks: accessing /jul redirects to /forbidden
    await page.goto('/jul')
    await expect(page).toHaveURL(/\/forbidden$/)
  })

  test('admin sees one Registrations menu with JUL and BEL tabs', async ({ page }) => {
    await login(page, 'browser_test_admin')

    const sidebar = page.getByRole('complementary', { name: 'Sidebar' })

    await expect(
      sidebar.getByRole('link', {
        name: 'Registrations',
        exact: true,
      }),
    ).toBeVisible()

    await expect(sidebar.getByRole('link', { name: /^(JUL|BEL) / })).toHaveCount(0)

    // Route checks: the partner lists and the old review pages open the matching tab
    for (const [path, type, tab] of [
      ['/jul', 'jul', /^JUL/],
      ['/jul/review', 'jul', /^JUL/],
      ['/bel', 'bel', /^BEL/],
      ['/bel/review', 'bel', /^BEL/],
    ] as const) {
      await page.goto(path)
      await expect(page).toHaveURL(new RegExp(`/registrations\\?type=${type}$`))
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
    }
  })
})
