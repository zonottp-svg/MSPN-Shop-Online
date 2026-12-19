import { Product } from '../data/products';

export interface TaobaoPricingConfig {
  cnyPerUsd: number;
  shippingPerKgUsd: number;
  markupPercent: number;
  roundingStep: 0.5 | 1;
}

export interface TaobaoCostCalculation {
  itemAndDomesticCostUsd: number;
  intlShippingUsd: number;
  totalCostUsd: number;
  rawSuggestedPriceUsd: number;
  suggestedPriceUsd: number;
}

export const DEFAULT_TAOBAO_PRICING: TaobaoPricingConfig = {
  cnyPerUsd: 7.1,
  shippingPerKgUsd: 3.0,
  markupPercent: 30,
  roundingStep: 0.5,
};

export function roundSellingPriceUsd(value: number, step: 0.5 | 1 = 0.5): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (step === 1) {
    return Math.round(value);
  }
  return Math.round(value * 2) / 2;
}

/**
 * Computes Taobao item + China shipping cost in USD, China->Cambodia weight shipping,
 * total cost USD, and rounded suggested selling price USD.
 */
export function calculateTaobaoPricing(
  taobaoCny: number,
  chinaShippingCny: number,
  weightKg: number,
  config: TaobaoPricingConfig
): TaobaoCostCalculation {
  const rate = config.cnyPerUsd > 0 ? config.cnyPerUsd : DEFAULT_TAOBAO_PRICING.cnyPerUsd;
  const shipPerKg = config.shippingPerKgUsd >= 0 ? config.shippingPerKgUsd : 0;
  const markupPct = config.markupPercent >= 0 ? config.markupPercent : 0;
  const step: 0.5 | 1 = config.roundingStep === 1 ? 1 : 0.5;

  const safeTaobaoCny = Math.max(0, Number(taobaoCny) || 0);
  const safeChinaShipCny = Math.max(0, Number(chinaShippingCny) || 0);
  const safeWeightKg = Math.max(0, Number(weightKg) || 0);

  const itemAndDomesticCostUsd = (safeTaobaoCny + safeChinaShipCny) / rate;
  const intlShippingUsd = safeWeightKg * shipPerKg;
  const totalCostUsd = itemAndDomesticCostUsd + intlShippingUsd;
  const rawSuggestedPriceUsd = totalCostUsd * (1 + markupPct / 100);
  const suggestedPriceUsd = roundSellingPriceUsd(rawSuggestedPriceUsd, step);

  return {
    itemAndDomesticCostUsd: Math.round(itemAndDomesticCostUsd * 100) / 100,
    intlShippingUsd: Math.round(intlShippingUsd * 100) / 100,
    totalCostUsd: Math.round(totalCostUsd * 100) / 100,
    rawSuggestedPriceUsd: Math.round(rawSuggestedPriceUsd * 100) / 100,
    suggestedPriceUsd,
  };
}

export interface TaobaoReferenceResult {
  cleanUrl: string;
  itemId: string;
  canonicalKey: string;
  inputKind: 'empty' | 'url' | 'share_text' | 'title_only';
  extractedChineseTitle?: string;
  isShortLink: boolean;
}

/**
 * Extracts deterministic Taobao/Tmall/1688 link, short share link (m.tb.cn), and numeric item ID
 * from raw URLs or full share text copied from the Taobao app, without fabricating product data.
 */
