import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { extractTaobaoReference, TaobaoReferenceResult } from './src/lib/taobaoImport.js';

export interface TaobaoExtractedPageData {
  chineseTitle?: string;
  priceCny?: number;
  shopName?: string;
  mainImageUrl?: string;
  galleryImageUrls: string[];
  sourceMethod: 'json-ld' | 'meta' | 'page-data' | 'partial';
}

export interface TaobaoScreenshotAiResult {
  aiAvailable: boolean;
  success: boolean;
  message?: string;
  extracted?: {
    chineseTitle?: string;
    suggestedNameKh?: string;
    suggestedNameEn?: string;
    priceCny?: number;
    chinaShippingCny?: number;
    shopName?: string;
    sizes?: string[];
    colors?: string[];
    descriptionNotesKh?: string;
  };
}

const ALLOWED_PAGE_DOMAINS = [
  'taobao.com',
  'tmall.com',
  'tmall.hk',
  'tb.cn',
  '1688.com',
];

const ALLOWED_IMAGE_DOMAINS = [
  'alicdn.com',
  'taobaocdn.com',
  'tbcdn.cn',
  'tbcache.com',
  'taobao.com',
  'tmall.com',
  'tmall.hk',
  '1688.com',
];

const LOGIN_OR_BLOCKED_DOMAINS = [
  'login.taobao.com',
  'login.tmall.com',
  'sec.taobao.com',
  'passport.alibaba.com',
];

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const HONEST_TAOBAO_BLOCKED_MESSAGE =
  'Taobao មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពី Link នេះទេ (ត្រូវ Login) — សូមបញ្ចូលរូបភាព និងតម្លៃដោយដៃ ឬ Upload Screenshot ពី App Taobao';

function matchesAllowedDomain(hostname: string, allowlist: string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowlist.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isDisallowedIpAddress(ip: string): boolean {
  const clean = ip.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string, allowDomains: string[]): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('UNSUPPORTED_PROTOCOL');
  }
  if (!matchesAllowedDomain(parsed.hostname, allowDomains)) {
    throw new Error('DOMAIN_NOT_ALLOWED');
  }
  if (net.isIP(parsed.hostname)) {
    if (isDisallowedIpAddress(parsed.hostname)) {
      throw new Error('PRIVATE_IP_BLOCKED');
    }
    return parsed;
  }
  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('DNS_RESOLUTION_FAILED');
  }
  for (const rec of records) {
    if (isDisallowedIpAddress(rec.address)) {
      throw new Error('PRIVATE_IP_BLOCKED');
    }
  }
  return parsed;
}

async function safeFetchWithRedirects(
  startUrl: string,
  allowDomains: string[],
  headers: Record<string, string>,
  timeoutMs = 9000,
  maxHops = 6
): Promise<{ finalUrl: string; status: number; response: Response }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxHops; hop++) {
    const safeUrl = await assertSafeExternalUrl(currentUrl, allowDomains);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(safeUrl.toString(), {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { finalUrl: safeUrl.toString(), status: response.status, response };
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    return { finalUrl: safeUrl.toString(), status: response.status, response };
  }
  throw new Error('TOO_MANY_REDIRECTS');
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => {
      const num = parseInt(code, 10);
      return Number.isFinite(num) ? String.fromCharCode(num) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeImageUrl(raw: string): string {
  const cleaned = decodeHtmlEntities(raw).trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  if (/^http:\/\//i.test(cleaned)) return cleaned.replace(/^http:\/\//i, 'https://');
  return cleaned;
}

function isUsableProductImageUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  if (
    lower.includes('favicon') ||
    lower.includes('logo') ||
    lower.includes('avatar') ||
    lower.includes('1x1') ||
    lower.includes('tps-1-1') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.ico')
  ) {
    return false;
  }
  return true;
}

function isGenericOrLoginTitle(title: string): boolean {
  const t = title.trim().toLowerCase();
  if (!t) return true;
  const exactGeneric = [
    '淘宝',
    '淘宝网',
    '淘宝网 - 淘！我喜欢',
    '天猫',
    '天猫tmall.com',
    'taobao',
    'tmall',
    'login',
    '用户登录',
    '亲，请先登录',
    '安全验证',
    '验证码',
  ];
  if (exactGeneric.includes(t)) return true;
  if (t.includes('请先登录') || t.includes('扫码登录') || t.includes('安全验证')) return true;
  return false;
}

function detectBlockedHtml(html: string, finalUrl: string): boolean {
  try {
    const host = new URL(finalUrl).hostname.toLowerCase();
    if (LOGIN_OR_BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return true;
    }
    if (finalUrl.toLowerCase().includes('/punish') || finalUrl.toLowerCase().includes('x5sec')) {
      return true;
    }
  } catch {
    // ignore
  }
  const sample = html.slice(0, 12000).toLowerCase();
  return (
    sample.includes('_____tmd_____') ||
    sample.includes('x5secdata') ||
    sample.includes('rgv587_flag') ||
    sample.includes('baxia-punish') ||
    sample.includes('login.taobao.com') ||
    sample.includes('亲，请先登录') ||
    sample.includes('扫码登录')
  );
}

function extractJsOrMetaRedirectUrl(html: string, baseUrl: string): string | null {
  const patterns = [
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i,
    /\bvar\s+url\s*=\s*['"](https?:\/\/[^'"]+)['"]/i,
    /\bwindow\.location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i,
    /\blocation\.replace\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      try {
        return new URL(decodeHtmlEntities(m[1]), baseUrl).toString();
      } catch {
        // ignore invalid redirect url
      }
    }
  }
  return null;
}

function extractMetaContent(html: string, keyNames: string[]): string {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const propMatch = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i);
    if (!propMatch) continue;
    const key = propMatch[1].trim().toLowerCase();
    if (!keyNames.includes(key)) continue;
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
    if (contentMatch && contentMatch[1]) {
      return decodeHtmlEntities(contentMatch[1]);
    }
  }
  return '';
}

