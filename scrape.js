const fs = require('fs');
const { execFile } = require('child_process');

const FILES = ['bio.json', 'drinks.json', 'marche.json', 'milk.json', 'netoyage.json', 'sale.json', 'sucre.json', 'surgeles.json'];
const REQUEST_DELAY_MS = 300;
const CONCURRENCY = 2;
let cooldownUntil = 0;
const CACHE_FILE = '.scrape_cache.json';
const RESOLVE_CACHE_FILE = '.resolve_cache.json';
const GRAPHQL_URL = 'https://www.carrefour.tn/graphql';

const PRODUCT_QUERY = `query getProductDetailForProductPage($sku:String!){products(filter:{sku:{eq:$sku}}){items{sku name stock_status price{regularPrice{amount{value}}}price_range{maximum_price{final_price{value}regular_price{value}discount{amount_off percent_off}}}description{html}media_gallery_entries{file}categories{name}extraData{brand{title}rating{totalRatingAvg}}}}}`;

const RESOLVE_QUERY = `query resolveUrl($url:String!){urlResolver(url:$url){relative_url type}}`;

function stripHtml(html) {
  if (!html) return '';
  const stripTags = (s) =>
    s
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ');
  const decodeEntities = (s) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&rsquo;/g, "'")
      .replace(/&amp;/g, '&');
  // Some descriptions embed a second, entity-encoded layer of markup as text
  // (pasted HTML snippets escaped by the editor) — strip, decode, strip again.
  let text = stripTags(html);
  text = decodeEntities(text);
  text = stripTags(text);
  return text.replace(/\s+/g, ' ').trim();
}

function loadJson(file, fallback) {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  return fallback;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function curlGraphQL(query, operationName, variables) {
  return new Promise((resolve, reject) => {
    const args = [
      '-s', '-G', GRAPHQL_URL,
      '--data-urlencode', 'query=' + query,
      '--data-urlencode', 'operationName=' + operationName,
      '--data-urlencode', 'variables=' + JSON.stringify(variables),
      '-w', '\n%{http_code}',
      '--max-time', '20',
    ];
    execFile('curl', args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(err);
      const idx = stdout.lastIndexOf('\n');
      const body = stdout.slice(0, idx);
      const status = parseInt(stdout.slice(idx + 1), 10);
      if (status !== 200) return reject(new Error('HTTP ' + status));
      let json;
      try {
        json = JSON.parse(body);
      } catch (e) {
        return reject(new Error('bad JSON: ' + e.message));
      }
      if (json.errors) return reject(new Error(JSON.stringify(json.errors)));
      resolve(json.data);
    });
  });
}

async function withRetry(fn, retries = 4, delay = 2000) {
  for (let i = 0; i <= retries; i++) {
    const wait = cooldownUntil - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (msg.includes('HTTP 403')) {
        cooldownUntil = Date.now() + 90000;
      }
      if (i === retries) throw e;
      await sleep(delay * (i + 1));
    }
  }
}

