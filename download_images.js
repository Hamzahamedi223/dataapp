const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FILES = ['bio.json', 'drinks.json', 'marche.json', 'milk.json', 'netoyage.json', 'sale.json', 'sucre.json', 'surgeles.json'];
const CONCURRENCY = 8;

function downloadOne(url, dest) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', dest, '-w', '%{http_code}', '--max-time', '25', url], (err, stdout) => {
      if (err) return reject(err);
      const status = parseInt(stdout, 10);
      if (status !== 200) {
        fs.unlink(dest, () => {});
        return reject(new Error('HTTP ' + status));
      }
      resolve();
    });
  });
}

async function withRetry(fn, retries = 3, delay = 800) {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === retries) throw e;
      await new Promise((r) => setTimeout(r, delay * (i + 1)));
    }
  }
}

async function runPool(items, worker, concurrency, label) {
  let idx = 0;
  let done = 0;
  const t0 = Date.now();
  async function next() {
    while (idx < items.length) {
      const my = idx++;
      await worker(items[my]);
      done++;
      if (done % 100 === 0 || done === items.length) {
        const elapsed = (Date.now() - t0) / 1000;
        const rate = done / elapsed;
        const eta = rate > 0 ? ((items.length - done) / rate).toFixed(0) : '?';
        process.stdout.write(`\r${label}: ${done}/${items.length} (${elapsed.toFixed(0)}s elapsed, ~${eta}s left)   `);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, next));
  process.stdout.write('\n');
}

(async () => {
  let totalDownloaded = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  const failedUrls = [];

  for (const file of FILES) {
    const base = path.basename(file, '.json');
    const outDir = path.join(__dirname, `${base}_images`);
    fs.mkdirSync(outDir, { recursive: true });

    const items = JSON.parse(fs.readFileSync(file, 'utf8'));
    const urlSet = new Map(); // url -> filename (dedup by url)
    for (const item of items) {
      const urls = item.images && item.images.length ? item.images : item.image ? [item.image] : [];
      for (const url of urls) {
        if (!url) continue;
        let fname = url.split('/').pop().split('?')[0];
        if (!fname) continue;
        if (urlSet.has(url)) continue;
        // avoid filename collisions between different urls
        let finalName = fname;
        let counter = 1;
        const usedNames = new Set(urlSet.values());
        while (usedNames.has(finalName)) {
          const ext = path.extname(fname);
          const stem = fname.slice(0, fname.length - ext.length);
          finalName = `${stem}_${counter}${ext}`;
          counter++;
        }
        urlSet.set(url, finalName);
      }
    }

    const entries = [...urlSet.entries()];
    console.log(`\n${file}: ${items.length} products, ${entries.length} unique images -> ${base}_images/`);

    const toDownload = entries.filter(([, fname]) => !fs.existsSync(path.join(outDir, fname)));
    const alreadyPresent = entries.length - toDownload.length;
    if (alreadyPresent) console.log(`  ${alreadyPresent} already downloaded, skipping`);
    totalSkipped += alreadyPresent;

    await runPool(
      toDownload,
      async ([url, fname]) => {
        try {
          await withRetry(() => downloadOne(url, path.join(outDir, fname)));
          totalDownloaded++;
        } catch (e) {
          totalFailed++;
          failedUrls.push({ file, url, reason: String((e && e.message) || e) });
        }
      },
      CONCURRENCY,
      `  Downloading ${base}`
    );
  }

  console.log(`\nDone. Downloaded: ${totalDownloaded}, Already present: ${totalSkipped}, Failed: ${totalFailed}`);
  if (failedUrls.length) {
    fs.writeFileSync('failed_images.json', JSON.stringify(failedUrls, null, 2));
    console.log(`Failed URLs written to failed_images.json`);
  }
})();
