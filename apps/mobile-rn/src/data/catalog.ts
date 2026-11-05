/**
 * Seed catalog: categories and experts.
 *
 * The same seed as the web app (`apps/web/src/lib/categories.ts` and
 * `lib/experts.ts`) and the same rows as Flyway V1/V2, because a client that
 * shows a different catalog from the web is a client that will report a bug
 * against the wrong thing.
 *
 * This is a seed, not a source of truth. `/v1/categories` and
 * `/v1/experts?available_now=true` replace both when those endpoints land in
 * Stage 2, and the profiles are illustrative until then.
 */

export type CategorySeed = {
  key: string;
  title: string;
  /** Icon glyph. A real build ships an icon font or SVG sprite. */
  glyph: string;
  tone: 'violet' | 'amber' | 'teal' | 'rose';
};

export type ExpertSeed = {
  id: string;
  name: string;
  headline: string;
  skills: readonly string[];
  languages: readonly string[];
  rating: number;
  sessions: number;
  repeatRate: number;
  availableNow: boolean;
  identityVerified: boolean;
  responseRate: number;
  /** Illustrative per-minute rate in integer minor units, per market. */
  rates: Record<'IN' | 'SG', number>;
};

export const CATEGORY_SEEDS: readonly CategorySeed[] = [
  { key: 'AI_TECHNOLOGY', title: 'AI & Technology', glyph: '◈', tone: 'violet' },
  { key: 'CAREER_EDUCATION', title: 'Career & Education', glyph: '✦', tone: 'amber' },
  { key: 'HOME_SERVICES', title: 'Home Services', glyph: '⚒', tone: 'teal' },
  { key: 'AUTO', title: 'Auto', glyph: '⛭', tone: 'rose' },
  { key: 'FASHION_INTERIOR', title: 'Fashion & Interior', glyph: '❖', tone: 'violet' },
];

/** Skill key to display label. The key is data; the label is presentation. */
export const SKILL_LABELS: Record<string, string> = {
  python: 'Python',
  java: 'Java',
  machine_learning: 'Machine learning',
  llm_agents: 'LLM agents',
  cloud_aws: 'AWS',
  devops: 'DevOps',
  cybersecurity: 'Cybersecurity',
  career_coaching: 'Career coaching',
  resume_review: 'Resume review',
  interview_prep: 'Interview prep',
};

/**
 * Language code to display label, the same ten rows as the `languages` table.
 * Exported so surfaces like the hero can count what the platform actually
 * offers instead of hard-coding a number that drifts the moment a language is
 * added — which is exactly how a shipped "10" stopped being true.
 */
export const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  kn: 'Kannada',
  ml: 'Malayalam',
  bn: 'Bengali',
  mr: 'Marathi',
  zh: 'Chinese',
  ms: 'Malay',
};

export const EXPERT_SEEDS: readonly ExpertSeed[] = [
  {
    id: 'exp_aarav',
    name: 'Aarav Menon',
    headline: 'Applied AI and LLM systems',
    skills: ['python', 'machine_learning', 'llm_agents'],
    languages: ['en', 'hi', 'ml'],
    rating: 4.9,
    sessions: 412,
    repeatRate: 0.71,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.96,
    rates: { IN: 2000, SG: 50 },
  },
  {
    id: 'exp_priya',
    name: 'Priya Raghavan',
    headline: 'Career strategy and interview preparation',
    skills: ['career_coaching', 'interview_prep'],
    languages: ['en', 'hi', 'te'],
    rating: 4.8,
    sessions: 358,
    repeatRate: 0.64,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.94,
    rates: { IN: 1400, SG: 45 },
  },
  {
    id: 'exp_weiling',
    name: 'Wei Ling Tan',
    headline: 'Cloud architecture and security',
    skills: ['cloud_aws', 'devops', 'cybersecurity'],
    languages: ['en', 'zh', 'ms'],
    rating: 4.9,
    sessions: 289,
    repeatRate: 0.58,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.92,
    rates: { IN: 2600, SG: 60 },
  },
  {
    id: 'exp_rohan',
    name: 'Rohan Iyer',
    headline: 'Backend engineering and reliability',
    skills: ['java', 'devops'],
    languages: ['en', 'hi', 'kn'],
    rating: 4.7,
    sessions: 231,
    repeatRate: 0.52,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.89,
    rates: { IN: 1800, SG: 48 },
  },
  {
    id: 'exp_ananya',
    name: 'Ananya Sharma',
    headline: 'Resume and portfolio review',
    skills: ['resume_review', 'career_coaching'],
    languages: ['en', 'hi', 'bn'],
    rating: 4.8,
    sessions: 197,
    repeatRate: 0.61,
    availableNow: false,
    identityVerified: true,
    responseRate: 0.91,
    rates: { IN: 1200, SG: 40 },
  },
];

export function skillLabel(key: string): string {
  return SKILL_LABELS[key] ?? key;
}

export function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code] ?? code;
}

export function initialsFor(expert: ExpertSeed): string {
  const parts = expert.name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/** Formats a per-minute rate. Minor units are divided exactly once, here. */
export function formatRate(minorUnits: number, currency: 'INR' | 'SGD'): string {
  const major = minorUnits / 100;
  const symbol = currency === 'INR' ? '₹' : 'S$';
  return `${symbol}${Number.isInteger(major) ? major : major.toFixed(2)}`;
}
