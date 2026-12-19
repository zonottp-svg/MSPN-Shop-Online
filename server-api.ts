import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { PRODUCTS, STORE_INFO, EXCHANGE_RATE } from './src/data/products.js';
import type { Order, StoreSettings } from './src/types/store.js';
import {
  DEFAULT_TAOBAO_PRICING,
  extractTaobaoReference,
  findDuplicateTaobaoProduct,
  generateNextTaobaoCode,
  sanitizePublicProduct,
} from './src/lib/taobaoImport.js';
import {
  analyzeTaobaoScreenshotWithGemini,
  fetchTaobaoProductServerSide,
} from './server-taobao.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Data file paths (Vercel Serverless mounts /var/task read-only, so runtime writes use /tmp)
const IS_VERCEL = Boolean(process.env.VERCEL);
const SEED_DATA_DIR = fs.existsSync(path.resolve(process.cwd(), 'data', 'store-db.json'))
  ? path.resolve(process.cwd(), 'data')
  : path.resolve(__dirname, 'data');
const SEED_DB_FILE = path.join(SEED_DATA_DIR, 'store-db.json');
const RUNTIME_DB_FILE = IS_VERCEL ? '/tmp/mspn-store-db.json' : SEED_DB_FILE;
const MEDIA_DIR = IS_VERCEL ? '/tmp/mspn-media' : path.join(SEED_DATA_DIR, 'media');

if (!IS_VERCEL && !fs.existsSync(SEED_DATA_DIR)) {
  fs.mkdirSync(SEED_DATA_DIR, { recursive: true });
}
try {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
} catch (err) {
  console.warn('Could not initialize media directory:', err);
}

const ADMIN_EMAIL_LOWER = 'zonottp@gmail.com';
let cachedFirebaseApiKey: string | null = null;

function getFirebaseApiKey(): string {
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;
  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidatePaths) {
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
        if (parsed?.apiKey) {
          cachedFirebaseApiKey = String(parsed.apiKey);
          return cachedFirebaseApiKey;
        }
      }
    } catch {
      // ignore config read error
    }
  }
  cachedFirebaseApiKey = '';
  return '';
}

async function isAuthorizedAdminRequest(req: express.Request, bodyPin?: unknown): Promise<boolean> {
  if (typeof bodyPin === 'string' && bodyPin.length > 0 && bodyPin === db.settings.adminPin) {
    return true;
  }
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const idToken = match[1].trim();
  const apiKey = getFirebaseApiKey();
  if (!idToken || !apiKey) return false;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return false;
    const data = await resp.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    return Boolean(
      user &&
        user.emailVerified === true &&
        typeof user.email === 'string' &&
        user.email.toLowerCase() === ADMIN_EMAIL_LOWER
    );
  } catch {
    return false;
  }
}

// Default initial state
const defaultSettings: StoreSettings = {
  storeName: STORE_INFO.name,
  taglineKh: STORE_INFO.taglineKh,
  bannerText:
    '✨ ទទួលកម្ម៉ង់ទំនិញ Pre-order ពីប្រទេសចិន គុណភាពល្អ តម្លៃសមរម្យ រង់ចាំ ៧-១៤ ថ្ងៃ · សេវាដឹកទូទាំង ២៥ ខេត្ត-ក្រុង ✨',
  waitDays: STORE_INFO.waitDays,
  ownerName: STORE_INFO.ownerName,
  usdAccount: STORE_INFO.usdAccount,
  khrAccount: STORE_INFO.khrAccount,
  telegramHandle: STORE_INFO.telegramHandle,
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  phone1: STORE_INFO.phone1,
  phone2: STORE_INFO.phone2,
  deliveryNoticeKh: STORE_INFO.deliveryKh,
  exchangeRate: EXCHANGE_RATE,
  adminPin: '1234',
  taobaoCnyPerUsd: DEFAULT_TAOBAO_PRICING.cnyPerUsd,
  shippingPerKgUsd: DEFAULT_TAOBAO_PRICING.shippingPerKgUsd,
  defaultMarkupPercent: DEFAULT_TAOBAO_PRICING.markupPercent,
  priceRoundingStep: DEFAULT_TAOBAO_PRICING.roundingStep,
};

