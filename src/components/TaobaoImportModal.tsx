import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Link2,
  AlertTriangle,
  AlertCircle,
  ExternalLink,
  Upload,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  Trash2,
  Calculator,
  Eye,
  Save,
  Send,
  CheckCircle2,
  Clock,
  Ruler,
  Loader2,
  Info,
  Sparkles,
  Camera,
  FileWarning,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  Product,
  ProductColor,
  getVariantPriceUsd,
  isProductSampleImage,
  formatUsd,
  formatKhr,
} from '../data/products';
import { StoreSettings } from '../types/store';
import {
  DEFAULT_TAOBAO_PRICING,
  calculateTaobaoPricing,
  extractTaobaoReference,
  findDuplicateTaobaoProduct,
  generateNextTaobaoCode,
  sanitizePublicProduct,
} from '../lib/taobaoImport';

const DEFAULT_PLACEHOLDER_BY_CATEGORY: Record<string, string> = {
  clothing: '/assets/images/blank_black_tshirt_1797500316678.jpg',
  shoes: '/assets/images/blank_sport_sneakers_1797500317064.jpg',
  belts: '/assets/images/blank_ratchet_belt_1797500316750.jpg',
  watch: '/assets/images/clean_luxury_watch.jpg',
  accessories: '/assets/images/blank_cap_crossbody_set_1797500319360.jpg',
};

const CATEGORY_LABELS: Record<string, string> = {
  clothing: 'ខោអាវ',
  shoes: 'ស្បែកជើង',
  belts: 'ខ្សែក្រវ៉ាត់',
  watch: 'នាឡិកា',
  accessories: 'គ្រឿងតុបតែង',
};

const CLOTHES_PRESET = {
  sizes: ['M (45-55kg)', 'L (55-65kg)', 'XL (65-75kg)', '2XL (75-88kg)'],
  sizeChartNoteKh:
    'តារាងទំហំខោអាវ៖ M (45-55kg / 155-165cm) · L (55-65kg / 165-172cm) · XL (65-75kg / 172-178cm) · 2XL (75-88kg / 175-185cm)',
};

const SHOES_PRESET = {
  sizes: ['EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44'],
  sizeChartNoteKh:
    'តារាងទំហំស្បែកជើង EU៖ 38 (24.0cm) · 39 (24.5cm) · 40 (25.0cm) · 41 (25.5cm) · 42 (26.0cm) · 43 (26.5cm) · 44 (27.0cm)',
};

const CJK_REGEX = /[\u4e00-\u9fff]/;

interface TaobaoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingProducts: Product[];
  settings: StoreSettings | null;
  adminPin?: string;
  initialProduct?: Partial<Product> | null;
  onSaveProduct: (
    product: Partial<Product>,
    targetStatus: 'draft' | 'published'
  ) => Promise<void>;
  onSwitchToExisting?: (existing: Product) => void;
  onOpenPricingSettings?: () => void;
}