function collectJsonLdProducts(node: any, out: any[]) {
  if (!node) return;
  if (Array.isArray(node)) {
    node.forEach((n) => collectJsonLdProducts(n, out));
    return;
  }
  if (typeof node === 'object') {
    const typeVal = node['@type'];
    const types = Array.isArray(typeVal) ? typeVal : [typeVal];
    if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'product')) {
      out.push(node);
    }
    if (node['@graph']) collectJsonLdProducts(node['@graph'], out);
  }
}

export function extractProductMetadataFromHtml(html: string): TaobaoExtractedPageData {
  let chineseTitle = '';
  let priceCny: number | undefined;
  let shopName = '';
  const gallerySet = new Set<string>();
  let sourceMethod: TaobaoExtractedPageData['sourceMethod'] = 'partial';

  // 1. JSON-LD <script type="application/ld+json">
  const ldMatches = Array.from(
    html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  );
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const products: any[] = [];
      collectJsonLdProducts(parsed, products);
      for (const prod of products) {
        if (!chineseTitle && typeof prod.name === 'string' && !isGenericOrLoginTitle(prod.name)) {
          chineseTitle = decodeHtmlEntities(prod.name);
          sourceMethod = 'json-ld';
        }
        const imgs = Array.isArray(prod.image) ? prod.image : typeof prod.image === 'string' ? [prod.image] : [];
        for (const rawImg of imgs) {
          const norm = normalizeImageUrl(String(rawImg || ''));
          if (isUsableProductImageUrl(norm)) gallerySet.add(norm);
        }
        const offers = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
        if (offers && typeof offers === 'object') {
          const rawPrice = Number(offers.price ?? offers.lowPrice);
          const currency = String(offers.priceCurrency || 'CNY').toUpperCase();
          if (Number.isFinite(rawPrice) && rawPrice > 0 && (currency === 'CNY' || currency === 'RMB')) {
            priceCny = rawPrice;
          }
          if (!shopName && offers.seller?.name) {
            shopName = decodeHtmlEntities(String(offers.seller.name));
          }
        }
        if (!shopName && prod.brand?.name) {
          shopName = decodeHtmlEntities(String(prod.brand.name));
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }

  // 2. Open Graph & Twitter meta tags
  const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
  if (!chineseTitle && ogTitle && !isGenericOrLoginTitle(ogTitle)) {
    chineseTitle = ogTitle
      .replace(/[-–—|_]\s*(?:淘宝网|淘宝|天猫Tmall\.com|天猫).*$/i, '')
      .trim();
    if (sourceMethod === 'partial') sourceMethod = 'meta';
  }

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const propMatch = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
    if (!propMatch || !contentMatch) continue;
    const key = propMatch[1].trim().toLowerCase();
    if (key === 'og:image' || key === 'twitter:image' || key === 'twitter:image:src') {
      const norm = normalizeImageUrl(contentMatch[1]);
      if (isUsableProductImageUrl(norm)) {
        gallerySet.add(norm);
        if (sourceMethod === 'partial') sourceMethod = 'meta';
      }
    }
  }

  if (priceCny === undefined) {
    const metaPriceRaw = extractMetaContent(html, ['product:price:amount', 'og:price:amount']);
    const metaCurrency = extractMetaContent(html, ['product:price:currency', 'og:price:currency']).toUpperCase();
    const parsedPrice = Number(metaPriceRaw);
    if (Number.isFinite(parsedPrice) && parsedPrice > 0 && (!metaCurrency || metaCurrency === 'CNY' || metaCurrency === 'RMB')) {
      priceCny = parsedPrice;
    }
  }

  // 3. Embedded structured Taobao/Tmall HTML snippets (title, gallery arrays, price, seller/shop name)
  if (!chineseTitle) {
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (titleTag) {
      const cleanTitle = decodeHtmlEntities(titleTag)
        .replace(/[-–—|_]\s*(?:淘宝网|淘宝|天猫Tmall\.com|天猫).*$/i, '')
        .trim();
      if (!isGenericOrLoginTitle(cleanTitle)) {
        chineseTitle = cleanTitle;
        if (sourceMethod === 'partial') sourceMethod = 'page-data';
      }
    }
  }

  const galleryArrayMatches = [
    html.match(/"auctionImages"\s*:\s*(\[[^\]]+\])/),
    html.match(/"picsPath"\s*:\s*(\[[^\]]+\])/),
  ];
  for (const gm of galleryArrayMatches) {
    if (!gm?.[1]) continue;
    try {
      const arr = JSON.parse(gm[1]);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const norm = normalizeImageUrl(String(item || ''));
          if (isUsableProductImageUrl(norm)) {
            gallerySet.add(norm);
            if (sourceMethod === 'partial') sourceMethod = 'page-data';
          }
        }
      }
    } catch {
      // ignore invalid inline JSON array
    }
  }

  if (priceCny === undefined) {
    const priceMatch =
      html.match(/"(?:defDynPrice|priceText|reservePrice|viewPrice)"\s*:\s*"?(\d+(?:\.\d{1,2})?)"?/) ||
      html.match(/¥\s*(\d+(?:\.\d{1,2})?)/);
    if (priceMatch?.[1]) {
      const num = Number(priceMatch[1]);
      if (Number.isFinite(num) && num > 0 && num < 100000) {
        priceCny = num;
      }
    }
  }

  if (!shopName) {
    const shopMatch = html.match(/"(?:shopName|sellerNick|brandName)"\s*:\s*"([^"]{1,100})"/);
    if (shopMatch?.[1]) {
      shopName = decodeHtmlEntities(shopMatch[1]);
    }
  }

  const galleryImageUrls = Array.from(gallerySet).slice(0, 6);
  return {
    ...(chineseTitle ? { chineseTitle } : {}),
    ...(priceCny !== undefined ? { priceCny } : {}),
    ...(shopName ? { shopName } : {}),
    ...(galleryImageUrls[0] ? { mainImageUrl: galleryImageUrls[0] } : {}),
    galleryImageUrls,
    sourceMethod,
  };
}

