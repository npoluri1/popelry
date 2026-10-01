import Link from 'next/link';
import type { ComponentType } from 'react';

import type { CategorySeed } from '@/lib/categories';
import { BriefcaseIcon, CarIcon, CpuIcon, PaletteIcon, WrenchIcon } from './icons';

type IconComponent = ComponentType<{ className?: string; size?: number }>;

/**
 * Category presentation.
 *
 * Icon and tone are keyed by category key, because category keys are data
 * (Flyway V1) and a key with no presentation entry must still render — the
 * `DEFAULT` entry is what makes "add a category without a deploy" true on the
 * front end and not only in the database. A new category gets a neutral card
 * until someone gives it a colour, rather than a broken one.
 */
const CATEGORY_STYLE: Record<string, { tone: string; Icon: IconComponent }> = {
  AI_TECHNOLOGY: { tone: 'violet', Icon: CpuIcon },
  CAREER_EDUCATION: { tone: 'amber', Icon: BriefcaseIcon },
  HOME_SERVICES: { tone: 'teal', Icon: WrenchIcon },
  AUTO: { tone: 'rose', Icon: CarIcon },
  FASHION_INTERIOR: { tone: 'violet', Icon: PaletteIcon },
};

const DEFAULT_STYLE = { tone: 'violet', Icon: CpuIcon };

export function CategoryCard({
  category,
  locale,
}: {
  category: CategorySeed;
  locale: string;
}) {
  const style = CATEGORY_STYLE[category.key] ?? DEFAULT_STYLE;

  return (
    <Link className="cat-card" href={`/${locale}/categories/${category.key}`}>
      <span className={`cat-card__icon cat-card__icon--${style.tone}`} aria-hidden="true">
        <style.Icon size={22} />
      </span>
      <span className="cat-card__title">{category.title}</span>
    </Link>
  );
}
