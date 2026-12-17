import React, { useState, useEffect } from 'react';
import { X, Truck, RefreshCw, FileText, ShieldCheck, Send, Phone, Clock, CreditCard, AlertCircle } from 'lucide-react';
import { DELIVERY_FEES, STORE_INFO, formatUsd, formatKhr } from '../data/products';

export type LegalPageKey = 'delivery' | 'refund' | 'terms' | 'privacy';

interface LegalInfoModalProps {
  isOpen: boolean;
  initialTab: LegalPageKey;
  onClose: () => void;
}

export const LegalInfoModal: React.FC<LegalInfoModalProps> = ({
  isOpen,
  initialTab,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LegalPageKey>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const tabs: { key: LegalPageKey; labelKh: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'delivery', labelKh: 'ការដឹកជញ្ជូន & តម្លៃ', Icon: Truck },
    { key: 'refund', labelKh: 'ប្តូរទំនិញ & សងប្រាក់', Icon: RefreshCw },
    { key: 'terms', labelKh: 'លក្ខខណ្ឌប្រើប្រាស់', Icon: FileText },
    { key: 'privacy', labelKh: 'ឯកជនភាព', Icon: ShieldCheck },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-xs transition-opacity animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col justify-between"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#111113] text-white flex items-center justify-between border-b border-stone-800 shrink-0">
          <div>
            <p className="font-ui text-[10px] uppercase tracking-[0.22em] text-[#C9A45C]">
              Store Policies &amp; Client Care
            </p>
            <h3 className="font-bold text-base leading-tight mt-0.5">
              គោលការណ៍ហាង និងព័ត៌មានដឹកជញ្ជូន — {STORE_INFO.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 flex items-center justify-center transition"
            aria-label="បិទ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-5 py-2.5 bg-stone-50 border-b border-stone-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {tabs.map(({ key, labelKh, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                activeTab === key
                  ? 'bg-[#111113] text-[#E6D5B8] shadow-xs'
                  : 'bg-white text-stone-600 border border-stone-200 hover:text-[#111113]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{labelKh}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 text-xs sm:text-[13px] text-stone-700 leading-relaxed">
          {activeTab === 'delivery' && (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-1.5">
                <p className="font-bold text-amber-950 flex items-center gap-1.5 text-sm">
                  <Clock className="w-4 h-4 text-amber-700" />
                  <span>រយៈពេលរង់ចាំទំនិញ Pre-Order ពីប្រទេសចិន៖ {STORE_INFO.waitDays}</span>
                </p>
                <p className="text-amber-900 text-xs">
                  ទំនិញនាំចូលផ្ទាល់ពីឃ្លាំងចិនមកដល់រាជធានីភ្នំពេញក្នុងរយៈពេល <strong>៧–១៤ ថ្ងៃ</strong> គិតចាប់ពីថ្ងៃបញ្ជាក់ការកក់ប្រាក់រួច។ ក្នុងករណីថ្ងៃឈប់សម្រាកធំៗ ឬអាកាសធាតុ ក្រុមការងារនឹងជូនដំណឹងជាមុន។
                </p>
              </div>

              {/* Delivery Fee Table */}
              <div>
                <h4 className="font-bold text-[#111113] text-sm mb-2.5 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-[#8C6A2E]" />
                  <span>តារាងថ្លៃដឹកជញ្ជូន (Phnom Penh &amp; Provinces)</span>
                </h4>
                <div className="overflow-x-auto rounded-2xl border border-stone-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#111113] text-[#E6D5B8]">
                        <th className="py-2.5 px-3.5 font-bold">តំបន់ទទួលទំនិញ</th>
                        <th className="py-2.5 px-3.5 font-bold">សេវាដឹកជញ្ជូន</th>
                        <th className="py-2.5 px-3.5 font-bold">រយៈពេលដឹកក្នុងស្រុក</th>
                        <th className="py-2.5 px-3.5 font-bold text-right">ថ្លៃដឹកជញ្ជូន</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 bg-white">
                      <tr>
                        <td className="py-3 px-3.5 font-bold text-[#111113]">
                          {DELIVERY_FEES.phnom_penh.labelKh}
                        </td>
                        <td className="py-3 px-3.5 text-stone-600">{DELIVERY_FEES.phnom_penh.carrierKh}</td>
                        <td className="py-3 px-3.5 text-stone-600">{DELIVERY_FEES.phnom_penh.etaKh}</td>
                        <td className="py-3 px-3.5 text-right font-extrabold text-[#111113] whitespace-nowrap">
                          {formatUsd(DELIVERY_FEES.phnom_penh.feeUsd)} ({formatKhr(DELIVERY_FEES.phnom_penh.feeUsd)})
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-3.5 font-bold text-[#111113]">
                          {DELIVERY_FEES.province.labelKh}
                        </td>
                        <td className="py-3 px-3.5 text-stone-600">{DELIVERY_FEES.province.carrierKh}</td>
                        <td className="py-3 px-3.5 text-stone-600">{DELIVERY_FEES.province.etaKh}</td>
                        <td className="py-3 px-3.5 text-right font-extrabold text-[#111113] whitespace-nowrap">
                          {formatUsd(DELIVERY_FEES.province.feeUsd)} ({formatKhr(DELIVERY_FEES.province.feeUsd)})
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2 text-xs">
                <p className="font-bold text-[#111113]">កំណត់សម្គាល់ការដឹកជញ្ជូន៖</p>
                <ul className="list-disc pl-5 space-y-1 text-stone-600">
                  <li>
                    តម្លៃដឹកជញ្ជូនខាងលើត្រូវបានបូកបញ្ចូលដោយស្វ័យប្រវត្តិនៅពេលបញ្ជាទិញលើវេបសាយ (Checkout)។
                  </li>
                  <li>
                    អតិថិជនអាចតាមដានស្ថានភាពទំនិញគ្រប់ពេលនៅលើប៊ូតុង <strong>«តាមដានទំនិញ»</strong> ដោយប្រើលេខទូរសព្ទ ឬលេខកូដបញ្ជាទិញ។
                  </li>
                  <li>
                    មុនពេលអ្នកដឹកជញ្ជូនចេញដំណើរ ក្រុមការងារនឹងខលឬផ្ញើសារជូនដំណឹងតាម Telegram ជាមុន។
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'refund' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-50/80 border border-rose-200 space-y-2">
                <h4 className="font-bold text-rose-900 text-sm flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                  <span>១. ករណីទំនិញអស់ស្តុកនៅប្រទេសចិន (Out of Stock)</span>
                </h4>
                <p className="text-xs text-rose-950 leading-relaxed">
                  ប្រសិនបើបន្ទាប់ពីអតិថិជនកក់ប្រាក់រួច រោងចក្រ ឬហាងដើមនៅប្រទេសចិនប្រកាសថាអស់ស្តុក ហាងយើងខ្ញុំនឹងជូនដំណឹងភ្លាមៗតាម Telegram / ទូរសព្ទ ហើយអតិថិជនមានសិទ្ធិជ្រើសរើស៖
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs text-rose-900">
                  <li>
                    <strong>សងប្រាក់កក់ ១០០% ត្រឡប់មកវិញភ្លាមៗ</strong> តាមគណនី ABA Bank ក្នុងរយៈពេល <strong>២៤ ម៉ោង</strong> ដោយគ្មានការកាត់ប្រាក់អ្វីទាំងអស់។
                  </li>
                  <li>
                    ឬជ្រើសរើស <strong>ប្តូរយកម៉ូដ/ពណ៌ផ្សេងទៀត</strong> ដែលមានតម្លៃស្មើគ្នា (ឬបន្ថែម/បន្ថយតាមតម្លៃជាក់ស្តែង)។
                  </li>
                </ul>
              </div>

              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2">
                <h4 className="font-bold text-[#111113] text-sm">
                  ២. លក្ខខណ្ឌប្តូរទំហំ (Size) និងពណ៌ (Color)
                </h4>
                <ul className="list-disc pl-5 space-y-1.5 text-xs text-stone-700">
                  <li>
                    <strong>កំហុសពីខាងហាង ឬខូចខាតពេលដឹកជញ្ជូន៖</strong> ប្រសិនបើទំនិញមកដល់ខុសទំហំ ខុសពណ៌ ខុសម៉ូដពីការបញ្ជាទិញ ឬមានស្នាមខូចខាត ហាងនឹងទទួលខុសត្រូវ <strong>ប្តូរជូនថ្មី ឬសងប្រាក់វិញ ១០០% ដោយឥតគិតថ្លៃដឹក</strong>។ (សូមថតវីដេអូពេលបើកកញ្ចប់ទំនិញក្នុងរយៈពេល ៤៨ ម៉ោងក្រោយទទួល)។
                  </li>
                  <li>
                    <strong>ករណីអតិថិជនជ្រើសរើសទំហំ/ពណ៌ខុសដោយខ្លួនឯង៖</strong> ដោយសារទំនិញជាប្រភេទ Pre-Order នាំចូលតាមការបញ្ជាទិញ មិនអាចប្តូរវិញបានទេ លើកលែងតែទំនិញនោះមានស្តុកទំហំដែលត្រូវប្តូរនៅភ្នំពេញ (អតិថិជនទទួលបន្ទុកថ្លៃដឹកជញ្ជូនទៅមក ហើយទំនិញត្រូវតែនៅថ្មី ១០០% មិនទាន់ពាក់ មិនទាន់បោកគក់ និងនៅមានស្លាកដើម)។
                  </li>
                  <li>
                    មុនពេលបញ្ជាទិញ អ្នកអាចឆាតសួរក្រុមការងារតាម Telegram <strong>@{STORE_INFO.telegramHandle}</strong> ដោយប្រាប់កម្ពស់ និងទម្ងន់ ដើម្បីឱ្យយើងជួយណែនាំទំហំឱ្យត្រឹមត្រូវបំផុត។
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5 text-xs">
                <h4 className="font-bold text-[#111113] text-sm flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#003756]" />
                  <span>លក្ខខណ្ឌការកុម្ម៉ង់ Pre-Order និងការកក់ប្រាក់ (៥០% ឬ ១០០%)</span>
                </h4>
                <ul className="list-disc pl-5 space-y-1.5 text-stone-700">
                  <li>
                    <strong>រយៈពេលរង់ចាំ៖</strong> ទំនិញទាំងអស់ក្នុងហាងជាទំនិញ Pre-Order នាំចូលពីប្រទេសចិន រង់ចាំប្រមាណ <strong>៧–១៤ ថ្ងៃ</strong>។
                  </li>
                  <li>
                    <strong>ជម្រើសទូទាត់ប្រាក់កក់៖</strong> អតិថិជនអាចជ្រើសរើស <strong>កក់ប្រាក់ ៥០%</strong> ជាមុន ឬ <strong>ទូទាត់ពេញ ១០០%</strong> តាមរយៈគណនី ABA Bank ផ្លូវការឈ្មោះ <strong>{STORE_INFO.ownerName}</strong> ({STORE_INFO.usdAccount} USD / {STORE_INFO.khrAccount} KHR)។
                  </li>
                  <li>
                    <strong>ទូទាត់ ៥០% នៅសល់៖</strong> ចំពោះអតិថិជនដែលកក់ ៥០% ប្រាក់នៅសល់ត្រូវទូទាត់នៅពេលទំនិញមកដល់ភ្នំពេញ មុនពេលហាងប្រគល់ជូនក្រុមហ៊ុនដឹកជញ្ជូន។
                  </li>
                  <li>
                    <strong>ការលុបចោលការបញ្ជាទិញ៖</strong> ក្រោយពេលហាងបានបញ្ជាទិញចេញពីចិនរួចហើយ អតិថិជនមិនអាចលុបចោលដើម្បីទាមទារប្រាក់កក់វិញបានទេ លើកលែងករណីទំនិញអស់ស្តុកនៅចិន ឬយឺតយ៉ាវហួស ២១ ថ្ងៃ។
                  </li>
                  <li>
                    <strong>តម្លៃ និងថ្លៃដឹកជញ្ជូន៖</strong> តម្លៃលើវេបសាយគិតជា USD (អត្រាប្តូរប្រាក់ ១$ = ៤,១០០ ៛) ហើយថ្លៃដឹកជញ្ជូនក្នុងស្រុកគឺ $1.50 (ភ្នំពេញ) និង $2.50 (តាមខេត្ត)។
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5 text-xs">
                <h4 className="font-bold text-[#111113] text-sm flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>គោលការណ៍ការពារព័ត៌មានឯកជនរបស់អតិថិជន</span>
                </h4>
                <ul className="list-disc pl-5 space-y-1.5 text-stone-700">
                  <li>
                    <strong>ព័ត៌មានដែលយើងប្រមូល៖</strong> ឈ្មោះអ្នកទទួល លេខទូរសព្ទ អាសយដ្ឋានដឹកជញ្ជូន គណនី Telegram (បើមាន) និងរូបភាពវិក្កយបត្រ ABA Slip។
                  </li>
                  <li>
                    <strong>គោលបំណងប្រើប្រាស់៖</strong> ព័ត៌មានទាំងនេះត្រូវបានប្រើប្រាស់សម្រាប់តែការផ្ទៀងផ្ទាត់ការបញ្ជាទិញ តាមដានទំនិញ និងការដឹកជញ្ជូនដល់ដៃអតិថិជនប៉ុណ្ណោះ។
                  </li>
                  <li>
                    <strong>ការរក្សាសុវត្ថិភាពទិន្នន័យ៖</strong> យើងមិនលក់ ឬចែករំលែកទិន្នន័យអតិថិជនទៅភាគីទី៣ឡើយ លើកលែងតែព័ត៌មានចាំបាច់សម្រាប់ក្រុមហ៊ុនដឹកជញ្ជូន (Grab / វីរៈប៊ុនថាំ / J&amp;T) ដើម្បីប្រគល់កញ្ចប់ទំនិញ។
                  </li>
                  <li>
                    <strong>សិទ្ធិស្នើសុំកែប្រែ ឬលុបទិន្នន័យ៖</strong> អតិថិជនអាចទាក់ទងមកកាន់ Telegram <strong>@{STORE_INFO.telegramHandle}</strong> ឬលេខទូរសព្ទហាងដើម្បីស្នើសុំលុបប្រវត្តិបញ្ជាទិញរបស់ខ្លួនបានគ្រប់ពេល។
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* Support footer inside modal */}
          <div className="pt-3 border-t border-stone-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-[11px] text-stone-500">
              ត្រូវការសាកសួរបន្ថែមមុនកុម្ម៉ង់? ទាក់ទងក្រុមការងារហាងដោយផ្ទាល់៖
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={STORE_INFO.telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0088cc] hover:bg-[#0077b5] text-white rounded-xl text-xs font-bold transition"
              >
                <Send className="w-3.5 h-3.5" />
                <span>@{STORE_INFO.telegramHandle}</span>
              </a>
              <a
                href={`tel:${STORE_INFO.phone1Raw}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-xl text-xs font-semibold transition"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-700" />
                <span>{STORE_INFO.phone1}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
