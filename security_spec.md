# Security Specification & Red Team Test Plan

## Data Invariants
1. Only authenticated, email-verified store administrators (`zonottp@gmail.com` or `/admins/{uid}`) may create, update, or delete `/products/{productId}`, `/settings/{settingId}`, `/adminConfig/{configId}`, `/orderTracking/{orderId}`, `/phoneTracking/{phoneHash}`, or `/admins/{uid}`.
2. Storefront products (`/products/{productId}`) are readable by anyone for catalog browsing, while sensitive admin credentials (`/adminConfig/{configId}`) and customer PII (`/orders/{orderId}`) are strictly isolated.
3. Orders in `/orders/{orderId}` cannot be listed or read by unauthenticated guests or non-owner customers; only admins or the matching authenticated `customerUid` may read them.
4. Public order status lookup uses strictly PII-free collections: `/orderTracking/{orderId}` (no customer name, phone, address, Telegram, or payment slip) and `/phoneTracking/{phoneHash}` (SHA-256 hex digest of normalized phone -> orderIds only). Both set `allow list: if false;` so guests cannot enumerate or scrape orders or phone hashes.
5. Public `/products/{productId}` contains ONLY published products (`status == 'published'` or omitted for legacy) and strictly excludes owner-only Taobao links, CNY costs, weight/shipping rates, and markup percentages.
6. Draft products (`status == 'draft'`) and all owner-only Taobao fields (`sourceUrl`, `taobaoItemId`, `costCny`, `chinaShippingCny`, `weightKg`, `markupPercentUsed`, `suggestedPriceUsd`) live strictly in `/adminProducts/{productId}`, which enforces `allow read, write: if isAdmin();`.
7. Owner-only Taobao exchange/shipping/markup calculator settings live in `/adminConfig/telegram` (`allow read, write: if isAdmin();`), never in public `/settings/store`.
8. All document IDs (`productId`, `orderId`, `settingId`, `configId`, `uid`) must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`. Phone hash IDs (`phoneHash`) must match `^[a-f0-9]{64}$`.
9. Every document creation and update enforces strict key allowlists (`hasAll` + `hasOnly` / `affectedKeys().hasOnly()`) and strict type + size bounds (`is string && size() <= MAX`).
10. Timestamps (`createdAt`, `updatedAt`) are validated against `request.time`.

## The Dirty Dozen Payloads (Attack Vectors)
1. Unauthenticated `DELETE /products/p-1` -> **DENIED**
2. Non-admin verified user `CREATE /products/p-99` -> **DENIED**
3. Admin `CREATE /products/invalid.id` (ID poisoning with `.` or >128 chars) -> **DENIED**
4. Admin `CREATE /products/p-99` with draft status or owner-only leak (`{ ..., status: "draft", costCny: 50, sourceUrl: "https://item.taobao.com/..." }`) -> **DENIED**
5. Unauthenticated or non-admin `READ /adminProducts/p-99` or `LIST /adminProducts` -> **DENIED**
6. Unauthenticated `READ /adminConfig/telegram` (Telegram Bot Token / PIN / Taobao markup theft) -> **DENIED**
7. Unauthenticated `LIST /orders` (Customer phone/address PII scraping) -> **DENIED**
8. Non-admin user `GET /orders/MSPN-123456` belonging to another customer -> **DENIED**
9. Unverified email admin spoof (`email: "zonottp@gmail.com", email_verified: false`) -> **DENIED**
10. Guest creating `/orders/o-1` with forged `paymentStatus: "delivered"` instead of `"pending"` or `"verified"` -> **DENIED**
11. Guest `LIST /orderTracking` or `LIST /phoneTracking` (Order/phone index enumeration) -> **DENIED**
12. Non-admin `CREATE /orderTracking/MSPN-123` with PII shadow field `{ ..., customerPhone: "012345678" }` or `CREATE /admins/{uid}` -> **DENIED**

