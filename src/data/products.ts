export interface ProductColor {
  name: string;
  hex: string;
  image?: string;
  priceDiffUsd?: number;
}

export interface Product {
  id: string;
  code: string;
  nameKh: string;
  nameEn: string;
  category: string;
  categoryKh: string;
  priceUsd: number;
  originalPriceUsd?: number;
  image: string;
  images?: string[];
  badge?: string;
  sizes: string[];
  sizePriceDiffs?: Record<string, number>;
  sizeChartNoteKh?: string;
  waitDays?: string;
  isSampleImage?: boolean;
  status?: 'draft' | 'published';
  colors: ProductColor[];
  descriptionKh: string;
  rating: number;
  reviewCount: number;
  // Owner-only private sourcing & pricing fields (never exposed to customers)
  sourceUrl?: string;
  taobaoItemId?: string;
  referenceTitleZh?: string;
  referenceShopName?: string;
  taobaoScreenshotUrl?: string;
  costCny?: number;
  chinaShippingCny?: number;
  weightKg?: number;
  cnyRateUsed?: number;
  shippingPerKgUsed?: number;
  markupPercentUsed?: number;
  roundingStepUsed?: 0.5 | 1;
  calculatedCostUsd?: number;
  calculatedIntlShippingUsd?: number;
  suggestedPriceUsd?: number;
  isTaobaoImport?: boolean;
}

export function getVariantPriceUsd(
  product: Pick<Product, 'priceUsd' | 'sizePriceDiffs'>,
  selectedSize?: string,
  selectedColor?: Pick<ProductColor, 'priceDiffUsd'> | null
): number {
  const base = Number(product.priceUsd) || 0;
  const sizeDiff =
    selectedSize && product.sizePriceDiffs && typeof product.sizePriceDiffs[selectedSize] === 'number'
      ? Number(product.sizePriceDiffs[selectedSize])
      : 0;
  const colorDiff =
    selectedColor && typeof selectedColor.priceDiffUsd === 'number'
      ? Number(selectedColor.priceDiffUsd)
      : 0;
  return Math.max(0, Math.round((base + sizeDiff + colorDiff) * 100) / 100);
}

export function isProductSampleImage(
  product: Pick<Product, 'isSampleImage' | 'image'>,
  activeImage?: string
): boolean {
  if (typeof product.isSampleImage === 'boolean') {
    if (product.isSampleImage) return true;
    const img = activeImage || product.image || '';
    return img.startsWith('/assets/images/');
  }
  const img = activeImage || product.image || '';
  return img.startsWith('/assets/images/');
}

export type DeliveryZone = 'phnom_penh' | 'province';

export const DELIVERY_FEES: Record<
  DeliveryZone,
  {
    id: DeliveryZone;
    labelKh: string;
    shortLabelKh: string;
    carrierKh: string;
    feeUsd: number;
    etaKh: string;
  }
> = {
  phnom_penh: {
    id: 'phnom_penh',
    labelKh: 'រាជធានីភ្នំពេញ (ដឹកដល់ទីតាំង)',
    shortLabelKh: 'ភ្នំពេញ',
    carrierKh: 'Grab Express / ដឹកជញ្ជូនរហ័ស',
    feeUsd: 1.5,
    etaKh: 'ក្នុងថ្ងៃតែមួយ ឬ ១ ថ្ងៃ (ក្រោយទំនិញមកដល់ភ្នំពេញ)',
  },
  province: {
    id: 'province',
    labelKh: 'តាមបណ្តាខេត្ត (២៤ ខេត្ត-ក្រុង)',
    shortLabelKh: 'តាមខេត្ត',
    carrierKh: 'វីរៈប៊ុនថាំ (VET) / J&T Express',
    feeUsd: 2.5,
    etaKh: '១–៣ ថ្ងៃ (ក្រោយទំនិញមកដល់ភ្នំពេញ)',
  },
};

