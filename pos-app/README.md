# Caisse POS

A working desktop point-of-sale application for a supermarket, built on top of
the real product catalog scraped into this project (`../bio.json`,
`../drinks.json`, `../marche.json`, `../milk.json`, `../netoyage.json`,
`../sale.json`, `../sucre.json`, `../surgeles.json` and their `*_images/`
folders — 6,715 real products).

Stack: **Electron + React + TypeScript + Vite + Tailwind + sql.js** (SQLite
compiled to WASM — chosen over `better-sqlite3` because this machine has no
Python/MSVC build tools for native module compilation; sql.js needs none).
Barcode/QR label rendering uses `jsbarcode` + `qrcode` for the same reason —
both are pure JS with no native/canvas dependency.

## Running it

```bash
npm install
npm run import-data   # one-time: builds data/pos.db from the real JSON files
npm run dev            # starts the Vite dev server (terminal 1)
npx electron .          # starts the Electron shell, pointed at the dev server (terminal 2)
```

For a production-style run: `npm run build && npx electron .` (builds the
renderer + main process, then loads the built files instead of the dev server).

Default logins (change these in Utilisateurs / Users after first login):
`admin/admin123`, `manager/manager123`, `cashier/cashier123`.

## Building the distributable installer

```bash
npm run dist   # builds renderer + main, encrypts the catalog, runs electron-builder
```

Produces `release/Caisse POS Setup <version>.exe` — a standard Windows
installer (NSIS, install-location picker, Start Menu + Desktop shortcuts,
uninstaller). Requires the real catalog to already be imported
(`npm run import-data`) before running `dist`.