function detectImageExtension(buffer: Buffer, contentType: string): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  // GIF: 47 49 46
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  if (contentType.includes('image/jpeg')) return { ext: 'jpg', mime: 'image/jpeg' };
  if (contentType.includes('image/png')) return { ext: 'png', mime: 'image/png' };
  if (contentType.includes('image/webp')) return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export async function downloadExternalImageToShopStorage(
  rawImageUrl: string,
  mediaDir: string
): Promise<string | null> {
  try {
    fs.mkdirSync(mediaDir, { recursive: true });
    const { response } = await safeFetchWithRedirects(
      rawImageUrl,
      ALLOWED_IMAGE_DOMAINS,
      {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: 'https://item.taobao.com/',
      },
      8000,
      4
    );

    if (!response.ok) return null;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > 5 * 1024 * 1024) return null;

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 5 * 1024 * 1024) return null;
    const buffer = Buffer.from(arrayBuf);
    const detected = detectImageExtension(buffer, contentType);
    if (!detected) return null;

    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
    const filename = `tb-${hash}.${detected.ext}`;
    const resolvedBase = path.resolve(mediaDir);
    const resolvedTarget = path.resolve(resolvedBase, filename);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;

    if (!fs.existsSync(resolvedTarget)) {
      fs.writeFileSync(resolvedTarget, buffer);
    }
    return `/api/media/${filename}`;
  } catch {
    return null;
  }
}