async function runSequential(items, worker, label) {
  let idx = 0;
  let done = 0;
  const t0 = Date.now();
  async function next() {
    while (idx < items.length) {
      const my = idx++;
      await worker(items[my]);
      done++;
      if (done % 50 === 0 || done === items.length) {
        const elapsed = (Date.now() - t0) / 1000;
        const rate = done / elapsed;
        const eta = rate > 0 ? ((items.length - done) / rate).toFixed(0) : '?';
        process.stdout.write(`\r${label}: ${done}/${items.length} (${elapsed.toFixed(0)}s elapsed, ~${eta}s left)   `);
      }
      await sleep(REQUEST_DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, next));
  process.stdout.write('\n');
}

async function fetchProductBySku(sku) {
  const data = await curlGraphQL(PRODUCT_QUERY, 'getProductDetailForProductPage', { sku });
  return (data.products && data.products.items && data.products.items[0]) || null;
}

async function resolveSkuFromLink(link) {
  const path = link.split('/').pop();
  const data = await curlGraphQL(RESOLVE_QUERY, 'resolveUrl', { url: path });
  if (data.urlResolver && data.urlResolver.type === 'PRODUCT') {
    const m = data.urlResolver.relative_url.match(/-([a-zA-Z0-9]+)\.html$/);
    if (m) return m[1];
  }
  return null;
}

(async () => {
  const allData = {};
  for (const f of FILES) allData[f] = JSON.parse(fs.readFileSync(f, 'utf8'));

  const flatItems = [];
  for (const f of FILES) for (const item of allData[f]) flatItems.push(item);

  const skuRe = /-([a-zA-Z0-9]+)\.html$/;
  const candidateSkus = new Map();
  for (const item of flatItems) {
    const m = item.link.match(skuRe);
    candidateSkus.set(item.link, m ? m[1] : null);
  }
  const uniqueCandidates = [...new Set([...candidateSkus.values()].filter(Boolean))];
  console.log(`Total items: ${flatItems.length}, unique candidate SKUs: ${uniqueCandidates.length}`);

  let cache = loadJson(CACHE_FILE, {});
  console.log(`Cache: ${Object.keys(cache).length} SKUs already fetched`);

  function saveCache() {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  }

  // Pass 1: direct SKU lookup
  const toFetch = uniqueCandidates.filter((sku) => !(sku in cache));
  console.log(`Fetching ${toFetch.length} products by SKU...`);
  let saveCounter = 0;
  await runSequential(toFetch, async (sku) => {
    try {
      const product = await withRetry(() => fetchProductBySku(sku));
      cache[sku] = product ? { ok: true, product } : { ok: false, reason: 'not_found' };
    } catch (e) {
      cache[sku] = { ok: false, reason: String((e && e.message) || e) };
    }
    saveCounter++;
    if (saveCounter % 100 === 0) saveCache();
  }, 'SKU fetch');
  saveCache();

  // Pass 2: resolve links whose candidate SKU failed
  let resolveCache = loadJson(RESOLVE_CACHE_FILE, {});
  const linksNeedingResolve = [];
  for (const item of flatItems) {
    const cand = candidateSkus.get(item.link);
    const entry = cand ? cache[cand] : null;
    if ((!cand || !entry || !entry.ok) && !(item.link in resolveCache)) linksNeedingResolve.push(item.link);
  }
  const uniqueLinksToResolve = [...new Set(linksNeedingResolve)];
  console.log(`Resolving ${uniqueLinksToResolve.length} links via urlResolver fallback...`);
  let resolveSaveCounter = 0;
  await runSequential(uniqueLinksToResolve, async (link) => {
    try {
      resolveCache[link] = await withRetry(() => resolveSkuFromLink(link));
    } catch (e) {
      resolveCache[link] = null;
    }
    resolveSaveCounter++;
    if (resolveSaveCounter % 50 === 0) fs.writeFileSync(RESOLVE_CACHE_FILE, JSON.stringify(resolveCache));
  }, 'Resolve');
  fs.writeFileSync(RESOLVE_CACHE_FILE, JSON.stringify(resolveCache));

  // Pass 3: fetch newly resolved SKUs
  const resolvedSkus = [...new Set(Object.values(resolveCache).filter(Boolean))].filter((sku) => !(sku in cache));
  console.log(`Fetching ${resolvedSkus.length} resolved products...`);
  let saveCounter2 = 0;
  await runSequential(resolvedSkus, async (sku) => {
    try {
      const product = await withRetry(() => fetchProductBySku(sku));
      cache[sku] = product ? { ok: true, product } : { ok: false, reason: 'not_found_after_resolve' };
    } catch (e) {
      cache[sku] = { ok: false, reason: String((e && e.message) || e) };
    }
    saveCounter2++;
    if (saveCounter2 % 50 === 0) saveCache();
  }, 'Resolved SKU fetch');
  saveCache();

  // Merge back into original files
  let matched = 0;
  let unmatched = 0;
  const unmatchedSamples = [];
  for (const f of FILES) {
    for (const item of allData[f]) {
      const cand = candidateSkus.get(item.link);
      let sku = cand;
      let entry = sku ? cache[sku] : null;
      if (!entry || !entry.ok) {
        const resolved = resolveCache[item.link];
        if (resolved) {
          sku = resolved;
          entry = cache[sku];
        }
      }
      if (entry && entry.ok) {
        const p = entry.product;
        const regular = (p.price && p.price.regularPrice && p.price.regularPrice.amount.value) ?? null;
        const finalPrice = (p.price_range && p.price_range.maximum_price && p.price_range.maximum_price.final_price.value) ?? null;
        const discountAmount = (p.price_range && p.price_range.maximum_price && p.price_range.maximum_price.discount && p.price_range.maximum_price.discount.amount_off) || null;
        item.sku = p.sku;
        item.price = regular;
        item.discount_price = finalPrice !== null && regular !== null && finalPrice < regular ? finalPrice : null;
        item.discount_amount = discountAmount;
        item.currency = 'TND';
        item.stock_status = p.stock_status || null;
        item.brand = (p.extraData && p.extraData[0] && p.extraData[0].brand && p.extraData[0].brand.title) || null;
        item.rating = (p.extraData && p.extraData[0] && p.extraData[0].rating && p.extraData[0].rating.totalRatingAvg) ?? null;
        item.categories = (p.categories || []).map((c) => c.name);
        item.images = (p.media_gallery_entries || []).map((e) => `https://www.carrefour.tn/media/catalog/product${e.file}`);
        item.full_description = stripHtml(p.description && p.description.html);
        matched++;
      } else {
        unmatched++;
        if (unmatchedSamples.length < 20) unmatchedSamples.push(item.link);
      }
    }
  }

  console.log(`Matched: ${matched}, Unmatched: ${unmatched}`);
  if (unmatchedSamples.length) {
    console.log('Sample unmatched links:');
    unmatchedSamples.forEach((l) => console.log(' - ' + l));
  }

  for (const f of FILES) {
    fs.writeFileSync(f, JSON.stringify(allData[f], null, 2) + '\n');
  }
  console.log('Files updated.');
})();
