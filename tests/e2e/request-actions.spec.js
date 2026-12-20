import { expect, test } from '@playwright/test';

async function mountHTMLeX(page, html) {
  await page.evaluate(async (fixtureHtml) => {
    document.body.innerHTML = `<main>${fixtureHtml}</main>`;
    const { initHTMLeX } = await import('/src/htmlex.js');
    initHTMLeX();
  }, html);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('submits the clicked submitter and query values before a URL fragment', async ({ page }) => {
  const requests = [];
  await page.route('**/request-submit**', async route => {
    requests.push(route.request());
    await route.fulfill({ contentType: 'text/html', body: 'ok' });
  });
  await mountHTMLeX(page, `
    <form id="search" GET="/request-submit?tab=posts#section" target="#out(innerHTML)">
      <input name="q" value="abc">
      <button id="publish" name="intent" value="publish">Publish</button>
      <button id="draft" name="intent" value="draft">Draft</button>
    </form><div id="out"></div>
  `);

  await page.locator('#publish').click();
  await expect.poll(() => requests.length).toBe(1);
  await page.locator('#search input').press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  await page.locator('#search').evaluate(form => form.requestSubmit(document.querySelector('#draft')));
  await expect.poll(() => requests.length).toBe(3);
  await page.locator('#search').evaluate(form => form.requestSubmit());
  await expect.poll(() => requests.length).toBe(4);

  expect(requests.map(request => new URL(request.url()).search)).toEqual([
    '?tab=posts&q=abc&intent=publish',
    '?tab=posts&q=abc&intent=publish',
    '?tab=posts&q=abc&intent=draft',
    '?tab=posts&q=abc'
  ]);
  expect(new URL(requests[0].url()).hash).toBe('');
});

test('sequential POST requests keep each submitted FormData snapshot', async ({ page }) => {
  const firstStarted = new Promise(resolve => {
    page.route('**/request-queue', async route => {
      const body = route.request().postData() || '';
      if (body.includes('first-value')) {
        resolve();
        await page.evaluate(() => new Promise(done => { window.releaseFirstRequest = done; }));
      }
      await route.fulfill({ contentType: 'text/html', body: 'ok' });
    });
  });
  const bodies = [];
  page.on('request', request => {
    if (request.url().includes('/request-queue')) bodies.push(request.postData() || '');
  });
  await mountHTMLeX(page, `
    <form id="queued" POST="/request-queue" sequential target="#out(innerHTML)">
      <input name="value" value="first-value"><button name="intent" value="save">Save</button>
    </form><div id="out"></div>
  `);

  await page.locator('#queued button').click();
  await firstStarted;
  await page.locator('#queued input').fill('second-value');
  await page.locator('#queued button').click();
  await page.locator('#queued input').fill('unsent-value');
  await page.evaluate(() => window.releaseFirstRequest());

  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[0]).toContain('first-value');
  expect(bodies[0]).toContain('name="intent"');
  expect(bodies[1]).toContain('second-value');
  expect(bodies[1]).toContain('name="intent"');
  expect(bodies[1]).not.toContain('unsent-value');
});

test('queued GET snapshots preserve control order, repeated names and source values', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queries = [];
  await page.route('**/queued-search**', async route => {
    queries.push(new URL(route.request().url()).search);
    if (queries.length === 1) await gate;
    await route.fulfill({ contentType: 'text/html', body: 'ok' });
  });
  await mountHTMLeX(page, `
    <form id="search" GET="/queued-search?tag=%23go#results" sequential source="#other" extras="sort=asc">
      <input name="q" value="first"><button name="intent" value="find">Search</button>
      <input name="q" value="repeat"><input disabled name="skip" value="ignore">
    </form>
    <form id="other"><input name="filter" value="a"></form>
  `);
  await page.locator('#search button').click();
  await expect.poll(() => queries.length).toBe(1);
  await page.locator('#search input').first().fill('second');
  await page.locator('#other input').fill('b');
  await page.locator('#search button').click();
  await page.locator('#search input').first().clear();
  await page.locator('#other input').clear();
  release();
  await expect.poll(() => queries).toEqual([
    '?tag=%23go&q=first&intent=find&q=repeat&filter=a&sort=asc',
    '?tag=%23go&q=second&intent=find&q=repeat&filter=b&sort=asc'
  ]);
});

test('request marker is opt-in and enhanced same-window links own accepted clicks', async ({ page }) => {
  const seen = [];
  await page.route('**/request-marker', async route => {
    seen.push({
      marker: route.request().headers()['htmlex-request'],
      url: route.request().url()
    });
    await route.fulfill({
      contentType: 'text/html',
      body: '<fragment target="#out(innerHTML)">loaded</fragment>'
    });
  });
  await mountHTMLeX(page, `
    <a id="enhanced" href="#fallback" GET="/request-marker" request-marker>Read</a>
    <a id="plain" GET="/request-marker">Plain link</a>
    <div id="out"></div>
  `);

  await page.locator('#enhanced').click();
  await expect(page.locator('#out')).toHaveText('loaded');
  expect(new URL(page.url()).hash).toBe('');
  expect(seen[0].marker).toBe('true');

  await page.locator('#plain').click();
  await expect.poll(() => seen.length).toBe(2);
  expect(seen[1].marker).toBeUndefined();
});

test('debounced links prevent navigation during dispatch and preserve browser-owned clicks', async ({ page }) => {
  let requests = 0;
  await page.route('**/delayed', async route => {
    requests += 1;
    await route.fulfill({ contentType: 'text/html', body: 'owned' });
  });
  await mountHTMLeX(page, `
    <a id="delayed" href="/fallback" GET="/delayed" debounce="20" data-htmlex-target="#out(innerHTML)">Open</a>
    <div id="out"></div>
  `);
  const link = page.locator('#delayed');
  const start = page.url();
  await link.press('Enter');
  await expect(page.locator('#out')).toHaveText('owned');
  expect(page.url()).toBe(start);
  expect(requests).toBe(1);
  const activations = await link.evaluate(element => {
    const prevented = [];
    element.addEventListener('click', event => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    });
    element.dispatchEvent(new MouseEvent('click', { ctrlKey: true, cancelable: true }));
    element.target = '_blank';
    element.click();
    element.removeAttribute('target');
    element.download = 'file';
    element.click();
    return prevented;
  });
  expect(activations).toEqual([false, false, false]);
});

test('a link still navigates when enhancement is unavailable', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage();
    await page.route('**/fallback', route => route.fulfill({ contentType: 'text/html', body: 'Native page' }));
    await page.setContent(`<a href="${baseURL}/fallback" GET="/delayed">Open</a>`);
    await page.getByText('Open').click();
    await expect(page.locator('body')).toHaveText('Native page');
  } finally {
    await context.close();
  }
});