interface DbState {
  settings: StoreSettings;
  products: any[];
  orders: Order[];
}

function loadDb(): DbState {
  try {
    const dbPathToRead = fs.existsSync(RUNTIME_DB_FILE)
      ? RUNTIME_DB_FILE
      : fs.existsSync(SEED_DB_FILE)
      ? SEED_DB_FILE
      : '';

    if (dbPathToRead) {
      const data = fs.readFileSync(dbPathToRead, 'utf-8');
      const parsed = JSON.parse(data);
      const storedProducts: any[] = Array.isArray(parsed.products) ? parsed.products : PRODUCTS;

      // Only backfill missing fields for legacy items that predate images/colors support; never restore deleted images or deleted products
      const defaultMap = new Map(PRODUCTS.map((p) => [p.id, p]));
      const enrichedProducts = storedProducts.map((prod) => {
        const def = defaultMap.get(prod.id);
        if (!def) return prod;
        return {
          ...prod,
          images: Array.isArray(prod.images)
            ? prod.images
            : def.images || (prod.image ? [prod.image] : []),
          colors: Array.isArray(prod.colors) ? prod.colors : def.colors || [],
        };
      });

      const state: DbState = {
        settings: { ...defaultSettings, ...(parsed.settings || {}) },
        products: enrichedProducts,
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      };

      if (IS_VERCEL && !fs.existsSync(RUNTIME_DB_FILE)) {
        saveDb(state);
      }
      return state;
    }
  } catch (err) {
    console.error('Error reading db file:', err);
  }

  // Initial state
  const initial: DbState = {
    settings: defaultSettings,
    products: PRODUCTS,
    orders: [],
  };
  saveDb(initial);
  return initial;
}

function saveDb(state: DbState) {
  try {
    fs.writeFileSync(RUNTIME_DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error saving db file:', err);
  }
}

let db = loadDb();

function escapeTelegramHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Telegram Bot Helper
async function sendTelegramNotification(
  token: string,
  chatId: string,
  message: string,
  photoBase64?: string
): Promise<{ success: boolean; error?: string }> {
  if (!token || !chatId) {
    return { success: false, error: 'Telegram Bot Token ឬ Chat ID មិនទាន់បានកំណត់' };
  }

  try {
    // If photo is provided, send photo with caption (send full text separately if > 1024 chars so HTML & links never truncate)
    if (photoBase64 && photoBase64.startsWith('data:image')) {
      const match = photoBase64.match(/^data:image\/(\w+);base64,(.+)$/);
      if (match) {
        const imageType = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        const needsSeparateMessage = message.length > 1024;
        const formData = new FormData();
        formData.append('chat_id', chatId);
        formData.append(
          'caption',
          needsSeparateMessage ? '🧾 <b>វិក្កយបត្របង់ប្រាក់ (Payment Slip)</b>' : message
        );
        formData.append('parse_mode', 'HTML');
        formData.append(
          'photo',
          new Blob([buffer], { type: `image/${imageType}` }),
          `slip.${imageType}`
        );

        const photoRes = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: 'POST',
          body: formData,
        });

        const photoData = await photoRes.json();
        if (photoData.ok) {
          if (!needsSeparateMessage) {
            return { success: true };
          }
          // Send complete un-truncated message right after the slip photo
          const fullRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: message,
              parse_mode: 'HTML',
            }),
          });
          const fullData = await fullRes.json();
          if (fullData.ok) {
            return { success: true };
          }
          return { success: false, error: fullData.description || 'Telegram API Error' };
        }
        console.warn('sendPhoto failed, falling back to sendMessage:', photoData.description);
      }
    }

    // Text fallback
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML',
      }),
    });

    const data = await res.json();
    if (data.ok) {
      return { success: true };
    }
    return { success: false, error: data.description || 'Telegram API Error' };
  } catch (err: any) {
    console.error('Telegram notification error:', err);
    return { success: false, error: err.message || 'Network error' };
  }
}

// ----------------- API ENDPOINTS -----------------

