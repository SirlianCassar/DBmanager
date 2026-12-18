const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const db = {
      ids: { countries: {}, products: { P1: { name: 'Servo base' }, P2: { name: 'Pedal set' } }, bundles: { B1: { name: 'Racing kit', products: ['P1', 'P2'] } }, locations: {} },
      countries: {}, products: { P1: { skus: { global: '111' } } }, activeBundles: [{ id: 'B1', name: 'Racing kit', products: ['P1', 'P2'] }]
    };
    await page.addInitScript(db => { window.cairmDesktop = { loadDefaultDatabase: async () => JSON.stringify(db) }; }, db);
    const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8').replace('      loadDb();', '      window.testExport = buildExportDb;\n      loadDb();');
    await page.context().route('http://cairmdb.test/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      const filename = /\.(js|css)$/.test(pathname) ? path.basename(pathname) : '';
      return route.fulfill({ contentType: filename.endsWith('.js') ? 'text/javascript' : filename ? 'text/css' : 'text/html', body: filename ? fs.readFileSync(path.join(__dirname, '../src/renderer', filename), 'utf8') : html });
    });
    await page.goto('http://cairmdb.test/');

    await page.click('#tab-bundles');
    await page.click('#bundleList [data-bundle="B1"]');
    await page.check('#bundleEol');
    assert.equal(await page.locator('#saveBundle').isEnabled(), true, 'End of life is an unsaved change');
    await page.click('#saveBundle');
    let saved = await page.evaluate(() => testExport());
    assert.equal(saved.ids.bundles.B1.end_of_life, true);
    assert.deepEqual(saved.ids.bundles.B1.products, ['P1', 'P2'], 'Composition untouched');
    assert.match(await page.locator('#bundleList [data-bundle="B1"]').textContent(), /EOL/);

    await page.uncheck('#bundleEol');
    await page.click('#cancelBundleEdit');
    assert.equal(await page.isChecked('#bundleEol'), true, 'Cancel restores end of life');

    await page.uncheck('#bundleEol');
    await page.click('#saveBundle');
    saved = await page.evaluate(() => testExport());
    assert.equal('end_of_life' in saved.ids.bundles.B1, false);

    await page.click('#tab-ga');
    await page.click('#productList [data-product="P2"]');
    await page.check('[data-product-eol="P2"]');
    saved = await page.evaluate(() => testExport());
    assert.deepEqual(saved.products.P2, { end_of_life: true });
    assert.match(await page.locator('#productList [data-product="P2"]').textContent(), /EOL/);
    assert.equal(await page.locator('#productList [data-product="P2"].has-no-data').count(), 1, 'End of life alone is not GA data');
    await page.uncheck('[data-product-eol="P2"]');
    saved = await page.evaluate(() => testExport());
    assert.equal(saved.products.P2, undefined, 'An emptied record is removed');
    await page.click('#productList [data-product="P1"]');
    await page.check('[data-product-eol="P1"]');
    await page.uncheck('[data-product-eol="P1"]');
    saved = await page.evaluate(() => testExport());
    assert.deepEqual(saved.products.P1, { skus: { global: '111' } }, 'SKUs survive the end-of-life toggle');

    assert.deepEqual(errors, []);
    console.log('Lifecycle browser OK: bundle and product end of life, cancel, save and export.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