export const PRODUCTS: Product[] = [
  {
    id: 'p-1',
    code: 'MSPN-TS01',
    nameKh: 'អាវយឺតដៃខ្លី Streetwear ម៉ូដថ្មី Heavy Cotton',
    nameEn: 'Heavyweight Cotton Streetwear T-Shirt',
    category: 'clothing',
    categoryKh: 'ខោអាវ',
    priceUsd: 12.0,
    image: '/assets/images/blank_black_tshirt_1797500316678.jpg',
    images: [
      '/assets/images/blank_black_tshirt_1797500316678.jpg',
      '/assets/images/clean_tshirt_chalk_white.jpg',
    ],
    badge: 'Pre-Order',
    sizes: ['M (45-55kg)', 'L (55-65kg)', 'XL (65-75kg)', '2XL (75-88kg)'],
    colors: [
      {
        name: 'Washed Black',
        hex: '#262626',
        image: '/assets/images/blank_black_tshirt_1797500316678.jpg',
      },
      {
        name: 'Chalk White',
        hex: '#f5f5f4',
        image: '/assets/images/clean_tshirt_chalk_white.jpg',
      },
    ],
    descriptionKh:
      'សាច់ក្រណាត់កប្បាស Cotton 100% កម្រាស់ 260g ទន់ត្រជាក់ មិនយារ មិនចេញពណ៌ ម៉ូដទាន់សម័យបែប Streetwear Unisex ពាក់បានទាំងប្រុសទាំងស្រី។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-2',
    code: 'MSPN-SN02',
    nameKh: 'ស្បែកជើងប៉ាតា Sneaker Sport ស្រាលស្រួលជើង',
    nameEn: 'Cushioned Sport Running Sneakers',
    category: 'shoes',
    categoryKh: 'ស្បែកជើង',
    priceUsd: 25.0,
    image: '/assets/images/blank_sport_sneakers_1797500317064.jpg',
    images: ['/assets/images/blank_sport_sneakers_1797500317064.jpg'],
    badge: 'Pre-Order',
    sizes: ['39', '40', '41', '42', '43', '44'],
    colors: [
      {
        name: 'Grey / Off-White',
        hex: '#e2e8f0',
        image: '/assets/images/blank_sport_sneakers_1797500317064.jpg',
      },
    ],
    descriptionKh:
      'បាតទន់ស្វិត បច្ចេកវិទ្យាខ្យល់ Cushion ដើររត់មិនឈឺជើង ទម្ងន់ស្រាល ងាយស្រួលពាក់ដើរលេង ធ្វើការ ឬហាត់ប្រាណ រចនាបថទាន់សម័យ។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-3',
    code: 'MSPN-BT03',
    nameKh: 'ខ្សែក្រវ៉ាត់ស្បែកបុរស ប្រណិត ក្បាលដែកមិនច្រេះ',
    nameEn: 'Classic Pin-Buckle Leather Belt',
    category: 'belts',
    categoryKh: 'ខ្សែក្រវ៉ាត់',
    priceUsd: 9.5,
    image: '/assets/images/clean_leather_belt_brown.jpg',
    images: ['/assets/images/clean_leather_belt_brown.jpg'],
    badge: 'Pre-Order',
    sizes: ['110cm (ចង្កេះ 28-32)', '115cm (ចង្កេះ 32-35)', '125cm (ចង្កេះ 35-39)'],
    colors: [
      {
        name: 'Espresso Brown',
        hex: '#4a2c1b',
        image: '/assets/images/clean_leather_belt_brown.jpg',
      },
    ],
    descriptionKh:
      'ស្បែកគោសុទ្ធគុណភាពល្អ ជាប់ធន់មិនងាយបាក់ ក្បាលដែក Brushed Steel រឹងមាំ មិនរបក មិនច្រេះ ត្រូវនឹងខោខូវប៊យ និងខោសាច់ក្រណាត់ធ្វើការ។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-4',
    code: 'MSPN-JN04',
    nameKh: 'ខោខូវប៊យ Selvedge Denim ម៉ូដពេញនិយម',
    nameEn: 'Raw Selvedge Straight-Leg Jeans',
    category: 'clothing',
    categoryKh: 'ខោអាវ',
    priceUsd: 16.0,
    image: '/assets/images/product_denim_jeans_1794414888591.jpg',
    images: ['/assets/images/product_denim_jeans_1794414888591.jpg'],
    badge: 'Pre-Order',
    sizes: ['29', '30', '31', '32', '34', '36'],
    colors: [
      {
        name: 'Deep Indigo Blue',
        hex: '#1e3a5f',
        image: '/assets/images/product_denim_jeans_1794414888591.jpg',
      },
    ],
    descriptionKh:
      'សាច់ខូវប៊យក្រាស់ល្មម បត់ជើងស្រួល មានថ្នេរ Selvedge ក្រហមប្រណិត កាត់ដេរទម្រង់ជើងត្រង់ Straight Fit ពាក់ត្រូវរាង និងមើលទៅខ្ពស់។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-5',
    code: 'MSPN-JK05',
    nameKh: 'អាវក្រៅ Streetwear Cargo Jacket សាច់ក្រណាត់ក្រាស់',
    nameEn: 'Tactical Utility Canvas Jacket',
    category: 'clothing',
    categoryKh: 'ខោអាវ',
    priceUsd: 24.0,
    image: '/assets/images/blank_cargo_jacket_1797500320485.jpg',
    images: ['/assets/images/blank_cargo_jacket_1797500320485.jpg'],
    badge: 'ម៉ូដថ្មី',
    sizes: ['M (48-58kg)', 'L (58-68kg)', 'XL (68-78kg)', '2XL (78-90kg)'],
    colors: [
      {
        name: 'Military Olive',
        hex: '#4b5320',
        image: '/assets/images/blank_cargo_jacket_1797500320485.jpg',
      },
    ],
    descriptionKh:
      'អាវក្រៅបែប Safari Tactical មានហោប៉ៅច្រើន ធន់នឹងការកកិត ការពារខ្យល់ និងកម្ដៅថ្ងៃ ម៉ូដយុវវ័យកំពុងពេញនិយមខ្លាំង។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-6',
    code: 'MSPN-SN06',
    nameKh: 'ស្បែកជើងប៉ាតា Retro Skater Court Sneakers',
    nameEn: 'Retro Low-Top Skater Sneakers',
    category: 'shoes',
    categoryKh: 'ស្បែកជើង',
    priceUsd: 26.5,
    image: '/assets/images/blank_skater_sneakers_1797500318536.jpg',
    images: ['/assets/images/blank_skater_sneakers_1797500318536.jpg'],
    badge: 'Pre-Order',
    sizes: ['39', '40', '41', '42', '43', '44'],
    colors: [
      {
        name: 'Black & White',
        hex: '#111827',
        image: '/assets/images/blank_skater_sneakers_1797500318536.jpg',
      },
    ],
    descriptionKh:
      'ស្បែកជើងប៉ាតា Streetwear កាលីបខ្ពស់ ស្បែក Microfiber រលោងងាយស្រួលជូតសម្អាត ជ័របាតស្វិតមិនរអិល ពាក់បានគ្រប់កម្មវិធី។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-7',
    code: 'MSPN-BT07',
    nameKh: 'ខ្សែក្រវ៉ាត់ស្បែក Automatic Ratchet Buckle ទំនើប',
    nameEn: 'Automatic Ratchet Leather Belt',
    category: 'belts',
    categoryKh: 'ខ្សែក្រវ៉ាត់',
    priceUsd: 11.0,
    image: '/assets/images/blank_ratchet_belt_1797500316750.jpg',
    images: ['/assets/images/blank_ratchet_belt_1797500316750.jpg'],
    badge: 'Pre-Order',
    sizes: ['115cm (ចង្កេះ 28-34)', '125cm (ចង្កេះ 34-39)', '135cm (ចង្កេះ 39-44)'],
    colors: [
      {
        name: 'Onyx Black',
        hex: '#0f172a',
        image: '/assets/images/blank_ratchet_belt_1797500316750.jpg',
      },
    ],
    descriptionKh:
      'ខ្សែក្រវ៉ាត់ក្បាលស្វ័យប្រវត្តិ មិនបាច់ចោះរន្ធ ចុចចាក់សោរ និងពន្លាតបានស្រួល ស្បែកទន់ជាប់ធន់ ក្បាលដែក Alloy ស្រោបការពារស្នាមឆ្កូត។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-8',
    code: 'MSPN-AC08',
    nameKh: 'មួក Corduroy Streetwear & កាបូបស្ពាយតូច',
    nameEn: 'Corduroy Cap & Utility Crossbody Set',
    category: 'accessories',
    categoryKh: 'គ្រឿងតុបតែង',
    priceUsd: 8.5,
    image: '/assets/images/blank_cap_crossbody_set_1797500319360.jpg',
    images: ['/assets/images/blank_cap_crossbody_set_1797500319360.jpg'],
    badge: 'Pre-Order',
    sizes: ['Free Size (អាចសារ៉េបាន)'],
    colors: [
      {
        name: 'Charcoal Black',
        hex: '#1c1917',
        image: '/assets/images/blank_cap_crossbody_set_1797500319360.jpg',
      },
    ],
    descriptionKh:
      'មួកក្រណាត់ Corduroy សរសៃឆ្នូត ម៉ូដកាលីប រួមជាមួយកាបូបយួរតូចដាក់ទូរសព្ទ កាត និងលុយ ងាយស្រួលដើរលេងចុងសប្តាហ៍។',
    rating: 0,
    reviewCount: 0,
  },
  {
    id: 'p-9',
    code: 'MSPN-WT09',
    nameKh: 'នាឡិកាដៃប្រណិត Minimalist Chronograph Steel',
    nameEn: 'Minimalist Chronograph Stainless Watch',
    category: 'watch',
    categoryKh: 'នាឡិកា',
    priceUsd: 38.0,
    image: '/assets/images/clean_luxury_watch.jpg',
    images: ['/assets/images/clean_luxury_watch.jpg'],
    badge: 'Luxury Edition',
    sizes: ['40mm (បុរស-នារី)'],
    colors: [
      {
        name: 'Obsidian Black & Steel',
        hex: '#18181b',
        image: '/assets/images/clean_luxury_watch.jpg',
      },
    ],
    descriptionKh:
      'នាឡិកាដៃរចនាបថ Luxury Minimalist តួដែកអ៊ីណុក Brushed 316L ការពារទឹក 5ATM កញ្ចក់ Sapphire មិនងាយឆ្កូត ពាក់ទៅធ្វើការ ឬចូលរួមកម្មវិធីយ៉ាងថ្លៃថ្នូរ។',
    rating: 0,
    reviewCount: 0,
  },
];

export const STORE_INFO = {
  name: 'MSPN ONLINE STORE',
  taglineKh: 'Pre-Order ទំនិញពីប្រទេសចិន គុណភាពល្អ តម្លៃសមរម្យ',
  waitDays: '៧-១៤ ថ្ងៃ',
  ownerName: 'SOPANHA MEACH',
  usdAccount: '716 866 662',
  khrAccount: '008 155 018',
  telegramHandle: 'H963666615',
  telegramUrl: 'https://t.me/H963666615',
  phone1: '096 366 6615',
  phone1Raw: '0963666615',
  phone2: '071 686 6662',
  phone2Raw: '0716866662',
  deliveryKh: 'ដឹកជញ្ជូន ២៥ ខេត្ត-ក្រុង (វីរៈប៊ុនថាំ, J&T, ឬ Grab)',
};

export const EXCHANGE_RATE = 4100;

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatKhr(amount: number): string {
  const khr = Math.round(amount * EXCHANGE_RATE);
  return `${khr.toLocaleString()} ៛`;
}