// 1. Get Store Settings & Public Info (strictly excludes owner-only pricing/PIN/bot tokens)
app.get('/api/settings', (_req, res) => {
  const {
    adminPin: _pin,
    telegramBotToken,
    taobaoCnyPerUsd: _cny,
    shippingPerKgUsd: _ship,
    defaultMarkupPercent: _markup,
    priceRoundingStep: _step,
    ...publicSettings
  } = db.settings;
  res.json({
    settings: {
      ...publicSettings,
      hasBotToken: Boolean(telegramBotToken),
    },
  });
});

// 2. Admin Get Full Settings (requires PIN)
app.post('/api/admin/settings', (req, res) => {
  const { pin } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'លេខកូដសម្ងាត់មិនត្រឹមត្រូវ (Invalid PIN)' });
  }
  res.json({ settings: db.settings });
});

// 3. Admin Update Settings (requires PIN)
app.put('/api/admin/settings', (req, res) => {
  const { pin, newSettings } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'លេខកូដសម្ងាត់មិនត្រឹមត្រូវ (Invalid PIN)' });
  }

  db.settings = {
    ...db.settings,
    ...newSettings,
  };
  saveDb(db);
  res.json({ success: true, settings: db.settings });
});

// 4. Test Telegram Bot
app.post('/api/telegram/test', async (req, res) => {
  const { token, chatId } = req.body || {};
  const botToken = token || db.settings.telegramBotToken;
  const targetChatId = chatId || db.settings.telegramChatId;

  if (!botToken || !targetChatId) {
    return res.status(400).json({ error: 'សូមបញ្ចូល Bot Token និង Chat ID ដើម្បីតេស្ត' });
  }

  const testMsg = `🔔 <b>MSPN ONLINE STORE - តេស្តភ្ជាប់ Telegram Bot</b>\n\n✅ ការភ្ជាប់ជោគជ័យ! រាល់ពេលមានអតិថិជនបញ្ជាទិញលើវេបសាយ ប្រព័ន្ធនឹងផ្ញើសារមកកាន់ទីនេះភ្លាមៗ។\n⏰ ម៉ោង៖ ${new Date().toLocaleString('km-KH')}`;

  const result = await sendTelegramNotification(botToken, targetChatId, testMsg);
  if (result.success) {
    res.json({ success: true, message: 'បានផ្ញើសារតេស្តទៅកាន់ Telegram ជោគជ័យ!' });
  } else {
    res.status(400).json({ success: false, error: result.error });
  }
});

// 5. Get Public Storefront Products (Published only, strictly strips owner-only Taobao/cost fields)
app.get('/api/products', (_req, res) => {
  const publicProducts = db.products
    .filter((p) => p && p.status !== 'draft')
    .map((p) => sanitizePublicProduct(p));
  res.json({ products: publicProducts });
});

// 5b. Admin Get All Products (Drafts + Published + private Taobao/cost fields, PIN-gated)
app.post('/api/admin/products/list', (req, res) => {
  const { pin } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'លេខកូដសម្ងាត់ Admin មិនត្រឹមត្រូវ (Invalid PIN)' });
  }
  res.json({ products: db.products });
});

