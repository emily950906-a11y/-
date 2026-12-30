import { ArrowRight, Clock, Utensils } from 'lucide-react';
import type { PageId } from '../types';

interface HomeViewProps {
  onNavigate: (page: Exclude<PageId, 'home'>) => void;
}

interface FeatureCardConfig {
  id: Exclude<PageId, 'home'>;
  title: string;
  subtitle: string;
  buttonLabel: string;
  iconBg: string;
  iconColor: string;
  icon: 'utensils' | 'clock';
}

const FEATURE_CARDS: FeatureCardConfig[] = [
  {
    id: 'food',
    title: '今天吃什麼？',
    subtitle: '讓午餐選擇不再困難',
    buttonLabel: '開始選擇',
    iconBg: 'bg-[var(--color-sage-soft)]',
    iconColor: 'text-[var(--color-sage)]',
    icon: 'utensils',
  },
  {
    id: 'life',
    title: '我的生活管理',
    subtitle: '安排時間，養成喝水習慣',
    buttonLabel: '開始管理',
    iconBg: 'bg-[var(--color-eucalyptus-soft)]',
    iconColor: 'text-[var(--color-eucalyptus-ink)]',
    icon: 'clock',
  },
];

export function HomeView({ onNavigate }: HomeViewProps) {
  return (
    <div className="animate-page-enter flex flex-1 flex-col justify-between gap-12 sm:gap-16">
      <div className="flex flex-1 flex-col justify-center gap-9 sm:gap-12 pt-4 sm:pt-8">
        <section className="text-center">
          <h1
            className="text-[1.85rem] sm:text-[2.4rem] md:text-[2.65rem] font-bold leading-[1.28] tracking-[-0.015em] text-[var(--color-ink)]"
            style={{ textWrap: 'balance' }}
          >
            今天也要好好照顧自己！
          </h1>
        </section>

        <section
          aria-label="主要功能"
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-8"
        >
          {FEATURE_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.id)}
              className="group flex h-full w-full flex-col justify-between rounded-[28px] bg-[var(--color-surface)] p-7 sm:p-8 text-left card-soft-shadow transition-all duration-200 ease-out hover:-translate-y-1 hover:card-soft-shadow-hover active:translate-y-0 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-sage)] cursor-pointer"
            >
              <div className="flex flex-col items-start">
                <div
                  className={`mb-6 flex h-16 w-16 items-center justify-center rounded-[20px] ${card.iconBg} ${card.iconColor} transition-transform duration-200 ease-out group-hover:scale-105`}
                  aria-hidden="true"
                >
                  {card.icon === 'utensils' ? (
                    <Utensils className="h-8 w-8" strokeWidth={2} />
                  ) : (
                    <Clock className="h-8 w-8" strokeWidth={2} />
                  )}
                </div>

                <h2 className="text-[1.45rem] sm:text-[1.55rem] font-bold leading-snug tracking-[-0.01em] text-[var(--color-ink)]">
                  {card.title}
                </h2>
                <p className="mt-2.5 text-[1rem] leading-relaxed text-[var(--color-ink-muted)]">
                  {card.subtitle}
                </p>
              </div>

              <div className="mt-8 pt-1">
                <span className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-[var(--color-sage)] px-7 py-3 text-[0.98rem] font-semibold text-white whitespace-nowrap shrink-0 btn-soft-shadow transition-colors duration-150 group-hover:bg-[var(--color-sage-hover)] group-active:bg-[var(--color-sage-active)]">
                  <span>{card.buttonLabel}</span>
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-200 ease-out group-hover:translate-x-0.5"
                    strokeWidth={2.4}
                    aria-hidden="true"
                  />
                </span>
              </div>
            </button>
          ))}
        </section>
      </div>

      <footer className="pb-2 pt-4 text-center">
        <p className="text-[0.95rem] font-medium tracking-[0.02em] text-[var(--color-ink-muted)]">
          每天進步一點點，就是最好的自己。
        </p>
      </footer>
    </div>
  );
}