export function extractTaobaoReference(rawInput: string): TaobaoReferenceResult {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return {
      cleanUrl: '',
      itemId: '',
      canonicalKey: '',
      inputKind: 'empty',
      isShortLink: false,
    };
  }

  // Match explicit http(s) URL or bare Taobao/Tmall/tb.cn share links embedded in Chinese share text
  const urlMatch =
    trimmed.match(/https?:\/\/[^\s"'<>\]】」]+/i) ||
    trimmed.match(
      /(?:^|[\s:：])((?:m\.tb\.cn|e\.tb\.cn|c\.tb\.cn|tb\.cn|item\.taobao\.com|detail\.tmall\.com|detail\.tmall\.hk|detail\.1688\.com)\/[^\s"'<>\]】」]+)/i
    );

  if (!urlMatch) {
    return {
      cleanUrl: '',
      itemId: '',
      canonicalKey: '',
      inputKind: 'title_only',
      extractedChineseTitle: trimmed,
      isShortLink: false,
    };
  }

  const matchedRaw = (urlMatch[1] || urlMatch[0]).trim().replace(/[.,;!?]+$/, '');
  const rawUrl = /^https?:\/\//i.test(matchedRaw) ? matchedRaw : `https://${matchedRaw}`;

  // Extract optional Chinese title inside 「...」 or 【...】 from Taobao share text
  const quoteTitleMatch = trimmed.match(/「([^」]{2,160})」/);
  const bracketTitleMatches = Array.from(trimmed.matchAll(/【([^】]{2,160})】/g))
    .map((m) => m[1].trim())
    .filter((t) => !/^(?:淘宝|天猫|闲鱼|阿里巴巴|拼多多|下单|手机淘宝)$/.test(t));
  const extractedChineseTitle =
    quoteTitleMatch?.[1]?.trim() || bracketTitleMatches[0] || undefined;

  let parsedHost = '';
  try {
    parsedHost = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    parsedHost = '';
  }

  const isShortLink =
    /(^|\.)(m\.tb\.cn|e\.tb\.cn|c\.tb\.cn|tb\.cn)$/i.test(parsedHost);

  const idMatch =
    rawUrl.match(/[?&](?:id|goods_id|itemId|num_iid)=([A-Za-z0-9_-]{4,})/i) ||
    rawUrl.match(/\/(?:item|offer|detail)\/(\d{5,})(?:\.htm|\.html)?/i) ||
    rawUrl.match(/\/i(\d{6,})\.htm/i);
  const itemId = idMatch ? idMatch[1] : '';

  let canonicalKey = '';
  if (itemId) {
    canonicalKey = `id:${itemId.toLowerCase()}`;
  } else {
    try {
      const u = new URL(rawUrl);
      const pathClean = u.pathname.replace(/\/+$/, '').toLowerCase();
      canonicalKey = `url:${u.hostname.toLowerCase()}${pathClean}${u.search.toLowerCase()}`;
    } catch {
      canonicalKey = `raw:${rawUrl.toLowerCase().replace(/\s+/g, '')}`;
    }
  }

  const leftoverText = trimmed
    .replace(matchedRaw, '')
    .replace(/^https?:\/\//i, '')
    .trim();
  const inputKind: TaobaoReferenceResult['inputKind'] =
    leftoverText.length > 0 ? 'share_text' : 'url';

  return {
    cleanUrl: rawUrl,
    itemId,
    canonicalKey,
    inputKind,
    ...(extractedChineseTitle ? { extractedChineseTitle } : {}),
    isShortLink,
  };
}

/**
 * Finds an existing product with the same Taobao link or item ID for duplicate warning.
 */
export function findDuplicateTaobaoProduct(
  rawUrl: string,
  existingProducts: Product[],
  excludeProductId?: string
): Product | null {
  const target = extractTaobaoReference(rawUrl);
  if (!target.canonicalKey) return null;

  for (const prod of existingProducts) {
    if (excludeProductId && prod.id === excludeProductId) continue;
    const prodRef = prod.sourceUrl ? extractTaobaoReference(prod.sourceUrl) : null;
    if (prod.taobaoItemId && target.itemId && prod.taobaoItemId === target.itemId) {
      return prod;
    }
    if (prodRef && prodRef.canonicalKey && prodRef.canonicalKey === target.canonicalKey) {
      return prod;
    }
  }
  return null;
}

/**
 * Auto-generates the next MSPN-TBxx code (starting at MSPN-TB10).
 */
export function generateNextTaobaoCode(existingProducts: Product[]): string {
  let maxNum = 9;
  for (const p of existingProducts) {
    const m = String(p.code || '').toUpperCase().match(/^MSPN-TB(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `MSPN-TB${maxNum + 1}`;
}

export const OWNER_ONLY_PRODUCT_KEYS = [
  'sourceUrl',
  'taobaoItemId',
  'referenceTitleZh',
  'referenceShopName',
  'taobaoScreenshotUrl',
  'costCny',
  'chinaShippingCny',
  'weightKg',
  'cnyRateUsed',
  'shippingPerKgUsed',
  'markupPercentUsed',
  'roundingStepUsed',
  'calculatedCostUsd',
  'calculatedIntlShippingUsd',
  'suggestedPriceUsd',
  'isTaobaoImport',
] as const;

/**
 * Strips all owner-only Taobao sourcing/cost/markup/reference fields so customers can never inspect them.
 */
export function sanitizePublicProduct(product: Product): Product {
  const clean: Record<string, any> = { ...product };
  for (const key of OWNER_ONLY_PRODUCT_KEYS) {
    delete clean[key];
  }
  return clean as Product;
}
