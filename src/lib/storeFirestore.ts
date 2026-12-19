import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { PRODUCTS, Product, STORE_INFO, EXCHANGE_RATE } from '../data/products';
import { Order, StoreSettings } from '../types/store';
import { DEFAULT_TAOBAO_PRICING, sanitizePublicProduct } from './taobaoImport';

export interface StorePublicSettingsDoc {
  storeName: string;
  taglineKh: string;
  bannerText: string;
  waitDays: string;
  ownerName: string;
  usdAccount: string;
  khrAccount: string;
  telegramHandle: string;
  phone1: string;
  phone2: string;
  deliveryNoticeKh: string;
  exchangeRate: number;
  catalogInitialized: boolean;
  updatedAt?: any;
}

export interface AdminConfigDoc {
  telegramBotToken: string;
  telegramChatId: string;
  adminPin: string;
  taobaoCnyPerUsd?: number;
  shippingPerKgUsd?: number;
  defaultMarkupPercent?: number;
  priceRoundingStep?: 0.5 | 1;
  updatedAt?: any;
}

const DEFAULT_BANNER_TEXT =
  '✨ ទទួលកម្ម៉ង់ទំនិញ Pre-order ពីប្រទេសចិន គុណភាពល្អ តម្លៃសមរម្យ រង់ចាំ ៧-១៤ ថ្ងៃ · សេវាដឹកទូទាំង ២៥ ខេត្ត-ក្រុង ✨';

export const DEFAULT_PUBLIC_SETTINGS: Omit<StorePublicSettingsDoc, 'updatedAt'> = {
  storeName: STORE_INFO.name,
  taglineKh: STORE_INFO.taglineKh,
  bannerText: DEFAULT_BANNER_TEXT,
  waitDays: STORE_INFO.waitDays,
  ownerName: STORE_INFO.ownerName,
  usdAccount: STORE_INFO.usdAccount,
  khrAccount: STORE_INFO.khrAccount,
  telegramHandle: STORE_INFO.telegramHandle,
  phone1: STORE_INFO.phone1,
  phone2: STORE_INFO.phone2,
  deliveryNoticeKh: STORE_INFO.deliveryKh,
  exchangeRate: EXCHANGE_RATE,
  catalogInitialized: false,
};

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-');
  return cleaned.slice(0, 128) || `id-${Date.now()}`;
}

