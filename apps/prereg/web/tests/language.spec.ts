import { expect, test, type Page } from '@playwright/test'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

const choose = async (page: Page, control: string, language: string) => {
  await page.getByRole('button', { name: control }).click()

  await page
    .getByRole('button', {
      name: language,
      exact: true,
    })
    .click()
}

test('starts in Indonesian, switches on the sign-in page and keeps the choice on the account', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Masuk' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')

  await choose(page, 'Ubah bahasa', 'English')

  await expect(
    page.getByRole('button', {
      name: 'Sign in',
      exact: true,
    }),
  ).toBeVisible()

  await page.goto('/forgot-password')
  await expect(page.getByRole('heading', { name: 'Password recovery' })).toBeVisible()
  await choose(page, 'Change language', 'Bahasa Indonesia')
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')
  await page.goto('/')

  await page.locator('input[name=username]').fill('browser_test_admin')
  await page.locator('input[type=password]').fill('Browser-Only-Password-123!')
  await page.getByRole('button', { name: 'Masuk' }).click()

  // The account was in English; the language picked before signing in is saved on it.
  await expect(page.getByRole('button', { name: 'Keluar' })).toBeVisible()
  await page.evaluate(() => localStorage.setItem('awb-language', 'en'))
  await page.reload()
  await expect(page.getByRole('button', { name: 'Keluar' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')

  await choose(page, 'Ubah bahasa', 'English')

  await page.getByRole('dialog').getByRole('button', { name: 'Ubah bahasa' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
})

test('says so in both languages when the texts cannot be loaded', async ({ page }) => {
  await page.route('**/api/translations/*', (route) => route.fulfill({ status: 503 }))
  await page.goto('/')

  await expect(page.getByRole('alert')).toContainText('Server tidak bisa dihubungi.')
  await expect(page.getByRole('alert')).toContainText('Unable to contact the server.')

  await page.unroute('**/api/translations/*')
  await page.getByRole('button', { name: 'Coba lagi / Try again' }).click()
  await expect(page.getByRole('button', { name: 'Masuk' })).toBeVisible()
})

test('offers a retry instead of an empty page when the app itself cannot be loaded', async ({
  page,
}) => {
  await page.route('**/src/start.tsx*', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Server tidak bisa dihubungi.')

  await page.unroute('**/src/start.tsx*')
  await page.getByRole('button', { name: 'Coba lagi / Try again' }).click()
  await expect(page.getByRole('button', { name: 'Masuk' })).toBeVisible()
})
