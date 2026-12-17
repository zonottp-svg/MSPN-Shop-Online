import React, { useState, useRef, useEffect } from 'react';
import { ShoppingBag, Send, Truck, Menu, X, CreditCard } from 'lucide-react';
import { STORE_INFO } from '../data/products';

interface CategoryTab {
  id: string;
  labelKh: string;
}

interface NavbarProps {
  cartCount: number;
  onOpenCart: () => void;
  onSelectCategory: (category: string) => void;
  activeCategory: string;
  categories?: CategoryTab[];
  onOpenAbaModal: () => void;
  onOpenTrackOrder: () => void;
  bannerText?: string;
  storeName?: string;
}

export const Navbar: React.FC<NavbarProps> = ({
  cartCount,
  onOpenCart,
  onSelectCategory,
  activeCategory,
  categories,
  onOpenAbaModal,
  onOpenTrackOrder,
  bannerText,
  storeName,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const [headerHeight, setHeaderHeight] = useState(86);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const updateHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setHeaderHeight(Math.round(h));
    };
    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  const navCategories: CategoryTab[] =
    categories && categories.length > 0
      ? categories.slice(0, 6)
      : [
          { id: 'all', labelKh: 'ទាំងអស់' },
          { id: 'clothing', labelKh: 'ខោអាវ' },
          { id: 'shoes', labelKh: 'ស្បែកជើង' },
          { id: 'belts', labelKh: 'ខ្សែក្រវ៉ាត់' },
          { id: 'watch', labelKh: 'នាឡិកា' },
        ];

  const handleCategoryClick = (id: string) => {
    setMobileMenuOpen(false);
    onSelectCategory(id);
  };

  return (
    <>
      <header
        ref={headerRef}
        className="fixed top-0 inset-x-0 z-40 w-full bg-[#FAF9F6]/95 backdrop-blur-md border-b border-stone-200/80"
      >
        {/* Slim Obsidian Pre-Order Announcement Strip */}
        <div className="bg-[#111113] text-[#E6D5B8] text-[10px] sm:text-xs py-1.5 px-3 text-center font-medium tracking-wide truncate">
          {bannerText ||
            'PRE-ORDER នាំចូលផ្ទាល់ពីចិន · រង់ចាំ ៧-១៤ ថ្ងៃ · ទូទាត់ ABA KHQR · ដឹកជូន ២៥ ខេត្ត-ក្រុង'}
        </div>

        {/* Responsive Header Bar (<1024px: Hamburger, Small Logo, Telegram Icon, Cart + Badge only) */}
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 min-w-0">
          {/* Left: Hamburger (<xl) + Brand Wordmark */}
          <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-initial">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="xl:hidden inline-flex items-center justify-center w-9 h-9 text-[#111113] bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-xl transition shrink-0"
              aria-label="បើកម៉ឺនុយ"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>

            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                handleCategoryClick('all');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex flex-col leading-none min-w-0 shrink group"
            >
              <span className="font-editorial text-[15px] sm:text-lg lg:text-xl font-bold tracking-[0.03em] sm:tracking-[0.05em] text-[#111113] group-hover:text-[#8C6A2E] transition-colors truncate">
                {storeName || STORE_INFO.name}
              </span>
              <span className="hidden sm:block font-ui text-[9px] uppercase tracking-[0.24em] text-stone-400 mt-0.5 truncate">
                China Direct Atelier
              </span>
            </a>
          </div>

          {/* Center: Wide Desktop Inline Navigation (xl+ only to keep 1024px-1279px clean and roomy) */}
          <nav className="hidden xl:flex items-center gap-4 text-xs font-medium text-stone-600 min-w-0">
            {navCategories.map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => onSelectCategory(nav.id)}
                className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  activeCategory === nav.id
                    ? 'border-[#B8924A] text-[#111113] font-bold'
                    : 'border-transparent hover:text-[#111113]'
                }`}
              >
                {nav.labelKh}
              </button>
            ))}

            <button
              type="button"
              onClick={onOpenAbaModal}
              className="transition-colors whitespace-nowrap shrink-0 text-[#003756] hover:text-[#00253a] font-bold"
            >
              វិធីទូទាត់ ABA
            </button>
          </nav>

          {/* Right: Action Lockup */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Track Order Button (Shown inline on >=1024px; inside hamburger menu below 1024px) */}
            <button
              type="button"
              onClick={onOpenTrackOrder}
              className="hidden lg:inline-flex h-10 px-3 text-xs font-semibold text-[#111113] bg-stone-100 hover:bg-stone-200 border border-stone-200/80 rounded-xl items-center gap-1.5 transition whitespace-nowrap shrink-0"
              title="តាមដានទំនិញ"
              aria-label="តាមដានទំនិញ"
            >
              <Truck className="w-3.5 h-3.5 text-[#8C6A2E] shrink-0" />
              <span>តាមដានទំនិញ</span>
            </button>

            {/* Telegram Quick Link (Icon only <1024px; @handle shown at >=1024px) */}
            <a
              href={STORE_INFO.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 w-9 h-9 lg:w-auto lg:h-10 lg:px-3 text-xs font-ui font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200/80 rounded-xl transition whitespace-nowrap shrink-0"
              title={`Telegram @${STORE_INFO.telegramHandle}`}
              aria-label={`ឆាត Telegram @${STORE_INFO.telegramHandle}`}
            >
              <Send className="w-4 h-4 lg:w-3.5 lg:h-3.5 text-sky-600 shrink-0" />
              <span className="hidden lg:inline">@{STORE_INFO.telegramHandle}</span>
            </a>

            {/* Primary Cart Trigger with Badge (Always visible & tappable at every width) */}
            <button
              type="button"
              onClick={onOpenCart}
              data-testid="header-cart-button"
              className="relative inline-flex items-center justify-center gap-1.5 h-9 lg:h-10 px-2.5 sm:px-3.5 text-xs font-semibold text-white bg-[#111113] hover:bg-neutral-800 rounded-xl shadow-xs transition active:scale-95 whitespace-nowrap shrink-0"
              aria-label="បើកកន្ត្រកទំនិញ"
            >
              <ShoppingBag className="w-4 h-4 text-[#E6D5B8] shrink-0" />
              <span className="hidden sm:inline">កន្ត្រក</span>
              {cartCount > 0 && (
                <span className="bg-[#C9A45C] text-[#111113] text-[10px] font-ui font-extrabold min-w-[18px] h-[18px] px-1 rounded-full tabular-nums inline-flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Hamburger Navigation Drawer (<1280px: Categories + Tracking + ABA Payment) */}
        {mobileMenuOpen && (
          <div className="xl:hidden border-t border-stone-200 bg-[#FAF9F6] px-3 sm:px-6 py-3 animate-fade-in shadow-md">
            <div className="max-w-6xl mx-auto space-y-3">
              {/* Categories wrap cleanly */}
              <div className="flex flex-wrap items-center gap-1.5">
                {navCategories.map((nav) => (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => handleCategoryClick(nav.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                      activeCategory === nav.id
                        ? 'bg-[#111113] text-[#E6D5B8]'
                        : 'bg-white text-stone-700 border border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    {nav.labelKh}
                  </button>
                ))}
              </div>

              {/* Tracking & ABA links */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/70">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenTrackOrder();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-[#111113] bg-white border border-stone-200 hover:bg-stone-100 transition"
                >
                  <Truck className="w-3.5 h-3.5 text-[#8C6A2E]" />
                  <span>តាមដានទំនិញ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAbaModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-[#003756] bg-white border border-stone-200 hover:bg-stone-100 transition"
                >
                  <CreditCard className="w-3.5 h-3.5 text-[#00a4e4]" />
                  <span>វិធីទូទាត់ ABA</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Fixed Header Spacer */}
      <div style={{ height: `${headerHeight}px` }} aria-hidden="true" className="shrink-0" />
    </>
  );
};
