import { expect, test } from '@playwright/test';

async function mountHTMLeX(page, html) {
  await page.evaluate(async fixtureHtml => {
    document.body.innerHTML = `<main>${fixtureHtml}</main>`;
    const runtime = await import('/src/htmlex.js');
    runtime.initHTMLeX();
    runtime.registerLifecycleHook('validation-test:after', () => { window.validationAfterCount += 1; });
    window.validationAfterCount = 0;
  }, html);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('opted-in same-origin 422 form fragments render validation, then a corrected form succeeds', async ({ page }) => {
  let submissions = 0;
  await page.route('**/stream-validation', async route => {
    submissions += 1;
    if (submissions === 1) {
      await route.fulfill({
        status: 422,
        contentType: 'text/html; charset=utf-8',
        body: '<fragment target="#errors(innerHTML)">Name is required</fragment>',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<fragment target="#result(innerHTML)">Saved</fragment>',
    });
  });

  await mountHTMLeX(page, `
    <form id="profile" POST="/stream-validation" validation="422" target="#result(innerHTML)"
      onafter="validation-test:after">
      <input name="name" value=""><button type="submit">Save</button>
    </form><div id="errors"></div><div id="result"></div>
  `);

  await page.locator('#profile button').click();
  await expect(page.locator('#errors')).toHaveText('Name is required');
  await expect.poll(() => page.evaluate(() => window.validationAfterCount)).toBe(0);

  await page.locator('#profile input').fill('Ada');
  await page.locator('#profile button').click();
  await expect(page.locator('#result')).toHaveText('Saved');
  await expect.poll(() => page.evaluate(() => window.validationAfterCount)).toBe(1);
  expect(submissions).toBe(2);
});