export const TaobaoImportModal: React.FC<TaobaoImportModalProps> = ({
  isOpen,
  onClose,
  existingProducts,
  settings,
  adminPin,
  initialProduct,
  onSaveProduct,
  onSwitchToExisting,
  onOpenPricingSettings,
}) => {
  const defaultCnyRate = settings?.taobaoCnyPerUsd || DEFAULT_TAOBAO_PRICING.cnyPerUsd;
  const defaultShipPerKg =
    typeof settings?.shippingPerKgUsd === 'number'
      ? settings.shippingPerKgUsd
      : DEFAULT_TAOBAO_PRICING.shippingPerKgUsd;
  const defaultMarkup =
    typeof settings?.defaultMarkupPercent === 'number'
      ? settings.defaultMarkupPercent
      : DEFAULT_TAOBAO_PRICING.markupPercent;
  const defaultStep: 0.5 | 1 =
    settings?.priceRoundingStep === 1 ? 1 : DEFAULT_TAOBAO_PRICING.roundingStep;

  // Owner reference & text fields
  const [sourceUrl, setSourceUrl] = useState('');
  const [resolvedItemId, setResolvedItemId] = useState('');
  const [resolvedShareUrl, setResolvedShareUrl] = useState('');
  const [referenceTitleZh, setReferenceTitleZh] = useState('');
  const [referenceShopName, setReferenceShopName] = useState('');
  const [taobaoScreenshotUrl, setTaobaoScreenshotUrl] = useState('');
  const [code, setCode] = useState('');
  const [nameKh, setNameKh] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [category, setCategory] = useState('clothing');
  const [categoryKh, setCategoryKh] = useState('ខោអាវ');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [waitDays, setWaitDays] = useState('៧-១៤ ថ្ងៃ');
  const [badge, setBadge] = useState('Pre-Order');
  const [descriptionKh, setDescriptionKh] = useState('');

  // Media gallery + sample flag
  const [images, setImages] = useState<string[]>([]);
  const [isSampleImage, setIsSampleImage] = useState<boolean>(true);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Variants: Sizes + sizePriceDiffs + sizeChartNoteKh, Colors + priceDiffUsd
  const [sizes, setSizes] = useState<string[]>(CLOTHES_PRESET.sizes);
  const [sizePriceDiffs, setSizePriceDiffs] = useState<Record<string, number>>({});
  const [newSizeLabel, setNewSizeLabel] = useState('');
  const [sizeChartNoteKh, setSizeChartNoteKh] = useState(CLOTHES_PRESET.sizeChartNoteKh);
  const [colors, setColors] = useState<ProductColor[]>([{ name: 'ខ្មៅ (Black)', hex: '#171717' }]);

  // Owner Cost & Selling Price Calculator
  const [costCny, setCostCny] = useState<number>(0);
  const [chinaShippingCny, setChinaShippingCny] = useState<number>(0);
  const [weightKg, setWeightKg] = useState<number>(0.5);
  const [cnyRate, setCnyRate] = useState<number>(defaultCnyRate);
  const [shippingPerKg, setShippingPerKg] = useState<number>(defaultShipPerKg);
  const [markupPercent, setMarkupPercent] = useState<number>(defaultMarkup);
  const [roundingStep, setRoundingStep] = useState<0.5 | 1>(defaultStep);
  const [finalPriceUsd, setFinalPriceUsd] = useState<number>(0);
  const [hasManualFinalPrice, setHasManualFinalPrice] = useState(false);
  const [originalPriceUsd, setOriginalPriceUsd] = useState<number>(0);

  // Auto-fill, Screenshot AI, Preview & saving UI state
  const [autoFilledFields, setAutoFilledFields] = useState<Set<string>>(new Set());
  const [isFetchingTaobao, setIsFetchingTaobao] = useState(false);
  const [fetchFeedback, setFetchFeedback] = useState<{
    kind: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [isAnalyzingScreenshot, setIsAnalyzingScreenshot] = useState(false);
  const [screenshotFeedback, setScreenshotFeedback] = useState<{
    kind: 'success' | 'warning' | 'info';
    message: string;
  } | null>(null);
  const [isScreenshotZoomed, setIsScreenshotZoomed] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [previewSize, setPreviewSize] = useState('');
  const [previewColorIdx, setPreviewColorIdx] = useState(0);
  const [previewImgIdx, setPreviewImgIdx] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [ackDuplicate, setAckDuplicate] = useState(false);

  // Initialize form whenever opened or initialProduct changes
  useEffect(() => {
    if (!isOpen) return;

    const p = initialProduct || {};
    const initCat = p.category || 'clothing';
    const isKnownCat = Boolean(CATEGORY_LABELS[initCat] || existingProducts.some((ep) => ep.category === initCat));
    const initImages = Array.isArray(p.images) && p.images.length > 0 ? p.images : p.image ? [p.image] : [];

    setSourceUrl(p.sourceUrl || '');
    setResolvedItemId(p.taobaoItemId || '');
    setResolvedShareUrl('');
    setReferenceTitleZh(p.referenceTitleZh || '');
    setReferenceShopName(p.referenceShopName || '');
    setTaobaoScreenshotUrl(p.taobaoScreenshotUrl || '');
    setCode(p.code || generateNextTaobaoCode(existingProducts));
    setNameKh(p.nameKh || '');
    setNameEn(p.nameEn || '');
    setCategory(initCat);
    setCategoryKh(p.categoryKh || CATEGORY_LABELS[initCat] || 'ខោអាវ');
    setIsCustomCategory(!isKnownCat && Boolean(p.categoryKh));
    setWaitDays(p.waitDays || '៧-១៤ ថ្ងៃ');
    setBadge(p.badge || 'Pre-Order');
    setDescriptionKh(p.descriptionKh || '');

    setImages(initImages);
    const hasUploadedPhoto = initImages.some((u) => u && !u.startsWith('/assets/images/'));
    setIsSampleImage(typeof p.isSampleImage === 'boolean' ? p.isSampleImage : !hasUploadedPhoto);
    setNewImageUrl('');
    setDragIdx(null);

    const initSizes =
      Array.isArray(p.sizes) && p.sizes.length > 0
        ? p.sizes
        : initCat === 'shoes'
        ? SHOES_PRESET.sizes
        : CLOTHES_PRESET.sizes;
    setSizes(initSizes);
    setSizePriceDiffs(p.sizePriceDiffs ? { ...p.sizePriceDiffs } : {});
    setSizeChartNoteKh(
      typeof p.sizeChartNoteKh === 'string'
        ? p.sizeChartNoteKh
        : initCat === 'shoes'
        ? SHOES_PRESET.sizeChartNoteKh
        : CLOTHES_PRESET.sizeChartNoteKh
    );
    setNewSizeLabel('');

    setColors(
      Array.isArray(p.colors) && p.colors.length > 0
        ? p.colors.map((c) => ({ ...c }))
        : [{ name: 'ខ្មៅ (Black)', hex: '#171717', ...(initImages[0] ? { image: initImages[0] } : {}) }]
    );

    setCostCny(Number(p.costCny) || 0);
    setChinaShippingCny(Number(p.chinaShippingCny) || 0);
    setWeightKg(typeof p.weightKg === 'number' ? p.weightKg : 0.5);
    setCnyRate(Number(p.cnyRateUsed) > 0 ? Number(p.cnyRateUsed) : defaultCnyRate);
    setShippingPerKg(
      typeof p.shippingPerKgUsed === 'number' ? p.shippingPerKgUsed : defaultShipPerKg
    );
    setMarkupPercent(
      typeof p.markupPercentUsed === 'number' ? p.markupPercentUsed : defaultMarkup
    );
    setRoundingStep(p.roundingStepUsed === 1 ? 1 : defaultStep);

    const existingPrice = Number(p.priceUsd) || 0;
    setFinalPriceUsd(existingPrice);
    setHasManualFinalPrice(existingPrice > 0);
    setOriginalPriceUsd(Number(p.originalPriceUsd) || 0);

    setAutoFilledFields(new Set());
    setIsFetchingTaobao(false);
    setFetchFeedback(null);
    setIsAnalyzingScreenshot(false);
    setScreenshotFeedback(null);
    setIsScreenshotZoomed(false);
    setIsPreviewMode(false);
    setPreviewSize(initSizes[0] || 'Standard');
    setPreviewColorIdx(0);
    setPreviewImgIdx(0);
    setFormError(null);
    setAckDuplicate(false);
  }, [isOpen, initialProduct, defaultCnyRate, defaultShipPerKg, defaultMarkup, defaultStep]);

  // Cost calculation live update
  const pricing = useMemo(
    () =>
      calculateTaobaoPricing(costCny, chinaShippingCny, weightKg, {
        cnyPerUsd: cnyRate,
        shippingPerKgUsd: shippingPerKg,
        markupPercent,
        roundingStep,
      }),
    [costCny, chinaShippingCny, weightKg, cnyRate, shippingPerKg, markupPercent, roundingStep]
  );

  useEffect(() => {
    if (!hasManualFinalPrice && pricing.suggestedPriceUsd > 0) {
      setFinalPriceUsd(pricing.suggestedPriceUsd);
    }
  }, [pricing.suggestedPriceUsd, hasManualFinalPrice]);

  // Duplicate check (supports share text, full URLs, and server-resolved item IDs)
  const taobaoRef = useMemo(() => extractTaobaoReference(sourceUrl), [sourceUrl]);
  const effectiveItemId = resolvedItemId || taobaoRef.itemId;
  const duplicateProduct = useMemo(() => {
    const targetUrl =
      resolvedShareUrl ||
      taobaoRef.cleanUrl ||
      (effectiveItemId ? `https://item.taobao.com/item.htm?id=${effectiveItemId}` : '');
    if (!targetUrl) return null;
    return findDuplicateTaobaoProduct(targetUrl, existingProducts, initialProduct?.id);
  }, [resolvedShareUrl, taobaoRef.cleanUrl, effectiveItemId, existingProducts, initialProduct?.id]);

  // Category options map
  const categoryOptions = useMemo(() => {
    const map: Record<string, string> = {
      ...CATEGORY_LABELS,
      bags: 'កាបូប',
      eyewear: 'វ៉ែនតា',
      hats: 'មួក',
      sports: 'សម្ភារៈកីឡា',
    };
    existingProducts.forEach((p) => {
      if (p.category && p.categoryKh) map[p.category] = p.categoryKh;
    });
    if (category && categoryKh && !map[category]) {
      map[category] = categoryKh;
    }
    return map;
  }, [existingProducts, category, categoryKh]);

  const effectiveGallery = useMemo(() => {
    if (images.length > 0) return images;
    const fallback = DEFAULT_PLACEHOLDER_BY_CATEGORY[category] || DEFAULT_PLACEHOLDER_BY_CATEGORY.clothing;
    return [fallback];
  }, [images, category]);

  if (!isOpen) return null;

  const compressImageFile = async (file: File, maxDim = 960, quality = 0.78): Promise<string> => {
    const rawUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject());
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    if (file.size < 250 * 1024) return rawUrl;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(rawUrl);
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed.length < rawUrl.length ? compressed : rawUrl);
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    });
  };

  const handleUploadPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const urls = await Promise.all(Array.from(files).map((f) => compressImageFile(f)));
      setImages((prev) => {
        const cleanedPrev = prev.filter((u) => !u.startsWith('/assets/images/'));
        return Array.from(new Set([...cleanedPrev, ...urls])).slice(0, 12);
      });
      setIsSampleImage(false);
      setFormError(null);
    } finally {
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = newImageUrl.trim();
    if (!trimmed) return;
    setImages((prev) => {
      const cleanedPrev = prev.filter((u) => !u.startsWith('/assets/images/'));
      return Array.from(new Set([...cleanedPrev, trimmed])).slice(0, 12);
    });
    setIsSampleImage(false);
    setNewImageUrl('');
  };

  const moveImage = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    setImages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
  };

  const removeImage = (idx: number) => {
    const removedUrl = images[idx];
    const next = images.filter((_, i) => i !== idx);
    setImages(next);
    if (next.length === 0) {
      setIsSampleImage(true);
    }
    if (removedUrl) {
      setColors((prev) =>
        prev.map((c) => (c.image === removedUrl ? { ...c, image: undefined } : c))
      );
    }
  };

  const handleColorPhotoUpload = async (colorIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setColors((prev) =>
        prev.map((c, idx) => (idx === colorIdx ? { ...c, image: dataUrl } : c))
      );
      setImages((prev) => Array.from(new Set([...prev.filter((u) => !u.startsWith('/assets/images/')), dataUrl])));
      setIsSampleImage(false);
    } finally {
      e.target.value = '';
    }
  };

  const handleAddSize = () => {
    const trimmed = newSizeLabel.trim();
    if (!trimmed || sizes.includes(trimmed)) return;
    setSizes((prev) => [...prev, trimmed]);
    setNewSizeLabel('');
  };

  const handleRemoveSize = (s: string) => {
    setSizes((prev) => prev.filter((item) => item !== s));
    setSizePriceDiffs((prev) => {
      const copy = { ...prev };
      delete copy[s];
      return copy;
    });
  };

  const markAutoFilled = (fields: string[]) => {
    setAutoFilledFields((prev) => {
      const next = new Set(prev);
      fields.forEach((f) => next.add(f));
      return next;
    });
  };

  const renderAutoFillBadge = (fieldKey: string) => {
    if (!autoFilledFields.has(fieldKey)) return null;
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold">
        <Sparkles className="w-2.5 h-2.5 text-amber-700" />
        <span>ទាញស្វ័យប្រវត្តិ — សូមផ្ទៀងផ្ទាត់</span>
      </span>
    );
  };

  const getAdminAuthHeaders = async () => {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    return {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    };
  };

  const handleAutoFillFromLink = async () => {
    setFormError(null);
    setFetchFeedback(null);

    const parsed = extractTaobaoReference(sourceUrl);
    if (parsed.inputKind === 'empty') {
      setFetchFeedback({
        kind: 'warning',
        message: 'សូមបិទភ្ជាប់ Link ឬសារ Share ពី App Taobao ជាមុនសិន!',
      });
      return;
    }

    if (parsed.inputKind === 'title_only') {
      if (parsed.extractedChineseTitle && !referenceTitleZh.trim()) {
        setReferenceTitleZh(parsed.extractedChineseTitle);
      }
      setFetchFeedback({
        kind: 'warning',
        message:
          'នេះជាឈ្មោះទំនិញ មិនមែន Link ទេ — សូមបើកទំនិញក្នុង App Taobao ចុច Share ហើយ Copy Link មកដាក់',
      });
      return;
    }

    // If share text included an extracted Chinese quote title, keep it in referenceTitleZh if empty
    if (parsed.extractedChineseTitle && !referenceTitleZh.trim()) {
      setReferenceTitleZh(parsed.extractedChineseTitle);
      markAutoFilled(['referenceTitleZh']);
    }

    setIsFetchingTaobao(true);
    try {
      const headers = await getAdminAuthHeaders();
      const effectivePin = adminPin || settings?.adminPin || '1234';
      const resp = await fetch('/api/admin/import-taobao', {
        method: 'POST',
        headers,
        body: JSON.stringify({ pin: effectivePin, taobaoInput: sourceUrl }),
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        setFetchFeedback({
          kind: 'error',
          message:
            (data && data.error) ||
            'Taobao មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពី Link នេះទេ (ត្រូវ Login) — សូមបញ្ចូលរូបភាព និងតម្លៃដោយដៃ ឬ Upload Screenshot ពី App Taobao',
        });
        return;
      }

      if (data.resolvedUrl) {
        setResolvedShareUrl(data.resolvedUrl);
      }
      if (data.reference?.itemId) {
        setResolvedItemId(data.reference.itemId);
      }
      if (data.reference?.extractedChineseTitle && !referenceTitleZh.trim()) {
        setReferenceTitleZh(data.reference.extractedChineseTitle);
      }

      if (!data.success || !data.extracted) {
        setFetchFeedback({
          kind: data.reason === 'not_a_link' ? 'warning' : 'error',
          message:
            data.message ||
            'Taobao មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពី Link នេះទេ (ត្រូវ Login) — សូមបញ្ចូលរូបភាព និងតម្លៃដោយដៃ ឬ Upload Screenshot ពី App Taobao',
        });
        return;
      }

      const ext = data.extracted;
      const newlyFilled: string[] = [];

      if (ext.chineseTitle) {
        setReferenceTitleZh(ext.chineseTitle);
        newlyFilled.push('referenceTitleZh');
      }
      if (ext.shopName) {
        setReferenceShopName(ext.shopName);
        newlyFilled.push('referenceShopName');
      }
      if (typeof ext.priceCny === 'number' && ext.priceCny > 0) {
        setCostCny(ext.priceCny);
        if (finalPriceUsd <= 0) {
          setHasManualFinalPrice(false);
        }
        newlyFilled.push('costCny');
      }
      if (Array.isArray(ext.downloadedImages) && ext.downloadedImages.length > 0) {
        setImages((prev) => {
          const cleanedPrev = prev.filter((u) => !u.startsWith('/assets/images/'));
          return Array.from(new Set([...ext.downloadedImages, ...cleanedPrev])).slice(0, 12);
        });
        // Keep sample label ON until owner verifies/uploads real photos
        setIsSampleImage(true);
        newlyFilled.push('images');
      }

      if (newlyFilled.length > 0) {
        markAutoFilled(newlyFilled);
      }

      setFetchFeedback({
        kind: data.reason === 'partial' ? 'info' : 'success',
        message:
          data.message ||
          'ទាញទិន្នន័យពី Taobao បានសម្រេច — សូមផ្ទៀងផ្ទាត់រាល់ទិន្នន័យ និងបំពេញឈ្មោះខ្មែរមុនផ្សាយលក់!',
      });
    } catch {
      setFetchFeedback({
        kind: 'error',
        message:
          'Taobao មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពី Link នេះទេ (ត្រូវ Login) — សូមបញ្ចូលរូបភាព និងតម្លៃដោយដៃ ឬ Upload Screenshot ពី App Taobao',
      });
    } finally {
      setIsFetchingTaobao(false);
    }
  };

  const runScreenshotAiExtraction = async (dataUrl: string, mimeType?: string) => {
    setIsAnalyzingScreenshot(true);
    setScreenshotFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const effectivePin = adminPin || settings?.adminPin || '1234';
      const resp = await fetch('/api/admin/analyze-taobao-screenshot', {
        method: 'POST',
        headers,
        body: JSON.stringify({ pin: effectivePin, imageDataUrl: dataUrl, mimeType }),
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        setScreenshotFeedback({
          kind: 'warning',
          message:
            (data && data.error) ||
            'បានរក្សាទុក Screenshot — មិនអាចវិភាគស្វ័យប្រវត្តិបានទេ សូមមើលរូបភាពហើយបំពេញដោយដៃ។',
        });
        return;
      }

      if (!data.success || !data.extracted) {
        setScreenshotFeedback({
          kind: data.aiAvailable ? 'warning' : 'info',
          message:
            data.message ||
            'បានរក្សាទុក Screenshot សម្រាប់ម្ចាស់ហាង — សូមមើលរូបភាពហើយបំពេញទិន្នន័យដោយដៃ។',
        });
        return;
      }

      const ext = data.extracted;
      const filled: string[] = [];

      if (ext.chineseTitle) {
        setReferenceTitleZh(ext.chineseTitle);
        filled.push('referenceTitleZh');
      }
      if (ext.shopName) {
        setReferenceShopName(ext.shopName);
        filled.push('referenceShopName');
      }
      if (ext.suggestedNameKh && !nameKh.trim()) {
        setNameKh(ext.suggestedNameKh);
        filled.push('nameKh');
      }
      if (ext.suggestedNameEn && !nameEn.trim()) {
        setNameEn(ext.suggestedNameEn);
        filled.push('nameEn');
      }
      if (ext.descriptionNotesKh && !descriptionKh.trim()) {
        setDescriptionKh(ext.descriptionNotesKh);
        filled.push('descriptionKh');
      }
      if (typeof ext.priceCny === 'number' && ext.priceCny > 0 && costCny <= 0) {
        setCostCny(ext.priceCny);
        if (finalPriceUsd <= 0) setHasManualFinalPrice(false);
        filled.push('costCny');
      }
      if (typeof ext.chinaShippingCny === 'number' && ext.chinaShippingCny > 0 && chinaShippingCny <= 0) {
        setChinaShippingCny(ext.chinaShippingCny);
        filled.push('chinaShippingCny');
      }
      if (Array.isArray(ext.sizes) && ext.sizes.length > 0) {
        const isDefaultPreset =
          sizes.join('|') === CLOTHES_PRESET.sizes.join('|') ||
          sizes.join('|') === SHOES_PRESET.sizes.join('|');
        if (isDefaultPreset || sizes.length === 0) {
          setSizes(ext.sizes);
          filled.push('sizes');
        }
      }
      if (Array.isArray(ext.colors) && ext.colors.length > 0) {
        const isDefaultSingleBlack =
          colors.length === 1 && colors[0].name === 'ខ្មៅ (Black)' && !colors[0].priceDiffUsd;
        if (isDefaultSingleBlack || colors.length === 0) {
          setColors(
            ext.colors.map((cName: string) => ({
              name: cName,
              hex: '#171717',
              ...(images[0] ? { image: images[0] } : {}),
            }))
          );
          filled.push('colors');
        }
      }

      if (filled.length > 0) {
        markAutoFilled(filled);
      }

      setScreenshotFeedback({
        kind: 'success',
        message:
          data.message ||
          'បានអានទិន្នន័យពី Screenshot — សូមផ្ទៀងផ្ទាត់រាល់ប្រអប់ដែលបានបំពេញមុននឹងរក្សាទុក!',
      });
    } catch {
      setScreenshotFeedback({
        kind: 'warning',
        message: 'បានរក្សាទុក Screenshot — មិនអាចវិភាគរូបភាពស្វ័យប្រវត្តិបានទេ សូមបំពេញដោយដៃ។',
      });
    } finally {
      setIsAnalyzingScreenshot(false);
    }
  };

  const handleUploadTaobaoScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1080, 0.78);
      setTaobaoScreenshotUrl(compressed);
      setFormError(null);
      await runScreenshotAiExtraction(compressed, file.type);
    } finally {
      e.target.value = '';
    }
  };

  const buildDraftPayload = (targetStatus: 'draft' | 'published'): Partial<Product> => {
    const coverImg = effectiveGallery[0];
    const cleanDiffs: Record<string, number> = {};
    sizes.forEach((s) => {
      const diff = Number(sizePriceDiffs[s]);
      if (Number.isFinite(diff) && diff !== 0) {
        cleanDiffs[s] = Math.round(diff * 100) / 100;
      }
    });

    const cleanColors = colors
      .map((c) => ({
        name: c.name.trim(),
        hex: c.hex || '#171717',
        ...(c.image ? { image: c.image } : {}),
        ...(typeof c.priceDiffUsd === 'number' && Number.isFinite(c.priceDiffUsd) && c.priceDiffUsd !== 0
          ? { priceDiffUsd: Math.round(c.priceDiffUsd * 100) / 100 }
          : {}),
      }))
      .filter((c) => Boolean(c.name));

    const safeLinkToSave =
      resolvedShareUrl || (taobaoRef.inputKind !== 'title_only' ? taobaoRef.cleanUrl : '') || '';
    const finalReferenceTitleZh =
      referenceTitleZh.trim() ||
      (taobaoRef.inputKind === 'title_only' ? sourceUrl.trim() : '') ||
      '';

    return {
      ...(initialProduct?.id ? { id: initialProduct.id } : {}),
      code: code.trim() || generateNextTaobaoCode(existingProducts),
      nameKh: nameKh.trim(),
      nameEn: nameEn.trim(),
      category: category.trim() || 'clothing',
      categoryKh: categoryKh.trim() || 'ខោអាវ',
      priceUsd: Math.max(0, Math.round((Number(finalPriceUsd) || 0) * 100) / 100),
      ...(originalPriceUsd > finalPriceUsd ? { originalPriceUsd } : {}),
      image: coverImg,
      images: effectiveGallery,
      badge: badge.trim() || 'Pre-Order',
      sizes: sizes.length > 0 ? sizes : ['Free Size'],
      ...(Object.keys(cleanDiffs).length > 0 ? { sizePriceDiffs: cleanDiffs } : {}),
      ...(sizeChartNoteKh.trim() ? { sizeChartNoteKh: sizeChartNoteKh.trim() } : {}),
      waitDays: waitDays.trim() || '៧-១៤ ថ្ងៃ',
      isSampleImage: images.length === 0 ? true : isSampleImage,
      status: targetStatus,
      colors: cleanColors,
      descriptionKh: descriptionKh.trim(),
      rating: Number(initialProduct?.rating) || 0,
      reviewCount: Number(initialProduct?.reviewCount) || 0,
      // Owner-only sourcing, Chinese title/shop reference, screenshot & pricing metadata
      sourceUrl: safeLinkToSave,
      ...(effectiveItemId ? { taobaoItemId: effectiveItemId } : {}),
      ...(finalReferenceTitleZh ? { referenceTitleZh: finalReferenceTitleZh } : {}),
      ...(referenceShopName.trim() ? { referenceShopName: referenceShopName.trim() } : {}),
      ...(taobaoScreenshotUrl ? { taobaoScreenshotUrl } : {}),
      costCny: Math.max(0, Number(costCny) || 0),
      chinaShippingCny: Math.max(0, Number(chinaShippingCny) || 0),
      weightKg: Math.max(0, Number(weightKg) || 0),
      cnyRateUsed: cnyRate,
      shippingPerKgUsed: shippingPerKg,
      markupPercentUsed: markupPercent,
      roundingStepUsed: roundingStep,
      calculatedCostUsd: pricing.totalCostUsd,
      calculatedIntlShippingUsd: pricing.intlShippingUsd,
      suggestedPriceUsd: pricing.suggestedPriceUsd,
      isTaobaoImport: true,
    };
  };

  const handleSubmit = async (targetStatus: 'draft' | 'published') => {
    setFormError(null);

    if (!nameKh.trim()) {
      setFormError('សូមបញ្ចូលឈ្មោះទំនិញជាភាសាខ្មែរជាមុនសិន!');
      return;
    }
    if (CJK_REGEX.test(nameKh) || CJK_REGEX.test(nameEn) || CJK_REGEX.test(descriptionKh)) {
      setFormError(
        'សូមលុបអក្សរចិនចេញពីឈ្មោះ ឬការពិពណ៌នាទំនិញ! ទំនិញលើវេបសាយត្រូវប្រើតែភាសាខ្មែរ និងអង់គ្លេសខ្លីប៉ុណ្ណោះ។'
      );
      return;
    }
    if (!categoryKh.trim()) {
      setFormError('សូមជ្រើសរើស ឬបញ្ចូលប្រភេទទំនិញ!');
      return;
    }
    if (!Number.isFinite(finalPriceUsd) || finalPriceUsd <= 0) {
      setFormError('សូមបញ្ចូល ឬគណនាតម្លៃលក់ជា USD ($) ឱ្យធំជាង 0 មុននឹងរក្សាទុក!');
      return;
    }
    if (duplicateProduct && !ackDuplicate) {
      setFormError(
        `រកឃើញលីង Taobao ដូចគ្នាជាមួយ "${duplicateProduct.nameKh}" (${duplicateProduct.code})! សូមកែទំនិញចាស់ ឬធីកបញ្ជាក់បើពិតជាចង់បង្កើតថ្មី។`
      );
      return;
    }

    setIsSaving(true);
    try {
      const payload = buildDraftPayload(targetStatus);
      await onSaveProduct(payload, targetStatus);
    } catch (err: any) {
      setFormError(err?.message || 'មិនអាចរក្សាទុកទំនិញ Taobao បានទេ សូមព្យាយាមម្ដងទៀត');
    } finally {
      setIsSaving(false);
    }
  };

  // Preview derived object (strictly stripped with sanitizePublicProduct!)
  const previewRawProduct = buildDraftPayload('published') as Product;
  const publicPreviewProduct = sanitizePublicProduct(previewRawProduct);
  const previewColor =
    publicPreviewProduct.colors[previewColorIdx] ||
    publicPreviewProduct.colors[0] || { name: 'Standard', hex: '#171717' };
  const previewActiveSize = previewSize || publicPreviewProduct.sizes[0] || 'Standard';
  const previewVariantPrice = getVariantPriceUsd(publicPreviewProduct, previewActiveSize, previewColor);
  const previewActiveImage =
    previewColor.image ||
    effectiveGallery[previewImgIdx] ||
    publicPreviewProduct.image;
  const previewIsSample = isProductSampleImage(publicPreviewProduct, previewActiveImage);
  const profitUsd = Math.round((finalPriceUsd - pricing.totalCostUsd) * 100) / 100;

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs animate-fade-in">
      <div
        className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-neutral-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-orange-500 text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                Taobao Pre-Order
              </span>
              <h3 className="font-bold text-sm sm:text-base truncate">
                {initialProduct?.id ? 'កែប្រែទំនិញនាំចូលពី Taobao' : 'នាំចូលពី Taobao (Manual Import)'}
              </h3>
            </div>
            <p className="text-[11px] text-neutral-400 truncate mt-0.5">
              លេខកូដស្វ័យប្រវត្តិ៖ <strong className="font-mono text-[#E6D5B8]">{code}</strong> · លីង &amp; ថ្លៃដើមលាក់ពីអតិថិជន ១០០%
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPreviewMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                isPreviewMode
                  ? 'bg-[#E6D5B8] text-[#111113]'
                  : 'bg-neutral-800 hover:bg-neutral-700 text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isPreviewMode ? 'ត្រឡប់ទៅកែទម្រង់' : 'មើលទិដ្ឋភាពភ្ញៀវ (Preview)'}</span>
              <span className="sm:hidden">{isPreviewMode ? 'កែ' : 'Preview'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 flex items-center justify-center"
              aria-label="បិទ"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {isPreviewMode ? (
          /* STOREFRONT PREVIEW MODE */
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FAF9F6] space-y-5">
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">នេះជាទិដ្ឋភាពពិតដែលអតិថិជននឹងឃើញក្រោយចុច Publish៖</p>
                <p className="text-[11px] text-emerald-800 mt-0.5">
                  លីង Taobao តម្លៃដើម CNY ថ្លៃដឹកចិន និងប្រាក់ចំណេញត្រូវបានលាក់ទាំងស្រុង — បង្ហាញតែតម្លៃលក់ USD &amp; រៀល (1 USD = 4,100 ៛) ប៉ុណ្ណោះ។
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-2">
              {/* Preview Image Column */}
              <div className="bg-[#F4F2EE] p-4 flex flex-col gap-3">
                <div className="relative aspect-[4/5] rounded-xl overflow-hidden bg-white">
                  <img
                    src={previewActiveImage}
                    alt={publicPreviewProduct.nameKh || 'Preview'}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 bg-[#111113]/85 text-[#E6D5B8] text-[10px] font-bold px-2.5 py-1 rounded-md uppercase">
                    {publicPreviewProduct.badge || 'Pre-Order'}
                  </span>
                  {previewIsSample && (
                    <span className="absolute bottom-3 left-3 bg-white/95 text-[#111113] text-[11px] font-bold px-2.5 py-1 rounded-md border border-stone-200 shadow-xs">
                      រូបគំរូ
                    </span>
                  )}
                </div>

                {effectiveGallery.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {effectiveGallery.map((gUrl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPreviewImgIdx(idx)}
                        className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 ${
                          previewActiveImage === gUrl ? 'border-[#111113]' : 'border-stone-200 opacity-70'
                        }`}
                      >
                        <img src={gUrl} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Preview Details Column */}
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span className="font-bold text-[#8C6A2E] uppercase">{publicPreviewProduct.categoryKh}</span>
                  <span className="font-mono text-stone-400">{publicPreviewProduct.code}</span>
                </div>

                <div>
                  <h4 className="text-lg font-bold text-[#111113]">
                    {publicPreviewProduct.nameKh || 'មិនទាន់មានឈ្មោះជាភាសាខ្មែរ'}
                  </h4>
                  {publicPreviewProduct.nameEn && (
                    <p className="text-sm text-stone-500 italic">{publicPreviewProduct.nameEn}</p>
                  )}
                </div>

                <div className="flex items-baseline justify-between pt-1">
                  <span className="text-2xl font-extrabold text-[#111113] tabular-nums">
                    {formatUsd(previewVariantPrice)}
                  </span>
                  <span className="text-xs font-semibold text-stone-500 tabular-nums">
                    ≈ {formatKhr(previewVariantPrice)}
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                  <span>រយៈពេល Pre-Order៖ {publicPreviewProduct.waitDays || '៧-១៤ ថ្ងៃ'}</span>
                </div>

                <p className="text-xs text-stone-600 leading-relaxed whitespace-pre-line border-t border-stone-100 pt-3">
                  {publicPreviewProduct.descriptionKh || 'មិនទាន់មានការពិពណ៌នាទំនិញ'}
                </p>

                {/* Interactive Preview Colors */}
                {publicPreviewProduct.colors.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-stone-800">ពណ៌៖ {previewColor.name}</p>
                    <div className="flex flex-wrap gap-2">
                      {publicPreviewProduct.colors.map((col, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPreviewColorIdx(idx)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs ${
                            previewColorIdx === idx
                              ? 'border-[#111113] bg-stone-100 font-bold'
                              : 'border-stone-200 bg-white'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-black/20"
                            style={{ backgroundColor: col.hex }}
                          />
                          <span>{col.name}</span>
                          {typeof col.priceDiffUsd === 'number' && col.priceDiffUsd !== 0 && (
                            <span className="text-[10px] text-[#8C6A2E] font-mono">
                              ({col.priceDiffUsd > 0 ? `+${formatUsd(col.priceDiffUsd)}` : formatUsd(col.priceDiffUsd)})
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interactive Preview Sizes */}
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-stone-800">ទំហំ / Size៖</p>
                  <div className="flex flex-wrap gap-1.5">
                    {publicPreviewProduct.sizes.map((s) => {
                      const diff = publicPreviewProduct.sizePriceDiffs?.[s] || 0;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setPreviewSize(s)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                            previewActiveSize === s
                              ? 'bg-[#111113] text-white border-[#111113]'
                              : 'bg-[#FAF9F6] text-stone-700 border-stone-200'
                          }`}
                        >
                          <span>{s}</span>
                          {diff !== 0 && (
                            <span className="ml-1 text-[10px] opacity-85 font-mono">
                              ({diff > 0 ? `+$${diff}` : `-$${Math.abs(diff)}`})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {publicPreviewProduct.sizeChartNoteKh && (
                    <p className="text-[11px] text-stone-500 bg-stone-50 p-2 rounded-lg border border-stone-200/70">
                      📏 {publicPreviewProduct.sizeChartNoteKh}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* MANUAL / AUTO-ASSISTED IMPORT FORM BODY */
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
            {/* Honest Import & Privacy Notice */}
            <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-950 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-[11px] leading-relaxed">
                <p className="font-bold">
                  ទាញទិន្នន័យពី Taobao Link ឬ Upload Screenshot — មិនប្រឌិតទិន្នន័យក្លែងក្លាយទេ
                </p>
                <p className="text-amber-900">
                  បិទភ្ជាប់ Link Taobao / m.tb.cn / សារ Share ទាំងមូល រួចចុច <strong>«ទាញទិន្នន័យស្វ័យប្រវត្តិ»</strong> ឬ <strong>Upload Screenshot</strong> ពី App Taobao។ រាល់លីង Taobao ឈ្មោះចិន Screenshot និងថ្លៃដើម CNY ត្រូវលាក់ពីអតិថិជន ១០០%។
                </p>
              </div>
            </div>

            {/* Section 1: Owner-Only Taobao Reference Link / Share Text + Auto-Fill + Chinese Title & Shop */}
            <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-bold text-neutral-900 flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-orange-600" />
                  <span>លីង ឬសារ Share ពី Taobao (សម្រាប់តែម្ចាស់ហាង — លាក់ពីអតិថិជន ១០០%)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  {taobaoRef.isShortLink && (
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200">
                      m.tb.cn Short Link
                    </span>
                  )}
                  {effectiveItemId && (
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-neutral-900 text-[#E6D5B8]">
                      Taobao ID: {effectiveItemId}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-2">
                <textarea
                  rows={2}
                  placeholder="បិទភ្ជាប់ Link Taobao/Tmall ពេញ, Link ខ្លី (m.tb.cn/...) ឬសារ Share ទាំងមូលពី App Taobao..."
                  value={sourceUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSourceUrl(val);
                    setResolvedItemId('');
                    setResolvedShareUrl('');
                    setAckDuplicate(false);
                    setFormError(null);
                    setFetchFeedback(null);
                    const parsed = extractTaobaoReference(val);
                    if (parsed.inputKind === 'title_only' && parsed.extractedChineseTitle && !referenceTitleZh.trim()) {
                      setReferenceTitleZh(parsed.extractedChineseTitle);
                    }
                  }}
                  className="flex-1 px-3 py-2 bg-white border border-stone-300 rounded-xl font-mono text-[11px] focus:outline-hidden focus:border-neutral-900 resize-y"
                />

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isFetchingTaobao}
                    onClick={handleAutoFillFromLink}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs shadow-xs transition disabled:opacity-60"
                  >
                    {isFetchingTaobao ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>{isFetchingTaobao ? 'កំពុងទាញ...' : 'ទាញទិន្នន័យស្វ័យប្រវត្តិ'}</span>
                  </button>

                  {taobaoRef.cleanUrl && /^https?:\/\//i.test(taobaoRef.cleanUrl) && (
                    <a
                      href={resolvedShareUrl || taobaoRef.cleanUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2.5 rounded-xl bg-white border border-stone-300 hover:bg-stone-100 text-stone-700 shrink-0"
                      title="បើកលីង Taobao ក្នុងផ្ទាំងថ្មី"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>

              {/* Live Extracted Link Preview Pill */}
              {(taobaoRef.inputKind === 'share_text' || taobaoRef.inputKind === 'url') && taobaoRef.cleanUrl && (
                <div className="px-3 py-2 rounded-xl bg-white border border-stone-200 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-emerald-700 shrink-0">Link ដែលបានដកស្រង់៖</span>
                    <span className="font-mono text-stone-600 truncate">
                      {resolvedShareUrl || taobaoRef.cleanUrl}
                    </span>
                  </div>
                  {taobaoRef.extractedChineseTitle && (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-stone-100 text-stone-700 truncate max-w-xs">
                      ចិន៖ {taobaoRef.extractedChineseTitle}
                    </span>
                  )}
                </div>
              )}

              {/* Title-Only Warning Message (Exact Khmer Guidance + Keeps Title Aside Safely) */}
              {taobaoRef.inputKind === 'title_only' && (
                <div className="p-3 rounded-xl bg-amber-100/90 border border-amber-300 text-amber-950 flex items-start gap-2">
                  <FileWarning className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-[11px] space-y-1 flex-1">
                    <p className="font-bold">
                      នេះជាឈ្មោះទំនិញ មិនមែន Link ទេ — សូមបើកទំនិញក្នុង App Taobao ចុច Share ហើយ Copy Link មកដាក់
                    </p>
                    <p className="text-amber-900">
                      អក្សរចិនខាងលើត្រូវបានរក្សាទុកជាបណ្ដោះអាសន្នក្នុងប្រអប់ «ឈ្មោះដើម (ចិន)» ខាងក្រោមសម្រាប់ម្ចាស់ហាងយោង — មិនចាត់ទុកជា Link ឡើយ។
                    </p>
                  </div>
                </div>
              )}

              {/* Honest Auto-Fill Feedback Banner */}
              {fetchFeedback && (
                <div
                  className={`p-3 rounded-xl border text-[11px] flex items-start gap-2 ${
                    fetchFeedback.kind === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : fetchFeedback.kind === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : fetchFeedback.kind === 'info'
                      ? 'bg-sky-50 border-sky-200 text-sky-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-medium leading-relaxed">{fetchFeedback.message}</span>
                </div>
              )}

              {/* Duplicate Warning */}
              {duplicateProduct && (
                <div className="p-3 rounded-xl bg-amber-100/80 border border-amber-300 text-amber-950 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="text-[11px] flex-1">
                      <p className="font-bold">
                        ព្រមាន៖ លីង Taobao / Item ID នេះមានរួចហើយក្នុងប្រព័ន្ធ!
                      </p>
                      <p className="mt-0.5">
                        ត្រូវនឹងទំនិញ៖ <strong>{duplicateProduct.nameKh}</strong> ({duplicateProduct.code}) · ស្ថានភាព៖{' '}
                        <strong>{duplicateProduct.status === 'draft' ? 'ព្រាង (Draft)' : 'កំពុងផ្សាយលក់'}</strong>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {onSwitchToExisting && (
                      <button
                        type="button"
                        onClick={() => onSwitchToExisting(duplicateProduct)}
                        className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-lg text-[11px] font-bold"
                      >
                        បើកកែទំនិញ "{duplicateProduct.code}" ជំនួសវិញ
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ackDuplicate}
                        onChange={(e) => setAckDuplicate(e.target.checked)}
                        className="accent-neutral-900"
                      />
                      <span>ខ្ញុំដឹងហើយ ប៉ុន្តែចង់បន្ថែមជាទំនិញថ្មី</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Owner-Only Chinese Reference Title & Shop Name */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="font-semibold text-neutral-700">
                      ឈ្មោះដើម (ចិន) — សម្រាប់តែម្ចាស់ហាង
                    </label>
                    {renderAutoFillBadge('referenceTitleZh')}
                  </div>
                  <input
                    type="text"
                    placeholder="ចំណងជើងដើមជាភាសាចិន (ឧ. 夏季重磅纯棉T恤) — មិនបង្ហាញទៅភ្ញៀវទេ"
                    value={referenceTitleZh}
                    onChange={(e) => setReferenceTitleZh(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-[11px] focus:outline-hidden focus:border-neutral-900"
                  />
                </div>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="font-semibold text-neutral-700">
                      ឈ្មោះហាងលើ Taobao
                    </label>
                    {renderAutoFillBadge('referenceShopName')}
                  </div>
                  <input
                    type="text"
                    placeholder="Shop name (Owner only)"
                    value={referenceShopName}
                    onChange={(e) => setReferenceShopName(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-[11px] focus:outline-hidden focus:border-neutral-900"
                  />
                </div>
              </div>

              {/* Product Code + Pre-order Wait Days + Badge */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    កូដទំនិញ (Auto MSPN-TBxx)
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl font-mono font-bold text-neutral-900 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    រយៈពេលរង់ចាំ Pre-Order (ថ្ងៃ)
                  </label>
                  <input
                    type="text"
                    placeholder="៧-១៤ ថ្ងៃ"
                    value={waitDays}
                    onChange={(e) => setWaitDays(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    ស្លាកសម្គាល់ (Badge)
                  </label>
                  <input
                    type="text"
                    placeholder="Pre-Order"
                    value={badge}
                    onChange={(e) => setBadge(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Section 1B: Upload Screenshot ពី Taobao (Owner-Only Reference + AI Helper) */}
            <div className="p-4 rounded-2xl bg-neutral-50 border border-stone-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-neutral-900 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#8C6A2E]" />
                    <span>Upload Screenshot ពី Taobao (សម្រាប់តែម្ចាស់ហាង — ពេល Link ទាមទារ Login)</span>
                  </h4>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    បង្ហោះរូបថតអេក្រង់ទំនិញពី App Taobao ដើម្បីរក្សាទុកក្នុង Draft និងជួយអានឈ្មោះ តម្លៃ ¥ ទំហំ ពណ៌ដោយស្វ័យប្រវត្តិ
                  </p>
                </div>

                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-stone-100 text-neutral-900 border border-stone-300 text-xs font-bold cursor-pointer transition shrink-0">
                  {isAnalyzingScreenshot ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-orange-600" />
                  )}
                  <span>{taobaoScreenshotUrl ? 'ប្តូរ Screenshot' : 'Upload Screenshot ពី Taobao'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadTaobaoScreenshot}
                    className="hidden"
                  />
                </label>
              </div>

              {taobaoScreenshotUrl && (
                <div className="flex flex-col sm:flex-row items-start gap-3 p-3 rounded-xl bg-white border border-stone-200">
                  <button
                    type="button"
                    onClick={() => setIsScreenshotZoomed(true)}
                    className="relative w-24 h-28 rounded-lg overflow-hidden border border-stone-300 shrink-0 group"
                    title="ចុចដើម្បីពង្រីកមើល Screenshot"
                  >
                    <img
                      src={taobaoScreenshotUrl}
                      alt="Taobao Screenshot Reference"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                      <ZoomIn className="w-5 h-5" />
                    </span>
                  </button>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-neutral-900">
                        Screenshot ត្រូវបានភ្ជាប់ជាមួយ Draft (លាក់ពីអតិថិជន)
                      </span>
                      <button
                        type="button"
                        disabled={isAnalyzingScreenshot}
                        onClick={() => runScreenshotAiExtraction(taobaoScreenshotUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-[#E6D5B8] text-[10px] font-bold disabled:opacity-50"
                      >
                        {isAnalyzingScreenshot ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        <span>{isAnalyzingScreenshot ? 'កំពុងវិភាគ...' : 'វិភាគ Screenshot ម្ដងទៀត'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTaobaoScreenshotUrl('');
                          setScreenshotFeedback(null);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-semibold"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>លុប Screenshot</span>
                      </button>
                    </div>

                    {screenshotFeedback && (
                      <p
                        className={`text-[11px] p-2 rounded-lg border leading-relaxed ${
                          screenshotFeedback.kind === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : screenshotFeedback.kind === 'warning'
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-stone-50 border-stone-200 text-stone-700'
                        }`}
                      >
                        {screenshotFeedback.message}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Section 2: Title, Category & Description (Khmer + short EN) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="font-semibold text-neutral-800">
                    ឈ្មោះទំនិញជាភាសាខ្មែរ * <span className="text-[10px] text-neutral-400">(ហាមដាក់អក្សរចិន)</span>
                  </label>
                  {renderAutoFillBadge('nameKh')}
                </div>
                <input
                  type="text"
                  placeholder="ឧ. អាវហ៊ូឌី Cotton ក្រាស់ ម៉ូដ Streetwear"
                  value={nameKh}
                  onChange={(e) => {
                    setNameKh(e.target.value);
                    setFormError(null);
                  }}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl focus:bg-white focus:outline-hidden"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="font-semibold text-neutral-800">
                    ចំណងជើងរងអង់គ្លេសខ្លី (Short English Subtitle)
                  </label>
                  {renderAutoFillBadge('nameEn')}
                </div>
                <input
                  type="text"
                  placeholder="e.g. Heavyweight Zip Streetwear Hoodie"
                  value={nameEn}
                  onChange={(e) => {
                    setNameEn(e.target.value);
                    setFormError(null);
                  }}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl focus:bg-white focus:outline-hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-semibold text-neutral-800 mb-1">ប្រភេទទំនិញ (Category)</label>
                <div className="space-y-2">
                  <select
                    value={isCustomCategory ? '__custom__' : category}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setIsCustomCategory(true);
                        setCategory(`cat-${Date.now().toString().slice(-4)}`);
                        setCategoryKh('');
                      } else {
                        setIsCustomCategory(false);
                        setCategory(val);
                        setCategoryKh(categoryOptions[val] || val);
                        if (val === 'shoes' && sizes.some((s) => s.includes('kg'))) {
                          setSizes(SHOES_PRESET.sizes);
                          setSizeChartNoteKh(SHOES_PRESET.sizeChartNoteKh);
                        } else if (val === 'clothing' && sizes.some((s) => s.startsWith('EU'))) {
                          setSizes(CLOTHES_PRESET.sizes);
                          setSizeChartNoteKh(CLOTHES_PRESET.sizeChartNoteKh);
                        }
                      }
                    }}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl focus:bg-white focus:outline-hidden font-medium"
                  >
                    {Object.entries(categoryOptions).map(([slug, kh]) => (
                      <option key={slug} value={slug}>
                        {kh} ({slug})
                      </option>
                    ))}
                    <option value="__custom__">+ បង្កើតប្រភេទថ្មី...</option>
                  </select>

                  {isCustomCategory && (
                    <input
                      type="text"
                      placeholder="វាយឈ្មោះប្រភេទថ្មីជាភាសាខ្មែរ (ឧ. កាបូបស្ពាយ)"
                      value={categoryKh}
                      onChange={(e) => {
                        const kh = e.target.value;
                        setCategoryKh(kh);
                        const asciiSlug = kh
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '');
                        if (asciiSlug) setCategory(asciiSlug);
                      }}
                      className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl focus:outline-hidden"
                    />
                  )}
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="font-semibold text-neutral-800">
                    ការពិពណ៌នាជាខ្មែរ (សាច់ក្រណាត់ / ទម្រង់ពាក់ / អ្វីខ្លះក្នុងឈុត)
                  </label>
                  {renderAutoFillBadge('descriptionKh')}
                </div>
                <textarea
                  rows={3}
                  placeholder="ឧ. សាច់ក្រណាត់ Cotton 100% កម្រាស់ល្មម ទម្រង់ពាក់ស្អាត Oversize ក្នុងឈុតរួមមានអាវ ១ ដូចរូប..."
                  value={descriptionKh}
                  onChange={(e) => {
                    setDescriptionKh(e.target.value);
                    setFormError(null);
                  }}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl focus:bg-white focus:outline-hidden"
                />
              </div>
            </div>

            {/* Section 3: Product Photos (Drag to Reorder + Touch Arrows + Sample Label Flag) */}
            <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-bold text-neutral-900 block">
                      រូបភាពទំនិញ (អាចអូសតម្រៀបលំដាប់ — រូបទី ១ ជារូបមេ Cover)
                    </label>
                    {renderAutoFillBadge('images')}
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    រក្សាទុកក្នុងប្រព័ន្ធហាងផ្ទាល់ — Drag ឬចុច &lt; &gt; ដើម្បីប្តូរលំដាប់
                  </p>
                </div>

                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111113] hover:bg-neutral-800 text-white text-xs font-bold cursor-pointer transition shrink-0">
                  <Upload className="w-3.5 h-3.5 text-[#E6D5B8]" />
                  <span>+ បង្ហោះរូបភាពទំនិញ</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleUploadPhotos}
                    className="hidden"
                  />
                </label>
              </div>

              {images.length === 0 ? (
                <div className="p-4 rounded-xl bg-white border border-dashed border-stone-300 text-center space-y-1.5">
                  <ImageIcon className="w-7 h-7 text-stone-300 mx-auto" />
                  <p className="text-xs font-semibold text-stone-700">
                    មិនទាន់មានរូបភាពពិតពីអ្នកផ្គត់ផ្គង់នៅឡើយទេ
                  </p>
                  <p className="text-[11px] text-stone-500">
                    ប្រព័ន្ធនឹងប្រើរូបគំរូជាបណ្ដោះអាសន្ន ហើយបង្ហាញស្លាក <strong>«រូបគំរូ»</strong> លើកាតទំនិញរហូតដល់អ្នកបង្ហោះរូបពិត។
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  {images.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl.slice(0, 24)}-${idx}`}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null) moveImage(dragIdx, idx);
                        setDragIdx(null);
                      }}
                      className={`relative aspect-square rounded-xl overflow-hidden border-2 bg-white cursor-move group ${
                        idx === 0 ? 'border-[#B8924A] ring-2 ring-[#B8924A]/25' : 'border-stone-200'
                      }`}
                    >
                      <img
                        src={imgUrl}
                        alt={`Photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1 left-1 bg-black/70 text-white p-0.5 rounded">
                        <GripVertical className="w-3 h-3" />
                      </span>
                      <button
                        type="button"
                        onClick={() => removeImage(idx)}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 hover:bg-red-600 text-white flex items-center justify-center"
                        title="លុបរូបនេះ"
                      >
                        <X className="w-3 h-3" />
                      </button>

                      {/* Order / Cover footer + Touch Move Arrows */}
                      <div className="absolute bottom-0 inset-x-0 bg-black/70 text-white px-1.5 py-0.5 flex items-center justify-between text-[9px]">
                        <button
                          type="button"
                          onClick={() => moveImage(idx, idx - 1)}
                          disabled={idx === 0}
                          className="disabled:opacity-30 hover:text-[#E6D5B8]"
                          title="រំកិលទៅឆ្វេង"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <span className="font-bold text-[#E6D5B8]">
                          {idx === 0 ? 'រូបមេ' : `#${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => moveImage(idx, idx + 1)}
                          disabled={idx === images.length - 1}
                          className="disabled:opacity-30 hover:text-[#E6D5B8]"
                          title="រំកិលទៅស្ដាំ"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Add URL + Sample toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <input
                    type="text"
                    placeholder="ឬបិទភ្ជាប់ Link រូបភាពអ្នកផ្គត់ផ្គង់ (https://...)"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    className="flex-1 px-3 py-1.5 bg-white border border-stone-300 rounded-lg font-mono text-[11px] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-3 py-1.5 bg-stone-200 hover:bg-stone-300 text-neutral-900 font-bold rounded-lg text-[11px]"
                  >
                    + Link
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={images.length === 0 ? true : isSampleImage}
                    disabled={images.length === 0}
                    onChange={(e) => setIsSampleImage(e.target.checked)}
                    className="accent-neutral-900"
                  />
                  <span>បង្ហាញស្លាក «រូបគំរូ» លើកាតទំនិញ</span>
                </label>
              </div>
            </div>

            {/* Section 4: Variants (Sizes with Price Diffs + Colors with Price Diffs & Size Chart) */}
            <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-4">
              {/* Sizes + Size Presets + Per-Size Price Diff */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-bold text-neutral-900 flex items-center gap-1.5">
                      <Ruler className="w-4 h-4 text-[#8C6A2E]" />
                      <span>ទំហំ (Sizes) &amp; តម្លៃខុសគ្នាតាមទំហំ (ឧ. 2XL +$1)</span>
                    </label>
                    {renderAutoFillBadge('sizes')}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setSizes(CLOTHES_PRESET.sizes);
                        setSizeChartNoteKh(CLOTHES_PRESET.sizeChartNoteKh);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 font-semibold"
                    >
                      តារាងខោអាវ (kg/cm)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSizes(SHOES_PRESET.sizes);
                        setSizeChartNoteKh(SHOES_PRESET.sizeChartNoteKh);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 font-semibold"
                    >
                      តារាងស្បែកជើង (EU)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSizes(['Free Size']);
                        setSizeChartNoteKh('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 font-semibold"
                    >
                      Free Size
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sizes.map((s) => (
                    <div
                      key={s}
                      className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-stone-200"
                    >
                      <span className="font-semibold text-neutral-800 truncate">{s}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] text-neutral-500">បូក/ដក $:</span>
                        <input
                          type="number"
                          step="0.5"
                          placeholder="0"
                          value={sizePriceDiffs[s] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSizePriceDiffs((prev) => ({
                              ...prev,
                              [s]: val === '' ? 0 : parseFloat(val) || 0,
                            }));
                          }}
                          className="w-16 px-2 py-1 bg-neutral-50 border border-stone-200 rounded-lg font-mono text-center text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveSize(s)}
                          disabled={sizes.length <= 1}
                          className="p-1 text-neutral-400 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="បន្ថែមទំហំថ្មី (ឧ. 3XL (88-100kg) ឬ EU 45)"
                    value={newSizeLabel}
                    onChange={(e) => setNewSizeLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSize();
                      }
                    }}
                    className="flex-1 px-3 py-1.5 bg-white border border-stone-300 rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddSize}
                    className="px-3 py-1.5 bg-[#111113] text-white rounded-lg text-[11px] font-bold"
                  >
                    + បន្ថែមទំហំ
                  </button>
                </div>

                <div>
                  <label className="block font-semibold text-neutral-700 mb-1">
                    កំណត់ចំណាំតារាងទំហំ (Size Chart ទម្ងន់/កម្ពស់ ឬ EU cm)
                  </label>
                  <input
                    type="text"
                    value={sizeChartNoteKh}
                    onChange={(e) => setSizeChartNoteKh(e.target.value)}
                    placeholder="ឧ. M (45-55kg) · L (55-65kg) · XL (65-75kg)..."
                    className="w-full px-3 py-1.5 bg-white border border-stone-300 rounded-lg text-[11px]"
                  />
                </div>
              </div>

              <hr className="border-stone-200" />

              {/* Colors + Photo + Per-Color Price Diff */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-bold text-neutral-900">
                      ពណ៌ (Colors) &amp; តម្លៃខុសគ្នាតាមពណ៌
                    </label>
                    {renderAutoFillBadge('colors')}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setColors((prev) => [
                        ...prev,
                        { name: 'ពណ៌ថ្មី', hex: '#171717', image: images[0], priceDiffUsd: 0 },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111113] text-white text-[11px] font-bold"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#E6D5B8]" />
                    <span>បន្ថែមពណ៌</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {colors.map((col, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-white p-2 rounded-xl border border-stone-200"
                    >
                      <input
                        type="color"
                        value={/^#[0-9A-Fa-f]{6}$/.test(col.hex) ? col.hex : '#171717'}
                        onChange={(e) =>
                          setColors((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, hex: e.target.value } : c))
                          )
                        }
                        className="w-8 h-8 rounded-lg border border-stone-200 p-0.5 cursor-pointer shrink-0"
                      />
                      <input
                        type="text"
                        placeholder="ឈ្មោះពណ៌"
                        value={col.name}
                        onChange={(e) =>
                          setColors((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                          )
                        }
                        className="flex-1 min-w-[110px] px-2.5 py-1.5 bg-neutral-50 border border-stone-200 rounded-lg text-xs"
                      />

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-neutral-500">+$:</span>
                        <input
                          type="number"
                          step="0.5"
                          placeholder="0"
                          value={col.priceDiffUsd ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setColors((prev) =>
                              prev.map((c, i) =>
                                i === idx ? { ...c, priceDiffUsd: val === '' ? 0 : parseFloat(val) || 0 } : c
                              )
                            );
                          }}
                          className="w-14 px-1.5 py-1 bg-neutral-50 border border-stone-200 rounded-lg font-mono text-center text-xs"
                        />
                      </div>

                      <select
                        value={col.image || ''}
                        onChange={(e) =>
                          setColors((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, image: e.target.value || undefined } : c
                            )
                          )
                        }
                        className="px-2 py-1.5 bg-neutral-50 border border-stone-200 rounded-lg text-[11px] max-w-[105px]"
                      >
                        <option value="">ប្រើរូបមេ</option>
                        {images.map((gUrl, gIdx) => (
                          <option key={gIdx} value={gUrl}>
                            រូប #{gIdx + 1}
                          </option>
                        ))}
                      </select>

                      <label
                        className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 cursor-pointer shrink-0"
                        title="បង្ហោះរូបពណ៌នេះ"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleColorPhotoUpload(idx, e)}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setColors((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Section 5: Owner Cost & Selling Price Calculator */}
            <div className="p-4 rounded-2xl bg-[#111113] text-white space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-[#E6D5B8]" />
                  <span className="font-bold text-sm">
                    គណនាថ្លៃដើម Taobao &amp; កំណត់តម្លៃលក់ (Owner Only)
                  </span>
                </div>
                {onOpenPricingSettings && (
                  <button
                    type="button"
                    onClick={onOpenPricingSettings}
                    className="text-[11px] text-[#E6D5B8] underline hover:text-white"
                  >
                    កែតម្លៃលំនាំដើមក្នុង Settings
                  </button>
                )}
              </div>

              {/* Per-Product Cost Inputs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block text-[11px] text-stone-300">តម្លៃ Taobao (CNY ¥)</label>
                    {renderAutoFillBadge('costCny')}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={costCny || ''}
                    placeholder="0"
                    onChange={(e) => setCostCny(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-neutral-800 border border-neutral-700 rounded-xl font-mono text-white font-bold focus:outline-hidden focus:border-[#E6D5B8]"
                  />
                </div>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block text-[11px] text-stone-300">ដឹកក្នុងចិន (CNY ¥)</label>
                    {renderAutoFillBadge('chinaShippingCny')}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={chinaShippingCny || ''}
                    placeholder="0"
                    onChange={(e) => setChinaShippingCny(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-neutral-800 border border-neutral-700 rounded-xl font-mono text-white font-bold focus:outline-hidden focus:border-[#E6D5B8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-stone-300 mb-1">ទម្ងន់ប៉ាន់ស្មាន (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={weightKg}
                    onChange={(e) => setWeightKg(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-neutral-800 border border-neutral-700 rounded-xl font-mono text-white font-bold focus:outline-hidden focus:border-[#E6D5B8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-stone-300 mb-1">ប្រាក់ចំណេញ Markup (%)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={markupPercent}
                    onChange={(e) => setMarkupPercent(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-neutral-800 border border-neutral-700 rounded-xl font-mono text-white font-bold focus:outline-hidden focus:border-[#E6D5B8]"
                  />
                </div>
              </div>

              {/* Rate / Shipping / Rounding quick override */}
              <div className="grid grid-cols-3 gap-3 text-[11px] bg-neutral-800/70 p-2.5 rounded-xl border border-neutral-700">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">1 USD = CNY</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={cnyRate}
                    onChange={(e) => setCnyRate(parseFloat(e.target.value) || 7.1)}
                    className="w-16 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-lg font-mono text-center text-white"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">ដឹក ចិន→ខ្មែរ $/kg</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={shippingPerKg}
                    onChange={(e) => setShippingPerKg(parseFloat(e.target.value) || 0)}
                    className="w-16 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-lg font-mono text-center text-white"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="text-stone-400">បង្គត់តម្លៃ</span>
                  <select
                    value={roundingStep}
                    onChange={(e) => setRoundingStep(Number(e.target.value) === 1 ? 1 : 0.5)}
                    className="px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-lg font-mono text-white"
                  >
                    <option value={0.5}>$0.50</option>
                    <option value={1}>$1.00</option>
                  </select>
                </label>
              </div>

              {/* Cost Breakdown Readout */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-neutral-800 border border-neutral-700">
                  <p className="text-[10px] text-stone-400">ថ្លៃទំនិញ+ដឹកចិន ($)</p>
                  <p className="font-mono font-bold text-white text-sm mt-0.5">
                    ${pricing.itemAndDomesticCostUsd.toFixed(2)}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-800 border border-neutral-700">
                  <p className="text-[10px] text-stone-400">ថ្លៃដឹកអន្តរជាតិ ({weightKg}kg)</p>
                  <p className="font-mono font-bold text-white text-sm mt-0.5">
                    ${pricing.intlShippingUsd.toFixed(2)}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-800 border border-neutral-700">
                  <p className="text-[10px] text-stone-400">ថ្លៃដើមសរុប (Total Cost)</p>
                  <p className="font-mono font-bold text-amber-300 text-sm mt-0.5">
                    ${pricing.totalCostUsd.toFixed(2)}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-800 border border-[#E6D5B8]/40">
                  <p className="text-[10px] text-[#E6D5B8]">តម្លៃលក់ណែនាំ ({markupPercent}%)</p>
                  <div className="flex items-center justify-between gap-1 mt-0.5">
                    <p className="font-mono font-bold text-[#E6D5B8] text-sm">
                      ${pricing.suggestedPriceUsd.toFixed(2)}
                    </p>
                    {pricing.suggestedPriceUsd > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFinalPriceUsd(pricing.suggestedPriceUsd);
                          setHasManualFinalPrice(false);
                        }}
                        className="text-[10px] px-1.5 py-0.5 bg-[#E6D5B8] text-[#111113] rounded font-bold"
                      >
                        ប្រើ
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Final Confirmed Selling Price USD */}
              <div className="pt-2 border-t border-neutral-800 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-bold text-[#E6D5B8] mb-1">
                    តម្លៃលក់ចុងក្រោយលើវេបសាយ (Final Selling Price USD) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={finalPriceUsd || ''}
                    onChange={(e) => {
                      setHasManualFinalPrice(true);
                      setFinalPriceUsd(parseFloat(e.target.value) || 0);
                      setFormError(null);
                    }}
                    className="w-full px-3.5 py-2.5 bg-white text-[#111113] border-2 border-[#E6D5B8] rounded-xl font-mono text-base font-extrabold focus:outline-hidden"
                  />
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-800 flex items-center justify-between text-xs">
                  <div>
                    <p className="text-[10px] text-stone-400">បង្ហាញភ្ញៀវ (4,100 ៛)</p>
                    <p className="font-bold text-white">{formatKhr(finalPriceUsd || 0)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-stone-400">ចំណេញប៉ាន់ស្មាន</p>
                    <p className={`font-mono font-bold ${profitUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {profitUsd >= 0 ? `+$${profitUsd.toFixed(2)}` : `-$${Math.abs(profitUsd).toFixed(2)}`}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions: Preview / Save Draft / Publish */}
        <div className="px-4 sm:px-6 py-3.5 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 text-xs font-semibold text-neutral-600 hover:bg-stone-200 rounded-xl transition"
          >
            បោះបង់
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSubmit('draft')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-stone-100 text-neutral-900 border border-stone-300 rounded-xl text-xs font-bold transition disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>រក្សាទុកជាព្រាង (Save Draft)</span>
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSubmit('published')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#111113] hover:bg-neutral-800 text-[#E6D5B8] rounded-xl text-xs font-bold shadow-md transition disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>ផ្សាយលក់លើវេបសាយ (Publish)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Screenshot Fullscreen Zoom Lightbox (Owner-Only Reference) */}
      {isScreenshotZoomed && taobaoScreenshotUrl && (
        <div
          className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/90"
          onClick={() => setIsScreenshotZoomed(false)}
        >
          <button
            type="button"
            onClick={() => setIsScreenshotZoomed(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            aria-label="បិទរូបភាព"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={taobaoScreenshotUrl}
            alt="Taobao Screenshot Zoomed"
            className="max-w-full max-h-[90vh] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