// 6. Admin Create Product (or upsert when synced with matching id)
app.post('/api/admin/products', async (req, res) => {
  const { pin, product, forceDuplicate } = req.body || {};
  if (!(await isAuthorizedAdminRequest(req, pin))) {
    return res.status(401).json({ error: 'លេខកូដ PIN មិនត្រឹមត្រូវ (Invalid PIN)' });
  }
  if (!product || !String(product.nameKh || '').trim()) {
    return res.status(400).json({ error: 'សូមបញ្ចូលឈ្មោះទំនិញជាភាសាខ្មែរ' });
  }

  const existingByIdIdx = product.id ? db.products.findIndex((p) => p.id === product.id) : -1;

  if (existingByIdIdx === -1 && (product.sourceUrl || product.taobaoItemId) && !forceDuplicate) {
    const dup =
      (product.sourceUrl ? findDuplicateTaobaoProduct(String(product.sourceUrl), db.products) : null) ||
      (product.taobaoItemId
        ? findDuplicateTaobaoProduct(`https://item.taobao.com/item.htm?id=${product.taobaoItemId}`, db.products)
        : null);
    if (dup) {
      return res.status(409).json({
        error: `លីង Taobao នេះមានរួចហើយនៅលើទំនិញ "${dup.nameKh}" (${dup.code})`,
        duplicateProduct: { id: dup.id, code: dup.code, nameKh: dup.nameKh, status: dup.status || 'published' },
      });
    }
  }

  const taobaoRef = product.sourceUrl ? extractTaobaoReference(String(product.sourceUrl)) : null;
  const resolvedItemId = String(product.taobaoItemId || taobaoRef?.itemId || '').trim();
  const generatedCode =
    product.code ||
    (product.isTaobaoImport ? generateNextTaobaoCode(db.products) : `MSPN-${Date.now().toString().slice(-4)}`);

  const newProduct = {
    ...product,
    id: product.id || `p-${Date.now()}`,
    code: generatedCode,
    category: product.category || 'clothing',
    categoryKh: product.categoryKh || 'ខោអាវ',
    priceUsd: Number(product.priceUsd) || 0,
    sizes: Array.isArray(product.sizes) && product.sizes.length > 0 ? product.sizes : ['Free Size'],
    colors: Array.isArray(product.colors) ? product.colors : [],
    descriptionKh: product.descriptionKh || '',
    status: product.status === 'draft' ? 'draft' : 'published',
    waitDays: product.waitDays || '៧-១៤ ថ្ងៃ',
    ...(taobaoRef?.cleanUrl ? { sourceUrl: taobaoRef.cleanUrl } : {}),
    ...(resolvedItemId ? { taobaoItemId: resolvedItemId } : {}),
    rating: Number.isFinite(Number(product.rating)) ? Number(product.rating) : 0,
    reviewCount: Number.isFinite(Number(product.reviewCount)) ? Number(product.reviewCount) : 0,
  };

  if (existingByIdIdx !== -1) {
    db.products[existingByIdIdx] = { ...db.products[existingByIdIdx], ...newProduct };
  } else {
    db.products.unshift(newProduct);
  }
  saveDb(db);
  res.json({ success: true, product: newProduct });
});

// 7. Admin Update Product
app.put('/api/admin/products/:id', async (req, res) => {
  const { pin, product } = req.body || {};
  if (!(await isAuthorizedAdminRequest(req, pin))) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }

  const index = db.products.findIndex((p) => p.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Product not found' });
  }

  db.products[index] = { ...db.products[index], ...product, id: req.params.id };
  saveDb(db);
  res.json({ success: true, product: db.products[index] });
});

// 8. Admin Delete Product
app.delete('/api/admin/products/:id', (req, res) => {
  const pin = req.body?.pin || (req.query?.pin as string);
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }

  db.products = db.products.filter((p) => p.id !== req.params.id);
  saveDb(db);
  res.json({ success: true });
});

