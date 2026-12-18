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

function buildProductPayload(product: Partial<Product>, idOverride?: string) {
  const safeId = sanitizeId(idOverride || product.id || `p-${Date.now()}`);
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
        .map((c) => ({
          name: String(c.name).trim().slice(0, 80),
          hex: String(c.hex || '#111111').trim().slice(0, 20),
          ...(c.image ? { image: String(c.image).slice(0, 600000) } : {}),
        }))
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
  if (typeof product.sourceUrl === 'string' && product.sourceUrl.trim()) {
    payload.sourceUrl = product.sourceUrl.trim().slice(0, 1500);
  }
  if (typeof product.badge === 'string' && product.badge.trim()) {
    payload.badge = product.badge.trim().slice(0, 80);
  }

  return { safeId, payload };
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

  const LEGACY_IMAGE_MAP: Record<string, string> = {
    '/assets/images/product_tshirt_streetwear_1794414887323.jpg': '/assets/images/blank_black_tshirt_1797500316678.jpg',
    '/assets/images/product_tshirt_chalk_white_1794831962175.jpg': '/assets/images/clean_tshirt_chalk_white.jpg',
    '/assets/images/product_sneakers_sport_1794414888593.jpg': '/assets/images/blank_sport_sneakers_1797500317064.jpg',
    '/assets/images/product_leather_belt_1794414888555.jpg': '/assets/images/clean_leather_belt_brown.jpg',
    '/assets/images/product_luxury_watch_1794831962141.jpg': '/assets/images/clean_luxury_watch.jpg',
  };
  const remapImg = (url?: string) => (url && LEGACY_IMAGE_MAP[url]) || url;

  const productsQuery = collection(db, 'products');
  const unsubProducts = onSnapshot(
    productsQuery,
    (snapshot) => {
      productsLoaded = true;
      latestProducts = snapshot.docs
        .map((d) => {
          const raw = d.data() as any;
          return {
            ...raw,
            id: d.id,
            image: remapImg(raw.image) || '/assets/images/blank_black_tshirt_1797500316678.jpg',
            images: Array.isArray(raw.images) ? raw.images.map((u: string) => remapImg(u) || u) : undefined,
            colors: Array.isArray(raw.colors)
              ? raw.colors.map((c: any) => ({ ...c, ...(c.image ? { image: remapImg(c.image) } : {}) }))
              : [],
          } as Product & { sortOrder?: number };
        })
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
 * Seeds the default 9 products + store settings in Firestore when needed.
 * Note: Once products exist in Firestore, deleting individual products keeps them deleted.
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

  const alreadyInitialized = storeSnap.exists() && storeSnap.data()?.catalogInitialized === true;
  if (alreadyInitialized && (!existingProductsSnap.empty || !forceReseedIfEmpty)) {
    return;
  }

  const batch = writeBatch(db);

  if (existingProductsSnap.empty) {
    const seedList =
      Array.isArray(initialApiProducts) && initialApiProducts.length > 0 ? initialApiProducts : PRODUCTS;
    const baseTime = Date.now();
    seedList.forEach((prod, idx) => {
      const { safeId, payload } = buildProductPayload(
        {
          ...prod,
          sortOrder: baseTime - idx * 1000,
        } as any,
        prod.id
      );
      batch.set(doc(db, 'products', safeId), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  batch.set(storeRef, {
    ...DEFAULT_PUBLIC_SETTINGS,
    ...(storeSnap.exists() ? storeSnap.data() : {}),
    catalogInitialized: true,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }
}

export async function createProductInFirestore(product: Partial<Product>): Promise<Product> {
  const generatedId = product.id ? sanitizeId(product.id) : `p-${Date.now()}`;
  const { safeId, payload } = buildProductPayload(
    {
      ...product,
      sortOrder: Date.now(),
    } as any,
    generatedId
  );

  try {
    await setDoc(doc(db, 'products', safeId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${safeId}`);
  }

  return payload as Product;
}

export async function updateProductInFirestore(product: Partial<Product> & { id: string }): Promise<Product> {
  const safeId = sanitizeId(product.id);
  const { payload } = buildProductPayload(product, safeId);
  const { id: _id, ...updatableFields } = payload;

  // Ensure removed optional fields don't remain stale or invalid
  try {
    await updateDoc(doc(db, 'products', safeId), {
      ...updatableFields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${safeId}`);
  }

  return payload as Product;
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const safeId = sanitizeId(productId);
  try {
    await deleteDoc(doc(db, 'products', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${safeId}`);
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

  batch.set(
    doc(db, 'adminConfig', 'telegram'),
    {
      telegramBotToken: String(settings.telegramBotToken || '').slice(0, 200),
      telegramChatId: String(settings.telegramChatId || '').slice(0, 80),
      adminPin: String(settings.adminPin || '1234').slice(0, 32),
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
