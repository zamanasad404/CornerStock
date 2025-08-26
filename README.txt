
# CrateScan — Smart Inventory PWA

Scan crate barcodes and auto-count stock. Built as a lightweight PWA you can host on GitHub Pages.

## Features
- Live camera barcode scanning (EAN-13, UPC, ITF-14 case codes, Code-128, QR)
- Auto add by **pack size** when a case code (GTIN-14/ITF-14) is scanned
- Product master with name, pack size, quantity, reorder level, supplier
- Low stock detection with **WhatsApp alerts**
  - Manual mode: opens WhatsApp with prefilled message (tap to send)
  - Webhook mode: Cloudflare Worker → WhatsApp Cloud API for hands-free alerts
- CSV Import/Export (backup or bulk edit)
- Torch toggle (where supported), beep + optional speech feedback
- Offline support via service worker, installable PWA

## Deploy (GitHub Pages)
1. Create a repo and upload all files.
2. Enable GitHub Pages for the `main` branch (`/root`).
3. Visit the published URL. The app will prompt to install (mobile).

## WhatsApp alerts (hands-free)
- Deploy `whatsapp-worker.js` as a Cloudflare Worker.
- Add secrets: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` (from Meta).
- Put your Worker URL in **Settings → Webhook URL** and set Alert method to **Webhook**.

> If you don’t want to touch APIs, use **Manual** alert method and set your phone number. The app will open WhatsApp with a prefilled message when stock goes low.

## Notes on barcodes
- Outer case codes are typically **ITF-14 (GTIN-14)**. The app treats 14-digit reads as cases and increments by the product’s **Pack size**.
- If you scan a brand-new code, you’ll be prompted to add it to the product master.

## Privacy
All data is stored locally on the device (localStorage). For team use, consider adding a small backend or syncing via a shared spreadsheet/API.


## POS Connectors (Square & Zettle)
You can deploy dedicated Cloudflare Workers that receive official webhooks and forward line items to the POS bridge:
- `square-connector-worker.js` — Validates Square signature (HMAC-SHA1 over URL+body), extracts line items, forwards to POS bridge `/sale`.
- `zettle-connector-worker.js` — Validates Zettle signature (HMAC-SHA256 over body), extracts line items, forwards to POS bridge `/sale`.

**Mapping tip:** set your product **SKU = barcode** in your POS so the connectors can map sales to inventory barcodes without a database.
**Env vars:** `POS_BRIDGE_URL`, `POS_TEAM_ID`, and the shared webhook secrets (`SQUARE_WEBHOOK_SECRET` / `ZETTLE_WEBHOOK_SECRET`).



## Square Catalog Sync
Deploy `square-catalog-worker.js` as a Cloudflare Worker and add a secret `SQUARE_ACCESS_TOKEN` (from Square Developer Dashboard).
- The Worker exposes `GET /catalog` returning JSON: `[ { barcode, name, packSize }, ... ]` where `barcode` = SKU in Square.
- Optionally create a custom attribute `pack_size` on item variations. If absent, pack size is inferred from names like "24x".
- In the PWA (⚙︎ Settings → Square Catalog), set the Catalog Proxy URL and click **Sync from Square** in the Inventory panel.