// 9. Customer Place Order (Direct in website)
app.post('/api/orders', async (req, res) => {
  const orderData = req.body || {};

  if (!orderData.customerName || !orderData.customerPhone || !orderData.items || orderData.items.length === 0) {
    return res.status(400).json({ error: 'សូមបំពេញឈ្មោះ លេខទូរសព្ទ និងជ្រើសរើសទំនិញ' });
  }

  // Enrich items with product sourceUrl from DB if not sent by client
  const enrichedItems = (orderData.items as any[]).map((item) => {
    const dbProd = db.products.find(
      (p) => p.id === item.productId || (item.productCode && p.code === item.productCode)
    );
    const resolvedSourceUrl = item.sourceUrl || dbProd?.sourceUrl || '';
    return {
      ...item,
      ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
    };
  });

  const orderId = `MSPN-${Date.now().toString().slice(-6)}`;
  const newOrder: Order = {
    id: orderId,
    createdAt: new Date().toISOString(),
    customerName: orderData.customerName,
    customerPhone: orderData.customerPhone,
    customerAddress: orderData.customerAddress || 'មិនបានបញ្ជាក់',
    customerTelegram: orderData.customerTelegram || '',
    customerNote: orderData.customerNote || '',
    items: enrichedItems,
    totalUsd: orderData.totalUsd,
    totalKhr: orderData.totalKhr,
    paymentMethod: orderData.paymentMethod || 'aba_khqr',
    paymentSlipUrl: orderData.paymentSlipUrl,
    paymentStatus: orderData.paymentSlipUrl ? 'verified' : 'pending',
    telegramNotificationStatus: 'not_configured',
  };

  // Build formatted HTML message for Telegram
  let tgMessage = `🛍️ <b>[${escapeTelegramHtml(db.settings.storeName)}] ការបញ្ជាទិញថ្មី #${escapeTelegramHtml(newOrder.id)}</b>\n`;
  tgMessage += `━━━━━━━━━━━━━━━━━━━━\n`;
  tgMessage += `👤 <b>អតិថិជន៖</b> ${escapeTelegramHtml(newOrder.customerName)}\n`;
  tgMessage += `📞 <b>ទូរសព្ទ៖</b> <code>${escapeTelegramHtml(newOrder.customerPhone)}</code>\n`;
  tgMessage += `📍 <b>ទីតាំង៖</b> ${escapeTelegramHtml(newOrder.customerAddress)}\n`;
  if (newOrder.customerTelegram) {
    tgMessage += `💬 <b>Telegram៖</b> ${escapeTelegramHtml(newOrder.customerTelegram)}\n`;
  }
  if (newOrder.customerNote) {
    tgMessage += `📝 <b>ចំណាំ៖</b> ${escapeTelegramHtml(newOrder.customerNote)}\n`;
  }
  tgMessage += `━━━━━━━━━━━━━━━━━━━━\n`;
  tgMessage += `📦 <b>ទំនិញដែលបានកុម្ម៉ង់ (${newOrder.items.reduce((s: number, it: any) => s + (Number(it.quantity) || 1), 0)} មុខ)៖</b>\n`;

  newOrder.items.forEach((item, idx) => {
    tgMessage += `${idx + 1}. <b>${escapeTelegramHtml(item.productNameKh)}</b> (${escapeTelegramHtml(item.productCode)})\n`;
    tgMessage += `   ▫️ ទំហំ៖ ${escapeTelegramHtml(item.selectedSize)} | ពណ៌៖ ${escapeTelegramHtml(item.selectedColor)}\n`;
    tgMessage += `   ▫️ ចំនួន៖ ${item.quantity} x $${item.unitPriceUsd.toFixed(2)} = <b>$${item.totalPriceUsd.toFixed(2)}</b>\n`;
    if (item.sourceUrl) {
      const safeUrl = escapeTelegramHtml(item.sourceUrl.trim());
      if (/^https?:\/\//i.test(item.sourceUrl.trim())) {
        tgMessage += `   🔗 <b>លីងទំនិញ៖</b> <a href="${safeUrl}">${safeUrl}</a>\n`;
      } else {
        tgMessage += `   🔗 <b>លីងទំនិញ៖</b> ${safeUrl}\n`;
      }
    }
  });

  const tgDepositUsd = Math.round(Number(newOrder.totalUsd || 0) * 50) / 100;
  const tgRemainingUsd = Math.round((Number(newOrder.totalUsd || 0) - tgDepositUsd) * 100) / 100;
  tgMessage += `━━━━━━━━━━━━━━━━━━━━\n`;
  tgMessage += `💰 <b>សរុប៖ $${newOrder.totalUsd.toFixed(2)} (${newOrder.totalKhr.toLocaleString()} ៛)</b>\n`;
  if (newOrder.paymentMethod === 'deposit_aba') {
    tgMessage += `💳 <b>ការទូទាត់៖</b> កក់ប្រាក់ ៥០% តាម ABA\n`;
    tgMessage += `💵 <b>ប្រាក់កក់ ៥០%៖</b> $${tgDepositUsd.toFixed(2)} | <b>នៅសល់៖</b> $${tgRemainingUsd.toFixed(2)}\n`;
  } else {
    tgMessage += `💳 <b>ការទូទាត់៖</b> បង់ពេញ ១០០% (ABA Bank KHQR)\n`;
  }
  tgMessage += `🧾 <b>វិក្កយបត្រ (Slip)៖</b> ${newOrder.paymentSlipUrl ? '✅ មានភ្ជាប់រូបភាព' : '⏳ រង់ចាំពិនិត្យ'}\n`;
  tgMessage += `⏰ <b>កាលបរិច្ឆេទ៖</b> ${new Date().toLocaleString('km-KH')}`;

  // Dispatch to Telegram Bot if configured
  if (db.settings.telegramBotToken && db.settings.telegramChatId) {
    const tgResult = await sendTelegramNotification(
      db.settings.telegramBotToken,
      db.settings.telegramChatId,
      tgMessage,
      newOrder.paymentSlipUrl
    );

    if (tgResult.success) {
      newOrder.telegramNotificationStatus = 'sent';
    } else {
      newOrder.telegramNotificationStatus = 'failed';
      newOrder.telegramError = tgResult.error;
    }
  }

  // Save order to DB
  db.orders.unshift(newOrder);
  saveDb(db);

  // Never expose owner sourceUrl links in customer HTTP response
  const customerSafeOrder: Order = {
    ...newOrder,
    items: newOrder.items.map(({ sourceUrl: _src, ...rest }) => rest),
  };

  res.json({
    success: true,
    order: customerSafeOrder,
    telegramNotificationStatus: newOrder.telegramNotificationStatus,
  });
});