function buildCoreProductFields(product: Partial<Product>, safeId: string) {
  const rawGallery = Array.isArray(product.images)
    ? product.images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 12)
    : [];
  const primaryImage =
    (typeof product.image === 'string' && product.image.trim()) ||
    rawGallery[0] ||
    '/assets/images/blank_black_tshirt_1797500316678.jpg';
  const normalizedGallery = rawGallery.length > 0 ? rawGallery : [primaryImage];

  const normalizedSizes =
    Array.isArray(product.sizes) && product.sizes.length > 0
      ? product.sizes.map((s) => String(s || '').trim().slice(0, 80)).filter(Boolean).slice(0, 24)
      : ['Free Size'];

  const normalizedColors = Array.isArray(product.colors)
    ? product.colors
        .filter((c) => c && typeof c.name === 'string' && c.name.trim())
        .slice(0, 20)
        .map((c) => {
          const item: Record<string, any> = {
            name: String(c.name).trim().slice(0, 80),
            hex: String(c.hex || '#111111').trim().slice(0, 20),
          };
          if (c.image) item.image = String(c.image).slice(0, 600000);
          if (typeof c.priceDiffUsd === 'number' && Number.isFinite(c.priceDiffUsd) && c.priceDiffUsd !== 0) {
            item.priceDiffUsd = Math.round(c.priceDiffUsd * 100) / 100;
          }
          return item;
        })
    : [];

  const payload: Record<string, any> = {
    id: safeId,
    code: String(product.code || `MSPN-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
    nameKh: String(product.nameKh || 'ទំនិញថ្មី').trim().slice(0, 300),
    nameEn: String(product.nameEn || '').trim().slice(0, 300),
    category: String(product.category || 'clothing').trim().slice(0, 64) || 'clothing',
    categoryKh: String(product.categoryKh || 'ខោអាវ').trim().slice(0, 100) || 'ខោអាវ',
    priceUsd: Number.isFinite(Number(product.priceUsd)) ? Math.max(0, Number(product.priceUsd)) : 0,
    image: primaryImage.slice(0, 600000),
    images: normalizedGallery.map((img) => img.slice(0, 600000)),
    sizes: normalizedSizes.length > 0 ? normalizedSizes : ['Free Size'],
    colors: normalizedColors,
    descriptionKh: String(product.descriptionKh || '').trim().slice(0, 4000),
    rating: Number.isFinite(Number(product.rating)) ? Math.min(5, Math.max(0, Number(product.rating))) : 0,
    reviewCount: Number.isFinite(Number(product.reviewCount)) ? Math.max(0, Number(product.reviewCount)) : 0,
    sortOrder: Number.isFinite(Number((product as any).sortOrder))
      ? Number((product as any).sortOrder)
      : Date.now(),
  };

  if (Number.isFinite(Number(product.originalPriceUsd)) && Number(product.originalPriceUsd) > 0) {
    payload.originalPriceUsd = Number(product.originalPriceUsd);
  }
  if (typeof product.badge === 'string' && product.badge.trim()) {
    payload.badge = product.badge.trim().slice(0, 80);
  }
  if (product.sizePriceDiffs && typeof product.sizePriceDiffs === 'object') {
    const cleanDiffs: Record<string, number> = {};
    Object.entries(product.sizePriceDiffs).forEach(([k, v]) => {
      const cleanKey = String(k || '').trim().slice(0, 80);
      const numVal = Number(v);
      if (cleanKey && Number.isFinite(numVal) && numVal !== 0) {
        cleanDiffs[cleanKey] = Math.round(numVal * 100) / 100;
      }
    });
    if (Object.keys(cleanDiffs).length > 0) {
      payload.sizePriceDiffs = cleanDiffs;
    }
  }
  if (typeof product.sizeChartNoteKh === 'string' && product.sizeChartNoteKh.trim()) {
    payload.sizeChartNoteKh = product.sizeChartNoteKh.trim().slice(0, 1000);
  }
  if (typeof product.waitDays === 'string' && product.waitDays.trim()) {
    payload.waitDays = product.waitDays.trim().slice(0, 80);
  }
  if (typeof product.isSampleImage === 'boolean') {
    payload.isSampleImage = product.isSampleImage;
  }

  return payload;
}

/**
 * Strictly sanitized payload for public `/products` collection:
 * Always published, never contains sourceUrl or CNY/shipping/markup owner fields.
 */
function buildPublicProductPayload(product: Partial<Product>, idOverride?: string) {
  const safeId = sanitizeId(idOverride || product.id || `p-${Date.now()}`);
  const payload = buildCoreProductFields(product, safeId);
  payload.status = 'published';
  return { safeId, payload };
}

/**
 * Full admin payload for `/adminProducts` private workspace:
 * Stores Draft/Published status plus owner-only Taobao reference & cost calculation fields.
 */
function buildAdminProductPayload(product: Partial<Product>, idOverride?: string) {
  const safeId = sanitizeId(idOverride || product.id || `p-${Date.now()}`);
  const payload = buildCoreProductFields(product, safeId);
  payload.status = product.status === 'draft' ? 'draft' : 'published';

  if (typeof product.sourceUrl === 'string' && product.sourceUrl.trim()) {
    payload.sourceUrl = product.sourceUrl.trim().slice(0, 1500);
  }
  if (typeof product.taobaoItemId === 'string' && product.taobaoItemId.trim()) {
    payload.taobaoItemId = product.taobaoItemId.trim().slice(0, 64);
  }
  if (typeof product.referenceTitleZh === 'string' && product.referenceTitleZh.trim()) {
    payload.referenceTitleZh = product.referenceTitleZh.trim().slice(0, 500);
  }
  if (typeof product.referenceShopName === 'string' && product.referenceShopName.trim()) {
    payload.referenceShopName = product.referenceShopName.trim().slice(0, 200);
  }
  if (typeof product.taobaoScreenshotUrl === 'string' && product.taobaoScreenshotUrl.trim()) {
    payload.taobaoScreenshotUrl = product.taobaoScreenshotUrl.trim().slice(0, 600000);
  }
  if (typeof product.costCny === 'number' && Number.isFinite(product.costCny) && product.costCny >= 0) {
    payload.costCny = product.costCny;
  }
  if (typeof product.chinaShippingCny === 'number' && Number.isFinite(product.chinaShippingCny) && product.chinaShippingCny >= 0) {
    payload.chinaShippingCny = product.chinaShippingCny;
  }
  if (typeof product.weightKg === 'number' && Number.isFinite(product.weightKg) && product.weightKg >= 0) {
    payload.weightKg = product.weightKg;
  }
  if (typeof product.cnyRateUsed === 'number' && Number.isFinite(product.cnyRateUsed) && product.cnyRateUsed > 0) {
    payload.cnyRateUsed = product.cnyRateUsed;
  }
  if (typeof product.shippingPerKgUsed === 'number' && Number.isFinite(product.shippingPerKgUsed) && product.shippingPerKgUsed >= 0) {
    payload.shippingPerKgUsed = product.shippingPerKgUsed;
  }
  if (typeof product.markupPercentUsed === 'number' && Number.isFinite(product.markupPercentUsed) && product.markupPercentUsed >= 0) {
    payload.markupPercentUsed = product.markupPercentUsed;
  }
  if (product.roundingStepUsed === 0.5 || product.roundingStepUsed === 1) {
    payload.roundingStepUsed = product.roundingStepUsed;
  }
  if (typeof product.calculatedCostUsd === 'number' && Number.isFinite(product.calculatedCostUsd) && product.calculatedCostUsd >= 0) {
    payload.calculatedCostUsd = product.calculatedCostUsd;
  }
  if (
    typeof product.calculatedIntlShippingUsd === 'number' &&
    Number.isFinite(product.calculatedIntlShippingUsd) &&
    product.calculatedIntlShippingUsd >= 0
  ) {
    payload.calculatedIntlShippingUsd = product.calculatedIntlShippingUsd;
  }
  if (typeof product.suggestedPriceUsd === 'number' && Number.isFinite(product.suggestedPriceUsd) && product.suggestedPriceUsd >= 0) {
    payload.suggestedPriceUsd = product.suggestedPriceUsd;
  }
  if (typeof product.isTaobaoImport === 'boolean') {
    payload.isTaobaoImport = product.isTaobaoImport;
  }

  return { safeId, payload };
}

const LEGACY_IMAGE_MAP: Record<string, string> = {
  '/assets/images/product_tshirt_streetwear_1794414887323.jpg': '/assets/images/blank_black_tshirt_1797500316678.jpg',
  '/assets/images/product_tshirt_chalk_white_1794831962175.jpg': '/assets/images/clean_tshirt_chalk_white.jpg',
  '/assets/images/product_sneakers_sport_1794414888593.jpg': '/assets/images/blank_sport_sneakers_1797500317064.jpg',
  '/assets/images/product_leather_belt_1794414888555.jpg': '/assets/images/clean_leather_belt_brown.jpg',
  '/assets/images/product_luxury_watch_1794831962141.jpg': '/assets/images/clean_luxury_watch.jpg',
};
const remapImg = (url?: string) => (url && LEGACY_IMAGE_MAP[url]) || url;

function mapDocToProduct(id: string, raw: Record<string, any>): Product & { sortOrder?: number } {
  return {
    ...raw,
    id,
    image: remapImg(raw.image) || '/assets/images/blank_black_tshirt_1797500316678.jpg',
    images: Array.isArray(raw.images) ? raw.images.map((u: string) => remapImg(u) || u) : undefined,
    colors: Array.isArray(raw.colors)
      ? raw.colors.map((c: any) => ({ ...c, ...(c.image ? { image: remapImg(c.image) } : {}) }))
      : [],
  } as Product & { sortOrder?: number };
}

export function subscribeStoreProducts(
  onData: (products: Product[], isFromCloud: boolean) => void,
  onError?: (err: Error) => void,
  options?: { allowEmpty?: boolean }
) {
  const allowEmpty = Boolean(options?.allowEmpty);
  let latestProducts: Product[] = [];
  let catalogInitialized = false;
  let productsLoaded = false;

  const emitIfReady = () => {
    if (!productsLoaded) return;
    if (latestProducts.length > 0) {
      onData(latestProducts, true);
    } else if (allowEmpty && catalogInitialized) {
      onData([], true);
    } else {
      // Never overwrite storefront with an empty catalog; preserve seed products as fallback
      onData(PRODUCTS, false);
    }
  };

  const productsQuery = collection(db, 'products');
  const unsubProducts = onSnapshot(
    productsQuery,
    (snapshot) => {
      productsLoaded = true;
      latestProducts = snapshot.docs
        .map((d) => mapDocToProduct(d.id, d.data() as Record<string, any>))
        .filter((p) => p.status !== 'draft')
        .map((p) => sanitizePublicProduct(p))
        .sort((a: any, b: any) => (Number(b.sortOrder) || 0) - (Number(a.sortOrder) || 0));
      emitIfReady();
    },
    (error) => {
      if (!allowEmpty) {
        onData(PRODUCTS, false);
      }
      try {
        handleFirestoreError(error, OperationType.LIST, 'products');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );

  const unsubStoreMeta = onSnapshot(
    doc(db, 'settings', 'store'),
    (snap) => {
      catalogInitialized = Boolean(snap.exists() && snap.data()?.catalogInitialized === true);
      emitIfReady();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'settings/store');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );

  return () => {
    unsubProducts();
    unsubStoreMeta();
  };
}

/**
 * Admin-only product subscription: merges `/adminProducts` (Drafts + Published + private Taobao costs)
 * with any legacy docs still residing only in `/products`.
 */
export function subscribeAdminProducts(
  onData: (products: Product[]) => void,
  onError?: (err: Error) => void
) {
  const adminDocsMap = new Map<string, Product & { sortOrder?: number }>();
  const publicDocsMap = new Map<string, Product & { sortOrder?: number }>();
  let adminLoaded = false;
  let publicLoaded = false;

  const emitMerged = () => {
    if (!adminLoaded && !publicLoaded) return;
    const merged = new Map<string, Product & { sortOrder?: number }>();
    publicDocsMap.forEach((p, id) => merged.set(id, { status: 'published', ...p }));
    adminDocsMap.forEach((p, id) => merged.set(id, p));
    const list = Array.from(merged.values()).sort(
      (a, b) => (Number(b.sortOrder) || 0) - (Number(a.sortOrder) || 0)
    );
    onData(list);
  };

  const unsubAdmin = onSnapshot(
    collection(db, 'adminProducts'),
    (snapshot) => {
      adminLoaded = true;
      adminDocsMap.clear();
      snapshot.docs.forEach((d) => {
        adminDocsMap.set(d.id, mapDocToProduct(d.id, d.data() as Record<string, any>));
      });
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'adminProducts');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );

  const unsubPublic = onSnapshot(
    collection(db, 'products'),
    (snapshot) => {
      publicLoaded = true;
      publicDocsMap.clear();
      snapshot.docs.forEach((d) => {
        publicDocsMap.set(d.id, mapDocToProduct(d.id, d.data() as Record<string, any>));
      });
      emitMerged();
    },
    () => {
      // Ignore secondary listener error if primary adminProducts works
    }
  );

  return () => {
    unsubAdmin();
    unsubPublic();
  };
}

export function subscribeStorePublicSettings(onData: (settings: Partial<StoreSettings>) => void) {
  return onSnapshot(
    doc(db, 'settings', 'store'),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as Partial<StoreSettings>);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'settings/store');
      } catch {
        // Fallback silently on storefront settings read error
      }
    }
  );
}

/**
 * Seeds the default 9 products + store settings in Firestore when needed, and mirrors
 * existing `/products` entries into `/adminProducts` so drafts & owner fields stay isolated.
 */
export async function ensureCatalogSeededInFirestore(
  initialApiProducts?: Product[],
  forceReseedIfEmpty = false
): Promise<void> {
  const storeRef = doc(db, 'settings', 'store');
  let storeSnap;
  try {
    storeSnap = await getDoc(storeRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store');
  }

  let existingProductsSnap;
  try {
    existingProductsSnap = await getDocs(collection(db, 'products'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }

  let existingAdminProductsSnap;
  try {
    existingAdminProductsSnap = await getDocs(collection(db, 'adminProducts'));
  } catch {
    existingAdminProductsSnap = null;
  }

  const alreadyInitialized = storeSnap.exists() && storeSnap.data()?.catalogInitialized === true;
  const adminNeedsSync = existingAdminProductsSnap ? existingAdminProductsSnap.empty && !existingProductsSnap.empty : false;

  if (alreadyInitialized && (!existingProductsSnap.empty || !forceReseedIfEmpty) && !adminNeedsSync) {
    return;
  }

  const batch = writeBatch(db);

  if (existingProductsSnap.empty && (!alreadyInitialized || forceReseedIfEmpty)) {
    const seedList =
      Array.isArray(initialApiProducts) && initialApiProducts.length > 0 ? initialApiProducts : PRODUCTS;
    const baseTime = Date.now();
    seedList.forEach((prod, idx) => {
      const sortOrder = baseTime - idx * 1000;
      const { safeId, payload: publicPayload } = buildPublicProductPayload({ ...prod, sortOrder } as any, prod.id);
      const { payload: adminPayload } = buildAdminProductPayload({ ...prod, sortOrder, status: 'published' } as any, prod.id);

      batch.set(doc(db, 'adminProducts', safeId), {
        ...adminPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (prod.status !== 'draft') {
        batch.set(doc(db, 'products', safeId), {
          ...publicPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } else if (adminNeedsSync) {
    existingProductsSnap.docs.forEach((d) => {
      const raw = d.data() as Record<string, any>;
      const { safeId, payload: adminPayload } = buildAdminProductPayload({ ...raw, id: d.id } as Product, d.id);
      batch.set(doc(db, 'adminProducts', safeId), {
        ...adminPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  if (!alreadyInitialized || !storeSnap.exists()) {
    batch.set(storeRef, {
      ...DEFAULT_PUBLIC_SETTINGS,
      ...(storeSnap.exists() ? storeSnap.data() : {}),
      catalogInitialized: true,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }
}

export async function createProductInFirestore(product: Partial<Product>): Promise<Product> {
  const generatedId = product.id ? sanitizeId(product.id) : `p-${Date.now()}`;
  const withOrder = {
    ...product,
    sortOrder: Date.now(),
  } as any;
  const { safeId, payload: adminPayload } = buildAdminProductPayload(withOrder, generatedId);
  const { payload: publicPayload } = buildPublicProductPayload(withOrder, generatedId);

  try {
    await setDoc(doc(db, 'adminProducts', safeId), {
      ...adminPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (adminPayload.status === 'published') {
      await setDoc(doc(db, 'products', safeId), {
        ...publicPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adminProducts/${safeId}`);
  }

  return adminPayload as Product;
}