**⚠️ Before packaging, close any running `npm run dev` / `vite` process.**
Vite's file watcher holds an open handle on the project directory that makes
electron-builder's own packaging step fail with `EPERM: ... rename
'release\win-unpacked.tmp'`. If you hit that error, this is why — stop the
dev server and rebuild.

**What ships in the installer:** the compiled app, plus `resources/catalog.enc`
— the entire product catalog (`data/pos.db` + all `*_images/` folders, ~530 MB)
encrypted as one file (see "Data protection" below). It does **not** ship a
loose `pos.db` or image folders anywhere a buyer can casually copy them.

**First launch on a new machine** decrypts that catalog into the user's
per-app data folder (`%APPDATA%/pos-app/pos.db` + `.../images_cache/`) —
takes a few seconds, shown as a loading screen. Every launch after that opens
the already-extracted files directly, exactly like the dev flow. That first
extraction is a one-way seed: it never re-runs (and never overwrites) once
`pos.db` exists, so a buyer's real sales history is never at risk of being
wiped by a later update that ships a refreshed catalog — handle catalog
updates as a data-migration problem, not a reinstall.

### Data protection — what this does and does not protect against

`resources/catalog.enc` is AES-256-GCM encrypted with a key embedded in the
compiled app (`electron/crypto.ts`). This is a **light deterrent, not DRM**:
because the app runs fully offline with no license server to check in with,
the key that decrypts the catalog has to ship inside the app either way.

- **Stops:** someone opening the install folder (or poking around inside the
  installer) and finding a ready-to-use `images/` folder or a plain SQLite
  file to drag onto a USB stick.
- **Does not stop:** someone willing to unpack the app's `asar` archive and
  read the key out of the compiled `main.js` — at that point they can decrypt
  `catalog.enc` themselves. Electron apps are not hard to unpack.
- If you need real protection against a paying customer extracting your
  catalog, that requires either a license-server-gated key (customer-specific,
  revocable, but still offline-first-breaking to some degree) or not shipping
  the raw catalog client-side at all (a hosted API). Neither is implemented
  here — ask if you want one built.

## What is real data vs. what had to be seeded

The source scrape had **no** customer records, supplier contacts, VAT rates,
purchase prices, or numeric stock quantities (only `IN_STOCK`/`OUT_OF_STOCK`).
Rather than invent business data to fill those gaps, this is what was done:

| Field | Source |
|---|---|
| Product name, description, price, promo price, brand, category tags, images, rating | **Real**, from the scrape |
| Suppliers | **Real** — one row per unique `brand` value (647 brands), flagged `is_derived_from_brand` |
| Department categories | **Real** — one per source JSON file (a partition that already existed in the data) |
| Category tags | **Real** — the flat `categories[]` arrays from each product, nested under its department |
| VAT rate | **Seeded default (19%)** — no VAT field existed in the source; editable per-product in Produits |
| Initial stock quantity | **Estimated (40 units)** for anything flagged `IN_STOCK` — no numeric quantity existed. Every seeded row is flagged `stock_estimated=1` and has an `initial_import` stock_movement recorded, so it's auditable, not hidden. Run a real inventory count (Stock screen) to clear the flag. |
| Purchase price | **Left NULL** — genuinely absent from source. Margin reports show "N/A" until an admin fills it in. |
| Customers, purchase history, loyalty | **Empty** — no customer data existed to import. The full feature (profiles, history, loyalty %, credit balance) is built and working; it's just waiting for real customers to be added. |
| 213 products without a resolved price | Imported as `status = 'needs_price'`, visible and manageable in Produits, not silently dropped, not sellable until priced. |
| Default admin/manager/cashier accounts | Standard app bootstrap, not business data — change the passwords. |

## What's implemented and tested

Core caisse flow: barcode scan → product lookup → cart (qty, line discount,
overall discount) → VAT/subtotal/discount/grand total → split cash/card
payment with change → atomic sale completion → automatic stock deduction →
receipt print → reprint. Suspend/resume sale. Refunds with stock restoration
and cash-out tracking, plus a manager/admin "cancel completed sale" shortcut
(full refund with an audit-logged reason). Cash register sessions (open, cash
in/out, close with expected-vs-actual variance), with a register picker when
more than one register is configured. Role-gated permissions
(admin/manager/cashier) for refunds, large discounts, price changes, stock
adjustments, cash operations, user management, promotions, product import,
audit-log access, and settings.

Product management (create/edit/disable, weighted-product flag), inventory
(low/out-of-stock alerts, manual adjustments *or* physical-count mode, full
catalog search, movement history), suppliers, customers (profile edit,
purchase history, loyalty %), a Dashboard (today's KPIs, best sellers,
low-stock at a glance), Reports (date presets, sales by hour/day/category/
product/cashier/payment method, stock value, CSV export), a full Audit Log
viewer, and Settings (store info/VAT/currency/receipt footer, per-user
configurable keyboard shortcuts, register management, backup & restore).

**Promotions**: percentage / fixed-amount / fixed-price / quantity-price ("3
for X") / buy-X-get-Y / category discounts, scoped to a product or category,
optionally date-windowed. Auto-applied at both the live cart preview and at
checkout (the best-matching promotion per line wins; server always
re-resolves pricing from the DB, never trusts the client). Managed from the
Promotions screen (admin/manager).

**Customer loyalty discount**: a customer's `discount_rate` is applied
automatically as an additional cart-wide discount the moment they're attached
to a sale (on top of any manual discount, capped at 95%), both in the live
total shown to the cashier and in the authoritative server-side total at
checkout.

**Product import**: CSV/JSON wizard (Import screen, admin/manager) — pick a
file, map its columns to product fields, preview the first rows, choose
whether to update existing products (matched by SKU) or skip duplicates,
commit, and see a per-row error report. Every run is recorded in
`import_history` (counts + truncated error list) for later audit.

**Backup/restore**: Settings screen lets an admin pick a save location and
write a full copy of the live database, or pick a `.db` file to restore from
(validated as a real SQLite file before it overwrites anything) — restoring
relaunches the app so it boots cleanly from the restored data.

**Barcode/QR management** (Produits → edit a product): the barcode/SKU is
editable after creation, not just at creation — every change is written to
`sku_history` (old code, new code, reason, who, when) before the SKU itself
is updated, so a label printed under an old code stays traceable back to the
product. Each product also gets a QR code (encodes the barcode by default, or
a custom payload if set) with preview, PNG download, and one-click label
printing (Code128 barcode + QR + name + price, via `jsbarcode`/`qrcode` —
both pure JS, no native/canvas dependency, consistent with the rest of the
app's offline-first stack). Labels can be printed one at a time or in bulk
for a checkbox-selected set of products from the Produits list.

**Price change history**: every edit to selling/purchase/promo price is
logged to `price_history` (old value, new value, who, when), surfaced per-
product in the edit modal. Purchase-price changes are now gated by the same
`product.price.change` permission as selling/promo price (previously only
those two were role-gated).

**Purchasing & receiving** (Commandes fournisseurs screen, admin/manager):
create a draft purchase order for a supplier with product lines (quantity +
unit cost), mark it as ordered, then receive it — partially or fully, in one
or several passes. Receiving increases stock (`stock_movements` type
`received`, distinct from a manual adjustment) and, if a unit cost differs
from the product's current `purchase_price`, updates it through the same
price-history logging as a manual edit. A PO's status
(draft → ordered → partially_received/received) is derived from its lines,
never set directly.

Reliability: every state-changing operation runs in a single SQL transaction;
on commit the DB is serialized and written to disk via write-temp-file +
`fsync` + atomic rename, so a crash can't leave a half-written database. Sale
completion is idempotent (keyed on a client-generated UUID), so retrying after
a crash/timeout can't create a duplicate sale. Existing production data is
never dropped to add new columns/tables — `electron/db.ts`'s `migrate()`
adds them via PRAGMA-checked `ALTER TABLE`, run on every boot.

Tests: `npm test` — 50 tests covering VAT/discount/total math, promotion
math (all six promotion types, including partial buy-X-get-Y groups and
"pick the best of several matching promotions"), split payment and change
calculation, and integration tests running the actual transactional service
layer against a real (temp-file) SQLite database: barcode-lookup → checkout
→ stock deduction → idempotent replay → refund → stock restoration → cash
session close, auto-applied promotions, customer loyalty pricing, fractional
(weighted-product) stock deduction, SKU/price change history, and the full
purchase order lifecycle (create → order → partial receive → full receive →
cancel-guard).

## Known gaps (not done, to be upfront about it)

- **Quick product buttons** (favorites grid) on the caisse screen aren't built
  — product search/scan/barcode is the add-to-cart path today.
- **No app icon** — `npm run dist` uses electron-builder's default Electron
  icon; drop a `.ico` in and point `build.win.icon` at it for a branded one.
- **Weighted products**: the source catalog has no products actually sold by
  weight (no numeric weight/kg field in the scrape), so `is_weighted` defaults
  to off for every imported product. The capability is fully built and tested
  (decimal quantities, `unit_label`, 0.1-step +/- buttons) — flag a product as
  weighted in Produits to use it.
- **Not built yet** (out of scope for the barcode/QR + purchasing + price-
  history pass): product expiry/batch tracking, an owner-facing
  fraud/anomaly-alert screen, per-employee performance analytics beyond what
  Reports already breaks out by cashier, and accounting-system export
  formats beyond the existing CSV. Multi-register support already exists
  (register picker, per-register suspended sales, session reports) but there
  is no single live dashboard showing all registers at once.

## Project layout

```
pos-app/
  electron/        # main process: db.ts (sql.js + crash-safe persistence +
                    # migrate()), services.ts (transactional business logic +
                    # promotion/loyalty pricing resolver), ipc.ts (permission
                    # checks + IPC wiring), importData.ts (one-time scrape
                    # import), importFile.ts (CSV/JSON product import wizard
                    # backend), main.ts (window, dialogs, backup/restore)
  shared/           # schema.sql, calc.ts (pure pricing/VAT/payment/promotion
                    # math, used by both renderer and main), types.ts
  src/              # React renderer: pages/ (Caisse, Dashboard, Produits,
                    # Stock, Ventes, Retours(in Ventes), Session caisse,
                    # Promotions, Rapports, Fournisseurs, Commandes
                    # fournisseurs, Clients, Import, Journal d'audit,
                    # Utilisateurs, Réglages), components/, store/ (zustand),
                    # lib/ (receipt.ts, labels.ts, shortcuts.ts)
  tests/            # vitest: calc.test.ts, checkout.integration.test.ts,
                    # purchasing.integration.test.ts
  data/pos.db       # the actual database (gitignore this in a real repo)
```