// 10. Admin Get Orders
app.post('/api/admin/orders', (req, res) => {
  const { pin } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }
  res.json({ orders: db.orders });
});

// 11. Admin Update Order Status
app.patch('/api/admin/orders/:id/status', (req, res) => {
  const { pin, status, orderSnapshot } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }

  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    if (orderSnapshot && typeof orderSnapshot === 'object') {
      const createdOrder: Order = {
        ...orderSnapshot,
        id: req.params.id,
        paymentStatus: status,
        updatedAt: new Date().toISOString(),
      };
      db.orders.unshift(createdOrder);
      saveDb(db);
      return res.json({ success: true, order: createdOrder });
    }
    return res.status(404).json({ error: 'Order not found' });
  }

  order.paymentStatus = status;
  order.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ success: true, order });
});

// 12. Customer Track Order by Phone or Order ID
app.get('/api/orders/track', (req, res) => {
  const query = ((req.query.q || req.query.phone || req.query.orderId || '') as string).trim();
  if (!query) {
    return res.status(400).json({ error: 'សូមបញ្ចូលលេខទូរសព្ទ ឬលេខកូដបញ្ជាទិញ' });
  }

  const rawClean = query.toLowerCase().replace(/^#/, '').replace(/[\s\-\(\)+]/g, '');
  const phoneNormalized =
    rawClean.startsWith('855') && rawClean.length >= 10 ? `0${rawClean.slice(3)}` : rawClean;

  const matched = db.orders.filter((order) => {
    const cleanId = order.id.toLowerCase().replace(/[\s\-]/g, '');
    const rawPhone = (order.customerPhone || '').replace(/[\s\-\(\)+]/g, '');
    const normPhone =
      rawPhone.startsWith('855') && rawPhone.length >= 10 ? `0${rawPhone.slice(3)}` : rawPhone;
    return (
      cleanId.includes(rawClean) ||
      (rawPhone.length >= 6 &&
        (rawPhone.includes(rawClean) || normPhone.includes(phoneNormalized)))
    );
  });

  // Strip internal/sensitive fields for public response
  const sanitized = matched.map((o) => ({
    id: o.id,
    createdAt: o.createdAt,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    customerAddress: o.customerAddress,
    items: Array.isArray(o.items) ? o.items.map(({ sourceUrl: _src, ...rest }) => rest) : [],
    totalUsd: o.totalUsd,
    totalKhr: o.totalKhr,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paymentSlipUploaded: Boolean(o.paymentSlipUrl),
    trackingNumber: o.trackingNumber,
    carrierName: o.carrierName,
    estimatedArrival: o.estimatedArrival,
    trackingNote: o.trackingNote,
    updatedAt: o.updatedAt,
  }));

  res.json({ success: true, count: sanitized.length, orders: sanitized });
});

// 13. Admin Update Tracking Details
app.patch('/api/admin/orders/:id/tracking', (req, res) => {
  const {
    pin,
    trackingNumber,
    carrierName,
    estimatedArrival,
    trackingNote,
    paymentStatus,
    orderSnapshot,
  } = req.body || {};
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }

  let targetOrder = db.orders.find((o) => o.id === req.params.id);
  if (!targetOrder) {
    if (orderSnapshot && typeof orderSnapshot === 'object') {
      const createdOrder: Order = {
        ...orderSnapshot,
        id: req.params.id,
      };
      db.orders.unshift(createdOrder);
      targetOrder = createdOrder;
    } else {
      return res.status(404).json({ error: 'Order not found' });
    }
  }

  if (trackingNumber !== undefined) targetOrder.trackingNumber = trackingNumber;
  if (carrierName !== undefined) targetOrder.carrierName = carrierName;
  if (estimatedArrival !== undefined) targetOrder.estimatedArrival = estimatedArrival;
  if (trackingNote !== undefined) targetOrder.trackingNote = trackingNote;
  if (paymentStatus) targetOrder.paymentStatus = paymentStatus;
  targetOrder.updatedAt = new Date().toISOString();

  saveDb(db);
  res.json({ success: true, order: targetOrder });
});