export async function updateProductInFirestore(product: Partial<Product> & { id: string }): Promise<Product> {
  const safeId = sanitizeId(product.id);
  const { payload: adminPayload } = buildAdminProductPayload(product, safeId);
  const { payload: publicPayload } = buildPublicProductPayload(product, safeId);

  try {
    const [adminSnap, publicSnap] = await Promise.all([
      getDoc(doc(db, 'adminProducts', safeId)),
      getDoc(doc(db, 'products', safeId)),
    ]);

    if (adminSnap.exists()) {
      const { id: _id, ...updatableAdmin } = adminPayload;
      await updateDoc(doc(db, 'adminProducts', safeId), {
        ...updatableAdmin,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'adminProducts', safeId), {
        ...adminPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (adminPayload.status === 'published') {
      if (publicSnap.exists()) {
        const { id: _pubId, ...updatablePublic } = publicPayload;
        await updateDoc(doc(db, 'products', safeId), {
          ...updatablePublic,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'products', safeId), {
          ...publicPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else if (publicSnap.exists()) {
      // Unpublishing / moving back to Draft removes from public storefront immediately
      await deleteDoc(doc(db, 'products', safeId));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `adminProducts/${safeId}`);
  }

  return adminPayload as Product;
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const safeId = sanitizeId(productId);
  try {
    await Promise.all([
      deleteDoc(doc(db, 'adminProducts', safeId)).catch(() => {}),
      deleteDoc(doc(db, 'products', safeId)),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `adminProducts/${safeId}`);
  }
}

export async function loadAdminSettingsFromFirestore(fallbackSettings?: Partial<StoreSettings>): Promise<StoreSettings> {
  let publicData: Partial<StorePublicSettingsDoc> = {};
  let adminData: Partial<AdminConfigDoc> = {};

  try {
    const publicSnap = await getDoc(doc(db, 'settings', 'store'));
    if (publicSnap.exists()) {
      publicData = publicSnap.data() as StorePublicSettingsDoc;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store');
  }

  try {
    const adminSnap = await getDoc(doc(db, 'adminConfig', 'telegram'));
    if (adminSnap.exists()) {
      adminData = adminSnap.data() as AdminConfigDoc;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'adminConfig/telegram');
  }

  return {
    storeName: publicData.storeName || fallbackSettings?.storeName || DEFAULT_PUBLIC_SETTINGS.storeName,
    taglineKh: publicData.taglineKh || fallbackSettings?.taglineKh || DEFAULT_PUBLIC_SETTINGS.taglineKh,
    bannerText: publicData.bannerText || fallbackSettings?.bannerText || DEFAULT_PUBLIC_SETTINGS.bannerText,
    waitDays: publicData.waitDays || fallbackSettings?.waitDays || DEFAULT_PUBLIC_SETTINGS.waitDays,
    ownerName: publicData.ownerName || fallbackSettings?.ownerName || DEFAULT_PUBLIC_SETTINGS.ownerName,
    usdAccount: publicData.usdAccount || fallbackSettings?.usdAccount || DEFAULT_PUBLIC_SETTINGS.usdAccount,
    khrAccount: publicData.khrAccount || fallbackSettings?.khrAccount || DEFAULT_PUBLIC_SETTINGS.khrAccount,
    telegramHandle:
      publicData.telegramHandle || fallbackSettings?.telegramHandle || DEFAULT_PUBLIC_SETTINGS.telegramHandle,
    telegramBotToken: adminData.telegramBotToken ?? fallbackSettings?.telegramBotToken ?? '',
    telegramChatId: adminData.telegramChatId ?? fallbackSettings?.telegramChatId ?? '',
    phone1: publicData.phone1 || fallbackSettings?.phone1 || DEFAULT_PUBLIC_SETTINGS.phone1,
    phone2: publicData.phone2 || fallbackSettings?.phone2 || DEFAULT_PUBLIC_SETTINGS.phone2,
    deliveryNoticeKh:
      publicData.deliveryNoticeKh || fallbackSettings?.deliveryNoticeKh || DEFAULT_PUBLIC_SETTINGS.deliveryNoticeKh,
    exchangeRate: Number(publicData.exchangeRate || fallbackSettings?.exchangeRate || EXCHANGE_RATE),
    adminPin: adminData.adminPin || fallbackSettings?.adminPin || '1234',
    taobaoCnyPerUsd:
      Number(adminData.taobaoCnyPerUsd) > 0
        ? Number(adminData.taobaoCnyPerUsd)
        : Number(fallbackSettings?.taobaoCnyPerUsd) > 0
        ? Number(fallbackSettings?.taobaoCnyPerUsd)
        : DEFAULT_TAOBAO_PRICING.cnyPerUsd,
    shippingPerKgUsd:
      typeof adminData.shippingPerKgUsd === 'number' && adminData.shippingPerKgUsd >= 0
        ? adminData.shippingPerKgUsd
        : typeof fallbackSettings?.shippingPerKgUsd === 'number' && fallbackSettings.shippingPerKgUsd >= 0
        ? fallbackSettings.shippingPerKgUsd
        : DEFAULT_TAOBAO_PRICING.shippingPerKgUsd,
    defaultMarkupPercent:
      typeof adminData.defaultMarkupPercent === 'number' && adminData.defaultMarkupPercent >= 0
        ? adminData.defaultMarkupPercent
        : typeof fallbackSettings?.defaultMarkupPercent === 'number' && fallbackSettings.defaultMarkupPercent >= 0
        ? fallbackSettings.defaultMarkupPercent
        : DEFAULT_TAOBAO_PRICING.markupPercent,
    priceRoundingStep:
      adminData.priceRoundingStep === 1 || fallbackSettings?.priceRoundingStep === 1
        ? adminData.priceRoundingStep === 1
          ? 1
          : 0.5
        : DEFAULT_TAOBAO_PRICING.roundingStep,
  };
}

export async function saveAdminSettingsInFirestore(settings: StoreSettings): Promise<void> {
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'settings', 'store'),
    {
      storeName: String(settings.storeName || DEFAULT_PUBLIC_SETTINGS.storeName).slice(0, 120),
      taglineKh: String(settings.taglineKh || '').slice(0, 300),
      bannerText: String(settings.bannerText || '').slice(0, 500),
      waitDays: String(settings.waitDays || '').slice(0, 80),
      ownerName: String(settings.ownerName || '').slice(0, 120),
      usdAccount: String(settings.usdAccount || '').slice(0, 64),
      khrAccount: String(settings.khrAccount || '').slice(0, 64),
      telegramHandle: String(settings.telegramHandle || '').slice(0, 80),
      phone1: String(settings.phone1 || '').slice(0, 40),
      phone2: String(settings.phone2 || '').slice(0, 40),
      deliveryNoticeKh: String(settings.deliveryNoticeKh || '').slice(0, 300),
      exchangeRate: Number(settings.exchangeRate) > 0 ? Number(settings.exchangeRate) : EXCHANGE_RATE,
      catalogInitialized: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  const cnyRate =
    Number(settings.taobaoCnyPerUsd) > 0 ? Number(settings.taobaoCnyPerUsd) : DEFAULT_TAOBAO_PRICING.cnyPerUsd;
  const shipPerKg =
    Number(settings.shippingPerKgUsd) >= 0 ? Number(settings.shippingPerKgUsd) : DEFAULT_TAOBAO_PRICING.shippingPerKgUsd;
  const markupPct =
    Number(settings.defaultMarkupPercent) >= 0
      ? Number(settings.defaultMarkupPercent)
      : DEFAULT_TAOBAO_PRICING.markupPercent;
  const roundStep: 0.5 | 1 = settings.priceRoundingStep === 1 ? 1 : 0.5;

  batch.set(
    doc(db, 'adminConfig', 'telegram'),
    {
      telegramBotToken: String(settings.telegramBotToken || '').slice(0, 200),
      telegramChatId: String(settings.telegramChatId || '').slice(0, 80),
      adminPin: String(settings.adminPin || '1234').slice(0, 32),
      taobaoCnyPerUsd: cnyRate,
      shippingPerKgUsd: shipPerKg,
      defaultMarkupPercent: markupPct,
      priceRoundingStep: roundStep,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }
}

export function normalizePhoneDigits(raw: string): string[] {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return [];
  const variants = new Set<string>([digits]);
  if (digits.startsWith('855') && digits.length >= 10) {
    variants.add(`0${digits.slice(3)}`);
  } else if (digits.length >= 8 && !digits.startsWith('0')) {
    variants.add(`0${digits}`);
  }
  return Array.from(variants);
}

export async function hashPhoneForTracking(rawPhone: string): Promise<string | null> {
  const variants = normalizePhoneDigits(rawPhone);
  const canonical = variants[1] || variants[0];
  if (!canonical || typeof crypto === 'undefined' || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashAllPhoneVariants(rawPhone: string): Promise<string[]> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return [];
  const variants = normalizePhoneDigits(rawPhone);
  const hashes = await Promise.all(
    variants.map(async (digits) => {
      const bytes = new TextEncoder().encode(digits);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    })
  );
  return Array.from(new Set(hashes));
}

function buildOrderPayloadForFirestore(order: Order, customerUid?: string | null) {
  const safeId = sanitizeId(order.id);
  const validStatuses: Order['paymentStatus'][] = [
    'pending',
    'verified',
    'china_transit',
    'arrived_phnom_penh',
    'delivered',
    'cancelled',
  ];
  const normalizedPhone = String(order.customerPhone || '000000').trim().slice(0, 40);
  const safePhone = normalizedPhone.length >= 6 ? normalizedPhone : `${normalizedPhone}000000`.slice(0, 6);
  const safeItems =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items.slice(0, 50)
      : [
          {
            productId: 'preorder',
            productCode: safeId,
            productNameKh: 'ទំនិញ Pre-Order',
            selectedSize: 'Standard',
            selectedColor: '',
            quantity: 1,
            unitPriceUsd: Number(order.totalUsd) || 0,
            totalPriceUsd: Number(order.totalUsd) || 0,
          },
        ];

  const payload: Record<string, any> = {
    id: safeId,
    customerName: String(order.customerName || 'អតិថិជន').trim().slice(0, 120) || 'អតិថិជន',
    customerPhone: safePhone,
    customerAddress: String(order.customerAddress || 'មិនបានបញ្ជាក់').trim().slice(0, 400) || 'មិនបានបញ្ជាក់',
    items: safeItems,
    totalUsd: Number.isFinite(Number(order.totalUsd)) ? Math.max(0, Number(order.totalUsd)) : 0,
    totalKhr: Number.isFinite(Number(order.totalKhr)) ? Math.max(0, Number(order.totalKhr)) : 0,
    paymentMethod: order.paymentMethod === 'deposit_aba' ? 'deposit_aba' : 'aba_khqr',
    paymentStatus: validStatuses.includes(order.paymentStatus) ? order.paymentStatus : 'pending',
    telegramNotificationStatus:
      order.telegramNotificationStatus === 'sent' || order.telegramNotificationStatus === 'failed'
        ? order.telegramNotificationStatus
        : 'not_configured',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (customerUid) payload.customerUid = String(customerUid).slice(0, 128);
  if (order.customerTelegram) payload.customerTelegram = String(order.customerTelegram).slice(0, 100);
  if (order.customerNote) payload.customerNote = String(order.customerNote).slice(0, 500);
  if (order.paymentSlipUrl) payload.paymentSlipUrl = String(order.paymentSlipUrl).slice(0, 650000);
  if (order.telegramError) payload.telegramError = String(order.telegramError).slice(0, 300);
  if (order.trackingNumber) payload.trackingNumber = String(order.trackingNumber).slice(0, 120);
  if (order.carrierName) payload.carrierName = String(order.carrierName).slice(0, 120);
  if (order.estimatedArrival) payload.estimatedArrival = String(order.estimatedArrival).slice(0, 120);
  if (order.trackingNote) payload.trackingNote = String(order.trackingNote).slice(0, 500);

  return { safeId, payload };
}

function buildOrderTrackingPublicFields(order: Order) {
  const safeId = sanitizeId(order.id);
  const validStatuses: Order['paymentStatus'][] = [
    'pending',
    'verified',
    'china_transit',
    'arrived_phnom_penh',
    'delivered',
    'cancelled',
  ];
  const rawItems = Array.isArray(order.items) && order.items.length > 0 ? order.items.slice(0, 50) : [];
  const itemsSummary =
    rawItems.length > 0
      ? rawItems.map((it) => ({
          productNameKh: String(it.productNameKh || 'ទំនិញ Pre-Order').slice(0, 200),
          selectedSize: String(it.selectedSize || 'Standard').slice(0, 64),
          selectedColor: String(it.selectedColor || '').slice(0, 64),
          quantity: Number.isFinite(Number(it.quantity)) ? Math.max(1, Number(it.quantity)) : 1,
          totalPriceUsd: Number.isFinite(Number(it.totalPriceUsd)) ? Math.max(0, Number(it.totalPriceUsd)) : 0,
        }))
      : [
          {
            productNameKh: 'ទំនិញ Pre-Order',
            selectedSize: 'Standard',
            selectedColor: '',
            quantity: 1,
            totalPriceUsd: Number(order.totalUsd) || 0,
          },
        ];

  const fields: Record<string, any> = {
    id: safeId,
    paymentMethod: order.paymentMethod === 'deposit_aba' ? 'deposit_aba' : 'aba_khqr',
    paymentStatus: validStatuses.includes(order.paymentStatus) ? order.paymentStatus : 'pending',
    itemsSummary,
    totalUsd: Number.isFinite(Number(order.totalUsd)) ? Math.max(0, Number(order.totalUsd)) : 0,
    totalKhr: Number.isFinite(Number(order.totalKhr)) ? Math.max(0, Number(order.totalKhr)) : 0,
  };

  if (order.carrierName) fields.carrierName = String(order.carrierName).slice(0, 120);
  if (order.trackingNumber) fields.trackingNumber = String(order.trackingNumber).slice(0, 120);
  if (order.estimatedArrival) fields.estimatedArrival = String(order.estimatedArrival).slice(0, 120);
  if (order.trackingNote) fields.trackingNote = String(order.trackingNote).slice(0, 500);
  if (order.createdAt) fields.orderDate = String(order.createdAt).slice(0, 64);

  return { safeId, fields };
}

function docToTrackingOrder(id: string, raw: Record<string, any>): Order {
  const createdAtIso =
    typeof raw.orderDate === 'string' && raw.orderDate
      ? raw.orderDate
      : raw.createdAt && typeof raw.createdAt.toDate === 'function'
      ? raw.createdAt.toDate().toISOString()
      : String(raw.createdAt || new Date().toISOString());

  const updatedAtIso =
    raw.updatedAt && typeof raw.updatedAt.toDate === 'function'
      ? raw.updatedAt.toDate().toISOString()
      : typeof raw.updatedAt === 'string'
      ? raw.updatedAt
      : undefined;

  const items = Array.isArray(raw.itemsSummary)
    ? raw.itemsSummary.map((it: any, idx: number) => ({
        productId: String(it.productId || `item-${idx}`),
        productCode: String(it.productCode || ''),
        productNameKh: String(it.productNameKh || 'ទំនិញ Pre-Order'),
        selectedSize: String(it.selectedSize || ''),
        selectedColor: String(it.selectedColor || ''),
        quantity: Number(it.quantity) || 1,
        unitPriceUsd:
          Number(it.quantity) > 0 ? Number(it.totalPriceUsd || 0) / Number(it.quantity) : Number(it.totalPriceUsd || 0),
        totalPriceUsd: Number(it.totalPriceUsd) || 0,
      }))
    : [];

  return {
    id,
    createdAt: createdAtIso,
    updatedAt: updatedAtIso,
    customerName: '',
    customerPhone: '',
    customerAddress: '',
    items,
    totalUsd: Number(raw.totalUsd) || 0,
    totalKhr: Number(raw.totalKhr) || 0,
    paymentMethod: raw.paymentMethod === 'deposit_aba' ? 'deposit_aba' : 'aba_khqr',
    paymentStatus: raw.paymentStatus || 'pending',
    telegramNotificationStatus: 'sent',
    carrierName: raw.carrierName || '',
    trackingNumber: raw.trackingNumber || '',
    estimatedArrival: raw.estimatedArrival || '',
    trackingNote: raw.trackingNote || '',
  };
}

export async function syncOrderTrackingToFirestore(order: Order): Promise<void> {
  const { safeId, fields } = buildOrderTrackingPublicFields(order);
  const trackingRef = doc(db, 'orderTracking', safeId);

  try {
    const existingSnap = await getDoc(trackingRef);
    if (!existingSnap.exists()) {
      await setDoc(trackingRef, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { id: _id, ...updatable } = fields;
      await updateDoc(trackingRef, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orderTracking/${safeId}`);
  }

  const phoneHash = await hashPhoneForTracking(order.customerPhone);
  if (phoneHash) {
    const phoneRef = doc(db, 'phoneTracking', phoneHash);
    try {
      const phoneSnap = await getDoc(phoneRef);
      if (!phoneSnap.exists()) {
        await setDoc(phoneRef, {
          phoneHash,
          orderIds: [safeId],
          updatedAt: serverTimestamp(),
        });
      } else {
        const currentIds = Array.isArray(phoneSnap.data()?.orderIds)
          ? (phoneSnap.data()?.orderIds as string[])
          : [];
        if (!currentIds.includes(safeId)) {
          const nextIds = [safeId, ...currentIds].slice(0, 50);
          await updateDoc(phoneRef, {
            orderIds: nextIds,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `phoneTracking/${phoneHash}`);
    }
  }
}

export async function ensureOrdersSyncedToTracking(orders: Order[]): Promise<void> {
  if (!Array.isArray(orders) || orders.length === 0) return;

  await Promise.allSettled(
    orders.slice(0, 30).map(async (order) => {
      const safeId = sanitizeId(order.id);
      const trackingSnap = await getDoc(doc(db, 'orderTracking', safeId));
      const phoneHash = await hashPhoneForTracking(order.customerPhone);
      const phoneSnap = phoneHash ? await getDoc(doc(db, 'phoneTracking', phoneHash)) : null;

      const trackingNeedsSync =
        !trackingSnap.exists() ||
        trackingSnap.data()?.paymentStatus !== order.paymentStatus ||
        (trackingSnap.data()?.paymentMethod || 'aba_khqr') !== (order.paymentMethod || 'aba_khqr') ||
        (order.carrierName || '') !== (trackingSnap.data()?.carrierName || '') ||
        (order.trackingNumber || '') !== (trackingSnap.data()?.trackingNumber || '') ||
        (order.estimatedArrival || '') !== (trackingSnap.data()?.estimatedArrival || '') ||
        (order.trackingNote || '') !== (trackingSnap.data()?.trackingNote || '');

      const currentOrderIds = phoneSnap?.exists()
        ? (phoneSnap.data()?.orderIds as string[]) || []
        : [];
      const phoneNeedsSync = Boolean(phoneHash && (!phoneSnap?.exists() || !currentOrderIds.includes(safeId)));

      if (trackingNeedsSync || phoneNeedsSync) {
        await syncOrderTrackingToFirestore(order);
      }
    })
  );
}

export async function saveOrderInFirestore(order: Order, customerUid?: string | null): Promise<void> {
  const { safeId, payload } = buildOrderPayloadForFirestore(order, customerUid);

  try {
    await setDoc(doc(db, 'orders', safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orders/${safeId}`);
  }
}

export function subscribeAdminOrders(
  onData: (orders: Order[]) => void,
  onError?: (err: Error) => void
) {
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list: Order[] = snap.docs.map((d) => {
        const raw = d.data();
        return {
          ...raw,
          id: d.id,
          createdAt:
            raw.createdAt && typeof raw.createdAt.toDate === 'function'
              ? raw.createdAt.toDate().toISOString()
              : String(raw.createdAt || new Date().toISOString()),
          updatedAt:
            raw.updatedAt && typeof raw.updatedAt.toDate === 'function'
              ? raw.updatedAt.toDate().toISOString()
              : raw.updatedAt,
        } as Order;
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'orders');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );
}

export async function updateOrderInFirestore(
  orderId: string,
  updates: Partial<
    Pick<
      Order,
      'paymentStatus' | 'trackingNumber' | 'carrierName' | 'estimatedArrival' | 'trackingNote'
    >
  >,
  orderSnapshot?: Order
): Promise<void> {
  const safeId = sanitizeId(orderId);
  const orderRef = doc(db, 'orders', safeId);

  const payload: Record<string, any> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.paymentStatus !== undefined) payload.paymentStatus = updates.paymentStatus;
  if (updates.trackingNumber !== undefined) payload.trackingNumber = String(updates.trackingNumber).slice(0, 120);
  if (updates.carrierName !== undefined) payload.carrierName = String(updates.carrierName).slice(0, 120);
  if (updates.estimatedArrival !== undefined) payload.estimatedArrival = String(updates.estimatedArrival).slice(0, 120);
  if (updates.trackingNote !== undefined) payload.trackingNote = String(updates.trackingNote).slice(0, 500);

  let latestOrder: Order | null = orderSnapshot ? { ...orderSnapshot, ...updates, id: safeId } : null;

  try {
    const existingSnap = await getDoc(orderRef);
    if (existingSnap.exists()) {
      await updateDoc(orderRef, payload);
      const raw = existingSnap.data();
      latestOrder = {
        ...(raw as Order),
        ...updates,
        id: safeId,
        createdAt:
          raw.createdAt && typeof raw.createdAt.toDate === 'function'
            ? raw.createdAt.toDate().toISOString()
            : String(orderSnapshot?.createdAt || raw.createdAt || new Date().toISOString()),
      };
    } else if (orderSnapshot) {
      const merged: Order = { ...orderSnapshot, ...updates, id: safeId };
      const { payload: fullPayload } = buildOrderPayloadForFirestore(merged);
      await setDoc(orderRef, fullPayload);
      latestOrder = merged;
    } else {
      await updateDoc(orderRef, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${safeId}`);
  }

  if (latestOrder) {
    await syncOrderTrackingToFirestore(latestOrder);
  }
}

export async function deleteOrderFromFirestore(orderId: string, customerPhone?: string): Promise<void> {
  const safeId = sanitizeId(orderId);
  try {
    const orderSnap = await getDoc(doc(db, 'orders', safeId));
    const resolvedPhone =
      customerPhone || (orderSnap.exists() ? String(orderSnap.data()?.customerPhone || '') : '');

    if (orderSnap.exists()) {
      await deleteDoc(doc(db, 'orders', safeId));
    }

    const trackingSnap = await getDoc(doc(db, 'orderTracking', safeId));
    if (trackingSnap.exists()) {
      await deleteDoc(doc(db, 'orderTracking', safeId));
    }

    if (resolvedPhone) {
      const phoneHash = await hashPhoneForTracking(resolvedPhone);
      if (phoneHash) {
        const phoneRef = doc(db, 'phoneTracking', phoneHash);
        const phoneSnap = await getDoc(phoneRef);
        if (phoneSnap.exists()) {
          const remaining = ((phoneSnap.data()?.orderIds as string[]) || []).filter((id) => id !== safeId);
          if (remaining.length === 0) {
            await deleteDoc(phoneRef);
          } else {
            await updateDoc(phoneRef, {
              orderIds: remaining,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${safeId}`);
  }
}

function buildOrderIdCandidates(rawQuery: string): string[] {
  const trimmed = String(rawQuery || '').trim().replace(/^#/, '').toUpperCase();
  if (!trimmed) return [];
  const candidates = new Set<string>();
  const cleaned = trimmed.replace(/[^A-Z0-9_-]/g, '');
  if (cleaned) candidates.add(cleaned);
  const compact = cleaned.replace(/-/g, '');
  if (/^\d{4,10}$/.test(compact)) {
    candidates.add(`MSPN-${compact}`);
  } else if (compact.startsWith('MSPN') && compact.length > 4) {
    candidates.add(`MSPN-${compact.slice(4)}`);
  }
  return Array.from(candidates).filter((c) => /^[a-zA-Z0-9_-]{1,128}$/.test(c));
}

export async function trackOrdersFromFirestore(rawQuery: string): Promise<Order[]> {
  const q = String(rawQuery || '').trim();
  if (!q) return [];

  const candidateOrderIds = new Set<string>(buildOrderIdCandidates(q));

  try {
    const phoneHashes = await hashAllPhoneVariants(q);
    if (phoneHashes.length > 0) {
      const phoneSnaps = await Promise.all(
        phoneHashes.map((h) => getDoc(doc(db, 'phoneTracking', h)).catch(() => null))
      );
      phoneSnaps.forEach((snap) => {
        if (snap && snap.exists()) {
          const ids = snap.data()?.orderIds;
          if (Array.isArray(ids)) {
            ids.forEach((id) => {
              if (typeof id === 'string' && id.trim()) {
                candidateOrderIds.add(id.trim());
              }
            });
          }
        }
      });
    }

    if (candidateOrderIds.size === 0) return [];

    const trackingSnaps = await Promise.all(
      Array.from(candidateOrderIds)
        .slice(0, 20)
        .map((id) => getDoc(doc(db, 'orderTracking', id)).catch(() => null))
    );

    const results: Order[] = [];
    trackingSnaps.forEach((snap) => {
      if (snap && snap.exists()) {
        results.push(docToTrackingOrder(snap.id, snap.data()));
      }
    });

    return results.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (err) {
    console.warn('Firestore public order tracking lookup warning:', err);
    return [];
  }
}

export function subscribeOrderTrackingInFirestore(
  orderIds: string[],
  onUpdate: (updatesById: Record<string, Order>) => void
): () => void {
  const uniqueIds = Array.from(new Set(orderIds.filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id)))).slice(
    0,
    10
  );
  if (uniqueIds.length === 0) return () => {};

  const latestById: Record<string, Order> = {};
  const unsubs = uniqueIds.map((id) =>
    onSnapshot(
      doc(db, 'orderTracking', id),
      (snap) => {
        if (snap.exists()) {
          latestById[id] = docToTrackingOrder(snap.id, snap.data());
          onUpdate({ ...latestById });
        }
      },
      () => {
        // Ignore single-doc permission/offline warning cleanly
      }
    )
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export function mergeTrackedOrders(apiOrders: Order[], firestoreOrders: Order[]): Order[] {
  const byId = new Map<string, Order>();

  apiOrders.forEach((ord) => {
    byId.set(ord.id, ord);
  });

  firestoreOrders.forEach((fsOrd) => {
    const existing = byId.get(fsOrd.id);
    if (!existing) {
      byId.set(fsOrd.id, fsOrd);
      return;
    }

    const fsTime = fsOrd.updatedAt ? new Date(fsOrd.updatedAt).getTime() : 0;
    const apiTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
    const preferFs = fsTime >= apiTime;

    byId.set(fsOrd.id, {
      ...existing,
      paymentMethod:
        preferFs
          ? fsOrd.paymentMethod || existing.paymentMethod
          : existing.paymentMethod || fsOrd.paymentMethod,
      paymentStatus: preferFs ? fsOrd.paymentStatus : existing.paymentStatus,
      carrierName: preferFs ? fsOrd.carrierName || existing.carrierName : existing.carrierName || fsOrd.carrierName,
      trackingNumber: preferFs
        ? fsOrd.trackingNumber || existing.trackingNumber
        : existing.trackingNumber || fsOrd.trackingNumber,
      estimatedArrival: preferFs
        ? fsOrd.estimatedArrival || existing.estimatedArrival
        : existing.estimatedArrival || fsOrd.estimatedArrival,
      trackingNote: preferFs
        ? fsOrd.trackingNote || existing.trackingNote
        : existing.trackingNote || fsOrd.trackingNote,
      updatedAt: preferFs ? fsOrd.updatedAt || existing.updatedAt : existing.updatedAt || fsOrd.updatedAt,
    });
  });

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function fetchCustomerOrdersFromFirestore(uid: string): Promise<Order[]> {
  try {
    const q = query(collection(db, 'orders'), where('customerUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        ...raw,
        id: d.id,
        createdAt:
          raw.createdAt && typeof raw.createdAt.toDate === 'function'
            ? raw.createdAt.toDate().toISOString()
            : String(raw.createdAt || new Date().toISOString()),
      } as Order;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}
