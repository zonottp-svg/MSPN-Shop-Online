import React from 'react';
import { Send, Phone, MapPin, Clock, CreditCard } from 'lucide-react';
import { STORE_INFO } from '../data/products';
import type { LegalPageKey } from './LegalInfoModal';

interface FooterProps {
  onSelectCategory: (category: string) => void;
  categories?: { id: string; labelKh: string }[];
  onOpenAbaModal: () => void;
  onOpenTrackOrder?: () => void;
  onOpenOrderHistory?: () => void;
  onOpenLegal?: (page: LegalPageKey) => void;
}

export const Footer: React.FC<FooterProps> = ({
  onSelectCategory,
  categories,
  onOpenAbaModal,
  onOpenTrackOrder,
  onOpenOrderHistory,
  onOpenLegal,
}) => {
  const categoryList =
    categories && categories.length > 1
      ? categories.filter((c) => c.id !== 'all')
      : [
          { id: 'clothing', labelKh: 'ខោអាវ Streetwear & Jeans' },
          { id: 'shoes', labelKh: 'ស្បែកជើង Sneakers & Sport' },
          { id: 'belts', labelKh: 'ខ្សែក្រវ៉ាត់ស្បែកប្រណិត' },
          { id: 'watch', labelKh: 'នាឡិកាប្រណិត' },
          { id: 'accessories', labelKh: 'មួក និងគ្រឿងតុបតែង' },
        ];

  return (
    <footer className="bg-[#111113] text-stone-300 pt-12 pb-24 sm:pb-24 md:pb-20 px-4 sm:px-6 border-t border-stone-800">
      <div className="max-w-6xl mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-10 border-b border-stone-800">
          {/* Brand info (4 cols) */}
          <div className="md:col-span-4 space-y-3">
            <div>
              <span className="font-editorial text-2xl font-bold text-white tracking-wider">
                {STORE_INFO.name}
              </span>
              <p className="font-ui text-[10px] uppercase tracking-[0.25em] text-[#C9A45C] mt-0.5">
                China Direct Atelier
              </p>
            </div>
            <p className="text-xs text-stone-400 leading-relaxed max-w-sm">
              ហាងទទួលកុម្ម៉ង់ទំនិញ Pre-order ម៉ូដសម្លៀកបំពាក់ ស្បែកជើង ខ្សែក្រវ៉ាត់ និងនាឡិកា គុណភាពខ្ពស់ នាំចូលផ្ទាល់ពីប្រទេសចិន។ រង់ចាំ ៧-១៤ ថ្ងៃ ដឹកជូនដល់ផ្ទះគ្រប់ខេត្ត-ក្រុង។
            </p>
            <div className="pt-2 flex items-center gap-2 text-xs text-stone-400">
              <Clock className="w-4 h-4 text-[#C9A45C] shrink-0" />
              <span>សេវាបម្រើអតិថិជន៖ 8:00 AM - 10:00 PM (រៀងរាល់ថ្ងៃ)</span>
            </div>
          </div>

          {/* Quick Categories (3 cols) */}
          <div className="md:col-span-3 space-y-3">
            <p className="font-ui text-[11px] font-bold uppercase tracking-[0.16em] text-[#E6D5B8]">
              ប្រភេទផលិតផល
            </p>
            <ul className="space-y-2 text-xs text-stone-400">
              <li>
                <button
                  type="button"
                  onClick={() => onSelectCategory('all')}
                  className="hover:text-white transition text-left"
                >
                  ទំនិញទាំងអស់
                </button>
              </li>
              {categoryList.map((cat) => (
                <li key={cat.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCategory(cat.id)}
                    className="hover:text-white transition text-left"
                  >
                    {cat.labelKh}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Delivery Policies (2 cols) */}
          <div className="md:col-span-2 space-y-3">
            <p className="font-ui text-[11px] font-bold uppercase tracking-[0.16em] text-[#E6D5B8]">
              គោលការណ៍ &amp; សេវាកម្ម
            </p>
            <ul className="space-y-2 text-xs text-stone-400">
              {onOpenLegal && (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenLegal('delivery')}
                      className="hover:text-white transition text-left"
                    >
                      ការដឹកជញ្ជូន &amp; តម្លៃ (Delivery)
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenLegal('refund')}
                      className="hover:text-white transition text-left"
                    >
                      ការប្តូរ &amp; សងប្រាក់ (Refund)
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenLegal('terms')}
                      className="hover:text-white transition text-left"
                    >
                      លក្ខខណ្ឌប្រើប្រាស់ (Terms)
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenLegal('privacy')}
                      className="hover:text-white transition text-left"
                    >
                      ឯកជនភាព (Privacy)
                    </button>
                  </li>
                </>
              )}
              <li>
                <button
                  type="button"
                  onClick={onOpenAbaModal}
                  className="text-cyan-400 hover:text-cyan-300 font-semibold transition text-left"
                >
                  ព័ត៌មានគណនី ABA Bank
                </button>
              </li>
              {onOpenTrackOrder && (
                <li>
                  <button
                    type="button"
                    onClick={onOpenTrackOrder}
                    className="text-[#E6D5B8] hover:text-white font-semibold transition text-left"
                  >
                    តាមដានទំនិញ Pre-Order
                  </button>
                </li>
              )}
              {onOpenOrderHistory && (
                <li>
                  <button
                    type="button"
                    onClick={onOpenOrderHistory}
                    className="hover:text-white transition text-left"
                  >
                    ប្រវត្តិបញ្ជាទិញ
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Contact & Banking (3 cols) */}
          <div className="md:col-span-3 space-y-3">
            <p className="font-ui text-[11px] font-bold uppercase tracking-[0.16em] text-[#E6D5B8]">
              ទំនាក់ទំនង &amp; គណនីទូទាត់
            </p>
            <div className="space-y-2.5 text-xs text-stone-400">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Telegram: </span>
                <a
                  href={STORE_INFO.telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline font-semibold font-ui"
                >
                  @{STORE_INFO.telegramHandle}
                </a>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                <a href={`tel:${STORE_INFO.phone1Raw}`} className="text-white hover:underline font-ui">
                  {STORE_INFO.phone1}
                </a>
                <span>/</span>
                <a href={`tel:${STORE_INFO.phone2Raw}`} className="text-white hover:underline font-ui">
                  {STORE_INFO.phone2}
                </a>
              </div>
              <div className="flex items-start gap-2">
                <CreditCard className="w-4 h-4 text-[#00a4e4] shrink-0 mt-0.5" />
                <span className="text-white font-mono text-[11px]">
                  ABA: {STORE_INFO.usdAccount} (USD) / {STORE_INFO.khrAccount} (KHR)
                </span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#C9A45C] shrink-0 mt-0.5" />
                <span>{STORE_INFO.deliveryKh}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom copyright */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between text-[11px] text-stone-500 gap-3 font-ui">
          <p>© 2026 {STORE_INFO.name}. All Rights Reserved ({STORE_INFO.ownerName}).</p>
          <div className="flex items-center gap-3 flex-wrap justify-center">
            <span>Pre-Order China (7–14 Days)</span>
            <span>·</span>
            <span>ABA KHQR Verified</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