export async function fetchTaobaoProductServerSide(
  rawInput: string,
  mediaDir: string
): Promise<{
  success: boolean;
  blocked: boolean;
  manualOnly: boolean;
  reason: 'not_a_link' | 'ok' | 'partial' | 'login_required' | 'blocked' | 'timeout' | 'unsupported_domain';
  message: string;
  reference: TaobaoReferenceResult;
  resolvedUrl: string;
  extracted?: {
    chineseTitle?: string;
    priceCny?: number;
    shopName?: string;
    downloadedImages: string[];
    sourceMethod?: string;
  };
}> {
  const initialRef = extractTaobaoReference(rawInput);

  if (initialRef.inputKind === 'empty' || initialRef.inputKind === 'title_only' || !initialRef.cleanUrl) {
    return {
      success: false,
      blocked: false,
      manualOnly: true,
      reason: 'not_a_link',
      message:
        'នេះជាឈ្មោះទំនិញ មិនមែន Link ទេ — សូមបើកទំនិញក្នុង App Taobao ចុច Share ហើយ Copy Link មកដាក់',
      reference: initialRef,
      resolvedUrl: '',
    };
  }

  let currentUrl = initialRef.cleanUrl;
  let finalHtml = '';
  let finalStatus = 0;

  try {
    // Follow HTTP redirects + up to 2 JS/meta-refresh hops used by m.tb.cn short share pages
    for (let step = 0; step < 3; step++) {
      const { finalUrl, status, response } = await safeFetchWithRedirects(
        currentUrl,
        ALLOWED_PAGE_DOMAINS,
        {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        9000,
        6
      );
      currentUrl = finalUrl;
      finalStatus = status;

      if (detectBlockedHtml('', currentUrl)) {
        const resolvedRef = extractTaobaoReference(currentUrl);
        return {
          success: false,
          blocked: true,
          manualOnly: true,
          reason: 'login_required',
          message: HONEST_TAOBAO_BLOCKED_MESSAGE,
          reference: resolvedRef.itemId ? resolvedRef : initialRef,
          resolvedUrl: currentUrl,
        };
      }

      finalHtml = await response.text();
      const jsNextUrl = extractJsOrMetaRedirectUrl(finalHtml, currentUrl);
      if (jsNextUrl && jsNextUrl !== currentUrl) {
        currentUrl = jsNextUrl;
        continue;
      }
      break;
    }
  } catch (err: any) {
    const code = String(err?.message || '');
    const resolvedRef = extractTaobaoReference(currentUrl);
    if (code === 'DOMAIN_NOT_ALLOWED' || code === 'UNSUPPORTED_PROTOCOL' || code === 'PRIVATE_IP_BLOCKED') {
      return {
        success: false,
        blocked: true,
        manualOnly: true,
        reason: 'unsupported_domain',
        message: 'សូមបិទភ្ជាប់តែ Link មកពី Taobao, Tmall, m.tb.cn ឬ 1688 ប៉ុណ្ណោះ។',
        reference: resolvedRef.itemId ? resolvedRef : initialRef,
        resolvedUrl: currentUrl,
      };
    }
    return {
      success: false,
      blocked: true,
      manualOnly: true,
      reason: err?.name === 'AbortError' ? 'timeout' : 'blocked',
      message: HONEST_TAOBAO_BLOCKED_MESSAGE,
      reference: resolvedRef.itemId ? resolvedRef : initialRef,
      resolvedUrl: currentUrl,
    };
  }

  const resolvedRefRaw = extractTaobaoReference(currentUrl);
  const finalRef: TaobaoReferenceResult = {
    cleanUrl: resolvedRefRaw.cleanUrl || initialRef.cleanUrl,
    itemId: resolvedRefRaw.itemId || initialRef.itemId,
    canonicalKey: resolvedRefRaw.canonicalKey || initialRef.canonicalKey,
    inputKind: initialRef.inputKind,
    extractedChineseTitle: initialRef.extractedChineseTitle || resolvedRefRaw.extractedChineseTitle,
    isShortLink: initialRef.isShortLink,
  };

  if (finalStatus === 401 || finalStatus === 403 || finalStatus === 429 || detectBlockedHtml(finalHtml, currentUrl)) {
    return {
      success: false,
      blocked: true,
      manualOnly: true,
      reason: 'login_required',
      message: HONEST_TAOBAO_BLOCKED_MESSAGE,
      reference: finalRef,
      resolvedUrl: currentUrl,
    };
  }

  const meta = extractProductMetadataFromHtml(finalHtml);

  // Download extracted images into the shop's own storage (/api/media/...) — never hotlink Taobao URLs
  const downloadedImages: string[] = [];
  for (const imgUrl of meta.galleryImageUrls.slice(0, 6)) {
    const localUrl = await downloadExternalImageToShopStorage(imgUrl, mediaDir);
    if (localUrl && !downloadedImages.includes(localUrl)) {
      downloadedImages.push(localUrl);
    }
  }

  const hasReadableTitle = Boolean(meta.chineseTitle);
  const hasDownloadedImage = downloadedImages.length > 0;
  const hasPrice = typeof meta.priceCny === 'number' && meta.priceCny > 0;

  if (!hasReadableTitle && !hasDownloadedImage && !hasPrice) {
    return {
      success: false,
      blocked: true,
      manualOnly: true,
      reason: 'blocked',
      message: HONEST_TAOBAO_BLOCKED_MESSAGE,
      reference: finalRef,
      resolvedUrl: currentUrl,
    };
  }

  return {
    success: true,
    blocked: false,
    manualOnly: true,
    reason: hasReadableTitle && hasDownloadedImage ? 'ok' : 'partial',
    message:
      hasReadableTitle && hasDownloadedImage
        ? 'ទាញទិន្នន័យពី Taobao បានសម្រេច — សូមផ្ទៀងផ្ទាត់រាល់ទិន្នន័យ និងបំពេញឈ្មោះខ្មែរមុនផ្សាយលក់!'
        : 'ទាញទិន្នន័យបានមួយផ្នែក — សូមផ្ទៀងផ្ទាត់ និងបំពេញផ្នែកដែលនៅខ្វះដោយដៃ។',
    reference: finalRef,
    resolvedUrl: currentUrl,
    extracted: {
      ...(meta.chineseTitle ? { chineseTitle: meta.chineseTitle } : {}),
      ...(meta.priceCny !== undefined ? { priceCny: meta.priceCny } : {}),
      ...(meta.shopName ? { shopName: meta.shopName } : {}),
      downloadedImages,
      sourceMethod: meta.sourceMethod,
    },
  };
}

export async function analyzeTaobaoScreenshotWithGemini(
  imageDataUrlOrBase64: string,
  mimeTypeInput?: string
): Promise<TaobaoScreenshotAiResult> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      aiAvailable: false,
      success: false,
      message:
        'បានរក្សាទុក Screenshot សម្រាប់ម្ចាស់ហាងមើលយោង — មុខងារវិភាគ Screenshot ដោយ AI មិនទាន់ភ្ជាប់ API Key ទេ សូមបំពេញទិន្នន័យដោយដៃពីរូបភាព។',
    };
  }

  const dataUrlMatch = String(imageDataUrlOrBase64 || '').match(
    /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
  );
  const mimeType = (dataUrlMatch?.[1] || mimeTypeInput || 'image/jpeg').toLowerCase();
  const base64Data = (dataUrlMatch?.[2] || imageDataUrlOrBase64 || '').replace(/\s+/g, '');

  if (!base64Data || base64Data.length > 8 * 1024 * 1024) {
    return {
      aiAvailable: true,
      success: false,
      message: 'ទំហំរូប Screenshot មិនត្រឹមត្រូវ ឬធំពេក — សូមបញ្ចូលទិន្នន័យដោយដៃ។',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You assist a Cambodian boutique store owner importing products from Taobao screenshots. ' +
        'Extract ONLY facts clearly visible in the screenshot. Never invent or guess hidden prices, sizes, colors, or specs. ' +
        'Use empty string "" or 0 or [] when a field is not visible. Output valid JSON only.',
      input: [
        {
          type: 'image',
          mime_type: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
          data: base64Data,
        },
        {
          type: 'text',
          text:
            'Read this Taobao product screenshot and return JSON with: ' +
            'chineseTitle (exact Chinese title shown), ' +
            'suggestedNameKh (natural Khmer product title, NO Chinese characters, NO invented brand names), ' +
            'suggestedNameEn (short English subtitle 2-6 words, NO Chinese characters), ' +
            'priceCny (numeric item price in CNY ¥ shown, 0 if unclear), ' +
            'chinaShippingCny (numeric domestic shipping CNY if shown, 0 otherwise), ' +
            'shopName (store name if visible, else ""), ' +
            'sizes (array of visible size labels if any, else []), ' +
            'colors (array of visible color names in concise English/Khmer, else []), ' +
            'descriptionNotesKh (short Khmer note about material/fit ONLY if visible, else "").',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            chineseTitle: { type: 'string' },
            suggestedNameKh: { type: 'string' },
            suggestedNameEn: { type: 'string' },
            priceCny: { type: 'number' },
            chinaShippingCny: { type: 'number' },
            shopName: { type: 'string' },
            sizes: { type: 'array', items: { type: 'string' } },
            colors: { type: 'array', items: { type: 'string' } },
            descriptionNotesKh: { type: 'string' },
          },
          required: [
            'chineseTitle',
            'suggestedNameKh',
            'suggestedNameEn',
            'priceCny',
            'chinaShippingCny',
            'shopName',
            'sizes',
            'colors',
            'descriptionNotesKh',
          ],
        },
      },
    });

    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      return {
        aiAvailable: true,
        success: false,
        message: 'បានរក្សាទុក Screenshot — AI មិនអាចអានទិន្នន័យច្បាស់ពីរូបភាពនេះទេ សូមបំពេញដោយដៃ។',
      };
    }

    const parsed = JSON.parse(rawText);
    const hasUsefulData = Boolean(
      parsed.chineseTitle ||
        parsed.suggestedNameKh ||
        (Number(parsed.priceCny) || 0) > 0 ||
        (Array.isArray(parsed.sizes) && parsed.sizes.length > 0) ||
        (Array.isArray(parsed.colors) && parsed.colors.length > 0)
    );

    if (!hasUsefulData) {
      return {
        aiAvailable: true,
        success: false,
        message: 'បានរក្សាទុក Screenshot — មិនឃើញព័ត៌មានទំនិញច្បាស់លាស់ក្នុងរូបភាពទេ សូមបំពេញដោយដៃ។',
      };
    }

    return {
      aiAvailable: true,
      success: true,
      message: 'បានអានទិន្នន័យពី Screenshot — សូមផ្ទៀងផ្ទាត់រាល់ប្រអប់ដែលបានបំពេញមុននឹងរក្សាទុក ឬផ្សាយលក់!',
      extracted: {
        chineseTitle: String(parsed.chineseTitle || '').trim(),
        suggestedNameKh: String(parsed.suggestedNameKh || '').replace(/[\u4e00-\u9fff]/g, '').trim(),
        suggestedNameEn: String(parsed.suggestedNameEn || '').replace(/[\u4e00-\u9fff]/g, '').trim(),
        priceCny: Math.max(0, Number(parsed.priceCny) || 0),
        chinaShippingCny: Math.max(0, Number(parsed.chinaShippingCny) || 0),
        shopName: String(parsed.shopName || '').trim(),
        sizes: Array.isArray(parsed.sizes)
          ? parsed.sizes.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 16)
          : [],
        colors: Array.isArray(parsed.colors)
          ? parsed.colors.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 12)
          : [],
        descriptionNotesKh: String(parsed.descriptionNotesKh || '').replace(/[\u4e00-\u9fff]/g, '').trim(),
      },
    };
  } catch (err: any) {
    console.warn('Gemini Taobao screenshot analysis warning:', err?.message || err);
    return {
      aiAvailable: true,
      success: false,
      message:
        'បានរក្សាទុក Screenshot — មិនអាចវិភាគរូបភាពស្វ័យប្រវត្តិនៅពេលនេះទេ សូមមើលរូបភាពហើយបំពេញដោយដៃ។',
    };
  }
}