// 14. Admin Delete Order
app.delete('/api/admin/orders/:id', (req, res) => {
  const pin = req.body?.pin || (req.query?.pin as string);
  if (pin !== db.settings.adminPin) {
    return res.status(401).json({ error: 'Invalid PIN' });
  }

  db.orders = db.orders.filter((o) => o.id !== req.params.id);
  saveDb(db);
  res.json({ success: true });
});

// 15. Serve Downloaded Supplier Media Safely From Shop Storage (No External Hotlinking)
app.get('/api/media/:filename', (req, res) => {
  const filename = String(req.params.filename || '').trim();
  if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/i.test(filename)) {
    return res.status(400).json({ error: 'Invalid media filename' });
  }
  const resolvedDir = path.resolve(MEDIA_DIR);
  const resolvedFile = path.resolve(resolvedDir, filename);
  if (!resolvedFile.startsWith(resolvedDir + path.sep) || !fs.existsSync(resolvedFile)) {
    return res.status(404).json({ error: 'Media not found' });
  }
  const ext = path.extname(filename).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
  };
  res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(resolvedFile);
});

// 16. Server-Side Taobao/Tmall Auto-Fill & Honest Failure Reporting (No Fabricated Data)
app.post('/api/admin/import-taobao', async (req, res) => {
  const { pin, taobaoInput } = req.body || {};
  if (!(await isAuthorizedAdminRequest(req, pin))) {
    return res.status(401).json({ error: 'លេខកូដសម្ងាត់ Admin មិនត្រឹមត្រូវ (Invalid PIN)' });
  }

  const rawInput = String(taobaoInput || '');
  const result = await fetchTaobaoProductServerSide(rawInput, MEDIA_DIR);

  const dupByResolved = result.resolvedUrl
    ? findDuplicateTaobaoProduct(result.resolvedUrl, db.products)
    : null;
  const dupByInitial = result.reference.cleanUrl
    ? findDuplicateTaobaoProduct(result.reference.cleanUrl, db.products)
    : null;
  const dupById = result.reference.itemId
    ? findDuplicateTaobaoProduct(`https://item.taobao.com/item.htm?id=${result.reference.itemId}`, db.products)
    : null;
  const duplicate = dupByResolved || dupByInitial || dupById;

  return res.status(200).json({
    ...result,
    duplicateProduct: duplicate
      ? { id: duplicate.id, code: duplicate.code, nameKh: duplicate.nameKh, status: duplicate.status || 'published' }
      : null,
  });
});

// 17. Taobao App Screenshot AI Extraction (Server-Side Gemini Vision, Honest Fallback When Unavailable)
app.post('/api/admin/analyze-taobao-screenshot', async (req, res) => {
  const { pin, imageDataUrl, mimeType } = req.body || {};
  if (!(await isAuthorizedAdminRequest(req, pin))) {
    return res.status(401).json({ error: 'លេខកូដសម្ងាត់ Admin មិនត្រឹមត្រូវ (Invalid PIN)' });
  }

  const result = await analyzeTaobaoScreenshotWithGemini(
    String(imageDataUrl || ''),
    mimeType ? String(mimeType) : undefined
  );
  return res.status(200).json(result);
});

export default app;
