import { expect, test } from '@playwright/test';

async function installFixture(page, html) {
  await page.goto('/');
  await page.evaluate(async fixture => {
    document.body.innerHTML = fixture;
    const { initHTMLeX } = await import('/src/htmlex.js');
    initHTMLeX();
  }, html);
}

test('same URL distinguishes plain navigation, htmx, and marked HTMLeX requests', async ({ page }) => {
  const requests = [];
  await page.route('**/interop/shared', async route => {
    requests.push(route.request().headers());
    await route.fulfill({
      contentType: 'text/html',
      body: '<fragment target="#sharedOut(innerHTML)">enhanced response</fragment>'
    });
  });

  const navigation = await page.goto('/interop/shared');
  expect(navigation.status()).toBe(200);
  expect(requests[0]['htmlex-request']).toBeUndefined();
  expect(requests[0]['hx-request']).toBeUndefined();

  await installFixture(page, `
    <button id="htmlex" GET="/interop/shared" request-marker
      data-htmlex-target="#sharedOut(innerHTML)">HTMLeX</button>
    <div id="sharedOut"></div>
  `);
  await page.evaluate(() => fetch('/interop/shared', { headers: { 'HX-Request': 'true' } }));
  await page.locator('#htmlex').click();

  await expect(page.locator('#sharedOut')).toHaveText('enhanced response');
  expect(requests).toHaveLength(3);
  expect(requests[1]['hx-request']).toBe('true');
  expect(requests[1]['htmlex-request']).toBeUndefined();
  expect(requests[2]['htmlex-request']).toBe('true');
  expect(requests[2]['hx-request']).toBeUndefined();
});

test('native form fallback honors its browsing target when JavaScript is disabled', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  let submitted = false;
  await page.route('**/interop/native-submit', async route => {
    submitted = true;
    expect(route.request().method()).toBe('POST');
    await route.fulfill({ contentType: 'text/html', body: '<p id="nativeResult">native submission</p>' });
  });

  try {
    await page.goto(`${baseURL}/`);
    await page.setContent(`
      <iframe name="native-frame"></iframe>
      <form id="nativeForm" action="${baseURL}/interop/native-submit" method="post" target="native-frame"
        data-htmlex-target="#enhancedOut(innerHTML)">
        <input name="value" value="fallback-value"><button>Submit</button>
      </form>
      <div id="enhancedOut"></div>
    `);
    await page.locator('#nativeForm button').click();

    await expect.poll(() => submitted).toBe(true);
    await expect(page.frameLocator('iframe[name="native-frame"]').locator('#nativeResult')).toHaveText('native submission');
    await expect(page.locator('#enhancedOut')).toBeEmpty();
  } finally {
    await context.close();
  }
});

test('scoped islands register inserted content, isolate ownership, dispose late work, and remount', async ({ page }) => {
  let firstCalls = 0;
  let secondCalls = 0;
  let releaseLateResponse;
  const lateResponseStarted = new Promise(resolve => {
    page.route('**/interop/island/late', async route => {
      firstCalls += 1;
      resolve();
      await new Promise(done => { releaseLateResponse = done; });
      await route.fulfill({
        contentType: 'text/html',
        body: '<fragment target="#firstOut(innerHTML)">stale response</fragment>'
      }).catch(() => {});
    });
  });
  await page.route('**/interop/island/second', async route => {
    secondCalls += 1;
    await route.fulfill({ contentType: 'text/html', body: 'second island' });
  });
  await page.route('**/interop/island/insert', async route => route.fulfill({
    contentType: 'text/html',
    body: '<fragment target="#firstOut(append)"><button id="insertedAction" GET="/interop/island/second" data-htmlex-target="#firstOut(append)">Inserted</button></fragment>'
  }));

  await page.goto('/');
  await page.evaluate(async () => {
    document.body.innerHTML = `
      <section id="firstIsland"><button id="insertAction" GET="/interop/island/insert" data-htmlex-target="#firstOut(append)">Insert</button><div id="firstOut"></div>
        <button id="lateAction" GET="/interop/island/late" data-htmlex-target="#firstOut(innerHTML)">Late</button>
      </section>
      <section id="secondIsland"><button id="secondAction" GET="/interop/island/second" data-htmlex-target="#secondOut(innerHTML)">Second</button><div id="secondOut"></div></section>
      <form id="unownedForm" action="/interop/native-submit" method="post"><input name="untouched" value="keep"><button>Unowned</button></form>
    `;
    const { initHTMLeX } = await import('/src/htmlex.js');
    window.__interopInitHTMLeX = initHTMLeX;
    window.disposeFirst = initHTMLeX(document.querySelector('#firstIsland'));
    window.disposeSecond = initHTMLeX(document.querySelector('#secondIsland'));
  });

  await page.locator('#insertAction').click();
  await expect(page.locator('#firstOut #insertedAction')).toBeVisible();
  await page.locator('#insertedAction').click();
  await expect(page.locator('#firstOut')).toContainText('second island');
  await page.locator('#secondAction').click();
  await expect(page.locator('#secondOut')).toHaveText('second island');
  expect(firstCalls).toBe(0);
  expect(secondCalls).toBe(2);

  await page.locator('#lateAction').click();
  await lateResponseStarted;
  const lateRequestFailed = page.waitForEvent('requestfailed', request => request.url().includes('/interop/island/late'));
  await page.evaluate(() => {
    window.disposeFirst();
    window.disposeFirst();
    document.querySelector('#firstIsland').innerHTML = `
      <button id="remountedAction" GET="/interop/island/second" data-htmlex-target="#remountedOut(innerHTML)">Remounted</button>
      <div id="remountedOut"></div>
    `;
    window.disposeFirst = window.__interopInitHTMLeX(document.querySelector('#firstIsland'));
  });
  await lateRequestFailed;
  releaseLateResponse();
  await expect(page.locator('#firstOut')).toHaveCount(0);
  expect(firstCalls).toBe(1);
  await page.locator('#remountedAction').click();
  await expect(page.locator('#remountedOut')).toHaveText('second island');
  expect(secondCalls).toBe(3);
  await expect(page.locator('#unownedForm')).toHaveAttribute('action', '/interop/native-submit');
  await expect(page.locator('#unownedForm input')).toHaveValue('keep');
});

