import http from 'node:http';
import https from 'node:https';
import { expect, test } from '@playwright/test';

// A loopback reverse proxy deliberately withholds the second complete
// fragment. Receiving the first update cannot depend on the demo timer.
test('compressed assets and progressive swaps survive a proxy, cancellation and early EOF', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let cancelled = false;
  const encodings = [];
  const proxy = http.createServer((req, res) => {
    const stream = ['/ordered', '/cancel', '/truncated'].includes(req.url);
    const upstream = https.get({
      hostname: 'localhost', port: 5600, rejectUnauthorized: false,
      path: stream ? '/demo/loading' : req.url,
      headers: { 'accept-encoding': req.headers['accept-encoding'] || 'identity' }
    }, response => {
      res.writeHead(response.statusCode, response.headers);
      if (!stream) {
        response.pipe(res);
        return;
      }
      encodings.push(response.headers['content-encoding']);
      let body = '';
      let sentFirst = false;
      response.setEncoding('utf8');
      response.on('data', chunk => {
        body += chunk;
        if (sentFirst || !body.includes('</fragment>')) return;
        const boundary = body.indexOf('</fragment>') + '</fragment>'.length;
        res.write(body.slice(0, 5));
        res.write(body.slice(5, boundary));
        body = body.slice(boundary);
        sentFirst = true;
      });
      response.on('end', async () => {
        if (req.url === '/cancel') return;
        if (req.url === '/truncated') {
          res.end(body.split('</fragment>')[0]);
          return;
        }
        await gate;
        res.end(body);
      });
    });
    upstream.on('error', () => res.destroy());
    res.on('close', () => {
      if (req.url === '/cancel' && !res.writableEnded) cancelled = true;
      upstream.destroy();
    });
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    await page.goto(`http://127.0.0.1:${proxy.address().port}/`);
    const asset = await page.evaluate(async () => {
      const response = await fetch('/src/actions.js');
      return { encoding: response.headers.get('content-encoding'), source: await response.text() };
    });
    expect(asset.encoding).toMatch(/^(br|gzip)$/);
    expect(asset.source).toContain('export');
    await page.evaluate(async () => {
      document.body.innerHTML = `<main>
        <button id="ordered" get="/ordered">Ordered</button>
        <button id="cancel" get="/cancel">Cancel</button>
        <button id="truncated" get="/truncated" data-htmlex-onerror="#error(innerHTML)" onafter="proxy:success">Truncate</button>
        <div id="loadingDemoOutput"></div><div id="error"></div>
      </main>`;
      const runtime = await import('/src/htmlex.js');
      window.proxySuccess = 0;
      runtime.registerLifecycleHook('proxy:success', () => { window.proxySuccess += 1; });
      window.disposeProxy = runtime.initHTMLeX(document.querySelector('main'));
    });
    const output = page.locator('#loadingDemoOutput');
    await page.locator('#ordered').click();
    await expect(output).toContainText('Loading, wait');
    release();
    await expect(output).toContainText('Payload received');
    await page.locator('#truncated').click();
    await expect(page.locator('#error')).not.toBeEmpty();
    await expect(output).toContainText('Loading, wait');
    expect(await page.evaluate(() => window.proxySuccess)).toBe(0);
    await output.evaluate(element => { element.textContent = ''; });
    await page.locator('#cancel').click();
    await expect(output).toContainText('Loading, wait');
    await page.evaluate(() => window.disposeProxy());
    await expect.poll(() => cancelled).toBe(true);
    expect(encodings).toEqual([undefined, undefined, undefined]);
  } finally {
    release();
    proxy.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
  }
});
