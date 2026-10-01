import type { MarketCode } from './market';

/**
 * Build-time expert list.
 *
 * The authoritative list is the `experts` table, served by the backend at
 * `/v1/experts?available_now=true`, and every field here has a column behind it.
 * This file exists because that endpoint does not exist yet (expert profiles are
 * Stage 2) and the home page has to render something true rather than an empty
 * shell.
 *
 * Two rules, carried over from `categories.ts`:
 *   1. This is a seed, not the source of truth. When the endpoint lands, this
 *      file is deleted and the cards render from the response.
 *   2. Nothing here is invented to look good. The figures are the same
 *      illustrative ones the FSD uses, and the documentation says so.
 *
 * Skill keys come from the `skills` taxonomy seeded in Flyway V2, so they are
 * the same strings the matching engine will use. Labels are looked up in
 * `SKILL_LABELS`, never written into the component.
 */

export type ExpertSeed = {
  /** Opaque id. Public ids are UUIDs in production; this is a stable stand-in. */
  id: string;
  name: string;
  headline: string;
  /** Keys from the Flyway V2 skill taxonomy. */
  skills: readonly string[];
  /** BCP-47 language codes. */
  languages: readonly string[];
  rating: number;
  sessions: number;
  /** 0 to 1. Shown as a percentage. */
  repeatRate: number;
  availableNow: boolean;
  /** Counters that appear in the trust score breakdown. */
  trust: {
    identityVerified: boolean;
    qualificationVerified: boolean;
    responseRate: number;
  };
  /** Illustrative per-minute rate, in minor units, per market. */
  rates: Record<MarketCode, number>;
};

/** Skill key to display label. Keys are data; labels are presentation. */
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

/** Language code to display label. Same rule: the code is the data. */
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
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.96 },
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
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.94 },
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
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.92 },
    rates: { IN: 2600, SG: 60 },
  },
  {
    id: 'exp_rohan',
    name: 'Rohan Iyer',
    headline: 'Backend engineering and platform reliability',
    skills: ['java', 'devops'],
    languages: ['en', 'hi', 'kn'],
    rating: 4.7,
    sessions: 231,
    repeatRate: 0.52,
    availableNow: true,
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.89 },
    rates: { IN: 1800, SG: 48 },
  },
  {
    id: 'exp_ananya',
    name: 'Ananya Sharma',
    headline: 'Resume and portfolio review for senior roles',
    skills: ['resume_review', 'career_coaching'],
    languages: ['en', 'hi', 'bn'],
    rating: 4.8,
    sessions: 197,
    repeatRate: 0.61,
    availableNow: false,
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.91 },
    rates: { IN: 1200, SG: 40 },
  },
  {
    id: 'exp_karthik',
    name: 'Karthik Reddy',
    headline: 'Data engineering and analytics',
    skills: ['machine_learning', 'python'],
    languages: ['en', 'te', 'ta'],
    rating: 4.6,
    sessions: 154,
    repeatRate: 0.47,
    availableNow: true,
    trust: { identityVerified: true, qualificationVerified: true, responseRate: 0.87 },
    rates: { IN: 1600, SG: 46 },
  },
];

export function availableExperts(limit = 6): readonly ExpertSeed[] {
  // Available-first, then by rating. Paid placement is deliberately absent from
  // this ordering: promotion must never outrank availability or rating, and the
  // cheapest way to guarantee that is to not read a promotion field at all.
  return [...EXPERT_SEEDS]
    .sort((a, b) => {
      if (a.availableNow !== b.availableNow) return a.availableNow ? -1 : 1;
      return b.rating - a.rating;
    })
    .slice(0, limit);
}

export function skillLabel(key: string): string {
  return SKILL_LABELS[key] ?? key;
}

export function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code] ?? code;
}

/** Two letters for the avatar. Falls back to the id so a card is never blank. */
export function initialsFor(expert: ExpertSeed): string {
  const parts = expert.name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? expert.id[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}