test('a parent action cannot read plain inputs or replace outputs inside a nested root', async ({ page }) => {
  const queries = [];
  await page.route('**/interop/scoped**', async route => {
    queries.push(new URL(route.request().url()).search);
    await route.fulfill({
      contentType: 'text/html',
      body: '<fragment target=".result(innerHTML)">updated</fragment>'
    });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    document.body.innerHTML = `<main>
      <button get="/interop/scoped" source=".source">Load</button>
      <input class="source" name="q" value="public"><div class="result"></div>
      <aside><input class="source" name="q" value="private"><div class="result">nested</div></aside>
    </main>`;
    const { initHTMLeX } = await import('/src/htmlex.js');
    initHTMLeX(document.querySelector('main'));
    initHTMLeX(document.querySelector('aside'));
  });
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.locator('main > .result')).toHaveText('updated');
  await expect(page.locator('aside .result')).toHaveText('nested');
  expect(queries).toEqual(['?q=public']);
});

test('native form target stays native while enhanced alias swaps and a replacement form works', async ({ page }) => {
  const submissions = [];
  const nativeSubmissions = [];
  await page.route('**/interop/native-submit', async route => {
    nativeSubmissions.push(route.request().postData() || '');
    await route.fulfill({ contentType: 'text/html', body: '<p>native form fallback</p>' });
  });
  await page.route('**/interop/replacement', async route => {
    submissions.push(route.request().postData() || '');
    const body = submissions.length === 1
      ? '<fragment target="#formSlot(innerHTML)"><form id="replacementForm" action="/interop/native-submit" method="post" POST="/interop/replacement" target="native-frame" data-htmlex-target="#enhancedOut(innerHTML)"><input name="value" value="second"><button>Again</button></form></fragment>'
      : '<fragment target="#enhancedOut(innerHTML)">enhanced submission 2</fragment>';
    await route.fulfill({ contentType: 'text/html', body });
  });

  await installFixture(page, `
    <iframe name="native-frame"></iframe>
    <div id="formSlot">
      <form id="replacementForm" action="/interop/native-submit" method="post" POST="/interop/replacement" target="native-frame"
        data-htmlex-target="#enhancedOut(innerHTML)">
        <input name="value" value="first"><button>Submit</button>
      </form>
    </div>
    <div id="enhancedOut"></div>
  `);

  await page.locator('#replacementForm button').click();
  await expect(page.locator('#replacementForm input')).toHaveValue('second');
  await page.locator('#replacementForm button').click();
  await expect(page.locator('#enhancedOut')).toHaveText('enhanced submission 2');
  expect(submissions).toHaveLength(2);
  expect(submissions[0]).toContain('first');
  expect(submissions[1]).toContain('second');
  expect(nativeSubmissions).toEqual([]);
});
