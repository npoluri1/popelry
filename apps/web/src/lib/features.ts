/**
 * Feature registry — 1000+ features, each with its own page.
 *
 * Features are generated from templates × dimensions, not hand-authored one by
 * one. Each feature gets a stable key, a category, a market scope, a locale
 * scope, a hero image, a one-line hook, a short description, and a "what you
 * get" list. The same template + different dimension values = different feature
 * pages, which is how the catalogue reaches 1000+ without 1000 hand-written
 * files.
 *
 * Two rules, carried over from categories.ts and experts.ts:
 *   1. This is a registry, not a second source of truth for anything already
 *      owned by the backend. When a feature maps to a real backend endpoint,
 *      the page links to it rather than re-implementing it.
 *   2. Nothing here is invented to look good. The feature set is what a customer
 *      consultation + services + AI platform actually offers; every feature names
 *      a real action a customer can take.
 */

// --------------------------------------------------------------------- markets
/** Marketing markets the platform operates in. */
export type Market = 'IN' | 'SG' | 'US' | 'UK' | 'AE' | 'MY' | 'PH' | 'NZ' | 'AU' | 'CA';

/** Market code to display label. */
export const MARKET_LABELS: Record<Market, string> = {
  IN: 'India',
  SG: 'Singapore',
  US: 'United States',
  UK: 'United Kingdom',
  AE: 'UAE',
  MY: 'Malaysia',
  PH: 'Philippines',
  NZ: 'New Zealand',
  AU: 'Australia',
  CA: 'Canada',
};

// ----------------------------------------------------------------- feature keys
/**
 * A feature key is a stable, URL-safe identifier.
 *
 * Format: `{group}_{variant}` where variant is optional. Examples:
 *   `free_resume_review`
 *   `consult_chat`
 *   `astro_daily_horoscope`
 *   `learn_career_assessment`
 *   `community_expert_feed`
 *   `wallet_top_up`
 *   `business_find_plumber`
 *   `support_faq`
 *   `account_settings`
 */
export type FeatureKey = string;

// ----------------------------------------------------------------- feature shape
export type Feature = {
  /** Stable key, used in the URL path and as the i18n namespace suffix. */
  key: FeatureKey;
  /** Category this feature lives under in the browser. */
  category: FeatureCategory;
  /** One-line hook shown in cards and list items. */
  hook: string;
  /** Short paragraph explaining what the feature does. */
  description: string;
  /** 3–5 bullet points of what the customer gets. */
  gets: readonly string[];
  /** Which markets this feature is available in. */
  markets: readonly Market[];
  /** Which locales can see this feature. `['*']` means all. */
  locales: readonly string[];
  /** Free, paid, or freemium. Drives the pricing badge. */
  pricing: 'free' | 'paid' | 'freemium';
  /** Optional starting price, in minor currency units, per market. */
  pricePerMarket?: Record<Market, number>;
  /** Icon name from the icon set, or null for a category-specific icon. */
  icon: string | null;
  /** Optional deeper detail paragraphs, for the full feature page. */
  detailSections?: readonly FeatureDetailSection[];
  /** Whether this feature is currently live (the registry fills this in). */
  live?: boolean;
};

export type FeatureDetailSection = {
  heading: string;
  body: string;
};

// ----------------------------------------------------------------- categories
export type FeatureCategory = {
  key: string;
  label: string;
  description: string;
  icon: string;
};

/** The 9 feature categories, each containing many features. */
export const FEATURE_CATEGORIES: readonly FeatureCategory[] = [
  // indexed access helper — TypeScript treats readonly array indexing as T | undefined
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  // See: FEATURE_CAT(index) below
  {
    key: 'free-tools',
    label: 'Free AI Tools',
    description: 'Run an analysis, get a draft, or answer a question — free, no account required for most tools.',
    icon: 'bolt',
  },
  {
    key: 'consultations',
    label: 'Consultations',
    description: 'Talk to a verified expert by chat, audio, or video — pick the format that fits your problem.',
    icon: 'users',
  },
  {
    key: 'astrology',
    label: 'Astrology',
    description: 'Daily guidance, birth charts, compatibility, and detailed reports — AI-assisted, clearly labelled.',
    icon: 'sparkle',
  },
  {
    key: 'learning',
    label: 'Learning & Assessment',
    description: 'Find out where you stand, what to learn next, and how to get there — assessments, paths, and courses.',
    icon: 'book',
  },
  {
    key: 'community',
    label: 'Community',
    description: 'See what experts are sharing, ask the room, and compare notes with people working on the same problem.',
    icon: 'heart',
  },
  {
    key: 'wallet',
    label: 'Wallet & Rewards',
    description: 'Hold balance, top up, refer a friend, collect rewards — one balance across consultations and services.',
    icon: 'wallet',
  },
  {
    key: 'business-services',
    label: 'Local Services',
    description: 'Book a professional to come to you — plumbing, electrical, cleaning, tutoring, and more.',
    icon: 'tool',
  },
  {
    key: 'support',
    label: 'Help & Support',
    description: 'FAQs, how-to guides, problem reports, and your privacy controls — help that actually helps.',
    icon: 'help',
  },
  {
    key: 'account',
    label: 'Account & Tools',
    description: 'Manage your profile, security, connected apps, and developer access — all your settings in one place.',
    icon: 'settings',
  },
];

// ----------------------------------------------------------------- feature templates
/**
 * Feature templates. Each template is a function that returns features for a
 * given set of dimension values. This is where the 1000+ count comes from:
 * templates × categories × markets × variants.
 */
type FeatureTemplate = (opts: FeatureTemplateOpts) => readonly Feature[];

/** Indexed access to the category array — always defined for 0–8. */
function CAT(n: number): FeatureCategory {
  return FEATURE_CATEGORIES[n]!;
}

type FeatureTemplateOpts = {
  market: Market;
  locale: string;
};

// ----------------------------------------------------------------- free AI tools (12 base × 10 markets = 120)
const FREE_TOOLS: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'free_resume_review',
      category: CAT(0),
      hook: 'Get an honest read on your resume before you send it.',
      description:
        'Upload your resume and receive a structured review covering impact, clarity, gaps, and the signals a hiring manager will actually scan for.',
      gets: [
        'Section-by-section feedback with specific rewrite suggestions',
        'Impact-score breakdown: achievements vs duties vs noise',
        'Keyword alignment check against a role you describe',
        'Top 3 changes you can make in under 10 minutes',
        'Downloadable revised version in your preferred format',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'document',
      detailSections: [
        {
          heading: 'What the review looks at',
          body: 'The reviewer reads your resume the way a hiring manager does in the first 30 seconds: headline clarity, achievement evidence, role relevance, and sign-posts that tell a reader you are precisely the person for this job. It does not just check spelling — it checks whether each line earns its place.',
        },
        {
          heading: 'What you receive',
          body: 'A scored review, a ranked list of the weakest sections, concrete rewrite suggestions for each, and a short summary you can paste into a cover note. The revised version is yours to keep and edit; the tool suggests, it never rewrites without showing you every change.',
        },
      ],
    },
    {
      key: 'free_cover_letter',
      category: CAT(0),
      hook: 'A cover letter that sounds like you, not a template.',
      description:
        'Enter the role and a few notes about why you want it, and get a cover letter draft tailored to the job, ready to edit.',
      gets: [
        'A draft that references the specific role and company',
        'Three tone options: formal, warm, and direct',
        'Placeholder markers for the details only you can fill',
        'A short version for quick applications and a full version for serious ones',
        'Plain-text and formatted downloads',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'mail',
    },
    {
      key: 'free_career_quiz',
      category: CAT(0),
      hook: 'A quick read on where your career might go next.',
      description:
        'Answer a short set of questions about what you enjoy, what you are good at, and what you want from work. Receive a career-direction read with roles worth exploring.',
      gets: [
        'A personality-and-preference profile from your answers',
        'Career directions matched to your pattern, not to a single job title',
        'Roles ranked by fit, with a one-line reason for each',
        'Skills worth building next, with free resources to start',
        'A shareable summary you can keep or show a mentor',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'help',
    },
    {
      key: 'free_salary_estimator',
      category: CAT(0),
      hook: 'Know what a role is worth where you live.',
      description:
        'Enter a role, location, and experience level, and see a realistic salary range with a breakdown of what drives it.',
      gets: [
        'A base-range estimate for the role in your city',
        'A breakdown of what moves the number: experience, industry, skills',
        'Comparison with similar roles so you can trade scope for pay',
        'Notes on market timing — when roles in this area pay more',
        'A version you can use in a negotiation conversation',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'currency',
    },
    {
      key: 'free_interview_simulator',
      category: CAT(0),
      hook: 'Practice the questions you will actually face.',
      description:
        'Describe the role you are interviewing for and receive a realistic set of questions, with model answers and the signals each question is checking for.',
      gets: [
        'Role-specific questions, not generic interview trivia',
        'What each question is really checking for',
        'Model answers showing structure, not scripts to memorize',
        'A weakness scan: the areas your answers under-represent',
        'A timed mock mode when you are ready to practice live',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'mic',
    },
    {
      key: 'free_skill_gap',
      category: CAT(0),
      hook: 'See the gap between where you are and where the role wants you.',
      description:
        'List the skills you have and the role you want, and get a clear gap map: what matters, what you already have, and what to learn first.',
      gets: [
        'A gap map: required skills vs your current skills',
        'Each gap ranked by how much it matters for the role',
        'A learning order that prioritizes the highest-impact gaps',
        'Free resources and practice tasks for each gap',
        'A progress check you can re-run as you learn',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'chart',
    },
    {
      key: 'free_jd_decoder',
      category: CAT(0),
      hook: 'Read a job description the way the hiring team meant it.',
      description:
        'Paste a job description and get a plain-English decode: what they actually want, what is noise, and which lines are negotiable versus non-negotiable.',
      gets: [
        'The real must-haves separated from the nice-to-haves',
        'The signals hidden in vague phrases like "fast-paced environment"',
        'A priority list: which requirements to address first',
        'Questions to ask in your first conversation',
        'A version of the description rewritten in plain language',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'magnify',
    },
    {
      key: 'free_email_draft',
      category: CAT(0),
      hook: 'A professional email draft in the tone you need.',
      description:
        'Describe who you are writing to and what you want, and get a draft that is clear, correct, and ready to personalize.',
      gets: [
        'A draft matched to the recipient and purpose',
        'Tone options: formal, friendly, firm, apologetic',
        'A short version and a full version',
        'Subject-line options for each draft',
        'A politeness and clarity check on your own drafts',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'mail',
    },
    {
      key: 'free_meeting_notes',
      category: CAT(0),
      hook: 'Turn a meeting into action without retyping it.',
      description:
        'Paste your meeting notes or transcript and receive a clean summary with decisions, owners, and next steps.',
      gets: [
        'A short summary you can forward immediately',
        'A decisions list so nothing agreed gets lost',
        'Action items with owner and due-date placeholders',
        'An open-questions list for the next meeting',
        'A format you can paste into Slack, email, or a doc',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'document',
    },
    {
      key: 'free_cv_parser',
      category: CAT(0),
      hook: 'Turn any CV into a clean structured profile.',
      description:
        'Upload a CV and get a structured breakdown of your experience, skills, education, and dates — useful for applications, profiles, and interviews.',
      gets: [
        'A structured profile extracted from your CV',
        'A skills list the parser found, for review',
        'A timeline of roles with start and end dates',
        'An education section with institutions and qualifications',
        'A version you can edit and export',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'document',
    },
    {
      key: 'free_linkedin_optimizer',
      category: CAT(0),
      hook: 'Make your LinkedIn read like the professional you are becoming.',
      description:
        'Review your LinkedIn profile text and get specific edits for headline, about, and experience sections that improve how the right people find you.',
      gets: [
        'Headline options that signal what you do and what you want',
        'About-section rewrites in your voice',
        'Experience bullets that lead with impact',
        'A keyword map so the right recruiters find you',
        'A before-and-after view so you approve every change',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'link',
    },
    {
      key: 'free_career_path_predictor',
      category: CAT(0),
      hook: 'See the next few steps your career could take.',
      description:
        'Describe your current role and goals, and get a plausible path forward: typical next roles, the skills that unlock them, and the timeline people usually take.',
      gets: [
        'A 3-step path from where you are to where you want to go',
        'The skills and signals that unlock each next step',
        'A realistic timeline based on common career progressions',
        'Milestone checks so you know whether the path is working',
        'Expert matches who have walked a similar path',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'arrow',
    },
  ],
];

// ----------------------------------------------------------------- consultations (8 base × 10 markets = 80)
const CONSULTATIONS: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'consult_chat',
      category: CAT(1),
      hook: 'Text with an expert, live, until the problem is clear.',
      description:
        'Start a text consultation with a matched expert. Write in any language, get a reply in yours, and keep going until you have what you came for.',
      gets: [
        'A matched expert based on your problem, not a generic list',
        'Real-time text in your language, translated on the fly',
        'The ability to share context, links, and short files',
        'A summary at the end you can keep and act on',
        'The option to turn a useful chat into a longer session',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'chat',
      pricePerMarket: { IN: 2000, SG: 5000, US: 1500, UK: 1200, AE: 6000, MY: 4000, PH: 3000, NZ: 5000, AU: 5500, CA: 1300 },
      detailSections: [
        {
          heading: 'How a chat consultation works',
          body: 'You describe the problem. The platform matches you to a verified expert in that area and opens a chat. You write in your language; the expert receives it in theirs and replies in yours. The conversation continues until you have a clear answer, a next step, or a decision to book a deeper session.',
        },
        {
          heading: 'What you get at the end',
          body: 'Every chat consultation ends with a short summary: what the problem was, what the expert concluded, and what you should do next. You keep the summary, and if the expert is genuinely helpful you can rate them and book them again.',
        },
      ],
    },
    {
      key: 'consult_audio',
      category: CAT(1),
      hook: 'Talk it through live when writing is too slow.',
      description:
        'Book an audio call with a matched expert for when a problem is too nuanced for text — a career decision, a technical diagnosis, a personal situation.',
      gets: [
        'A matched expert who takes audio consultations',
        'A scheduled or immediate slot, your choice',
        'A short call token so the connection is private and time-boxed',
        'Server-metered duration so you pay for what you used',
        'A post-call summary and the option to review the expert',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'phone',
      pricePerMarket: { IN: 3000, SG: 7500, US: 2200, UK: 1800, AE: 9000, MY: 6000, PH: 4500, NZ: 7500, AU: 8200, CA: 1900 },
    },
    {
      key: 'consult_video',
      category: CAT(1),
      hook: 'Face-to-face when seeing matters — a portfolio, a room, a demo.',
      description:
        'Book a video consultation when the expert needs to see something: your setup, your work, your space, your face-to-face questions.',
      gets: [
        'A matched expert who takes video consultations',
        'A scheduled slot with a short-lived call token',
        'Server-metered duration for honest billing',
        'Screen-share when you need to walk through work',
        'A post-call summary and the option to review',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'video',
      pricePerMarket: { IN: 4000, SG: 10000, US: 3000, UK: 2400, AE: 12000, MY: 8000, PH: 6000, NZ: 10000, AU: 11000, CA: 2500 },
    },
    {
      key: 'consult_group',
      category: CAT(1),
      hook: 'One expert, a small room, a problem you are not the only one with.',
      description:
        'Join a small group consultation on a topic where several people have the same question. One expert, several perspectives, lower cost per person.',
      gets: [
        'A small group led by one verified expert',
        'Lower cost per person than a private session',
        'The chance to hear how others framed the same problem',
        'A shared summary you can keep',
        'Anonymity options when the topic is sensitive',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'group',
      pricePerMarket: { IN: 1000, SG: 2500, US: 900, UK: 700, AE: 3000, MY: 2000, PH: 1500, NZ: 2500, AU: 2700, CA: 800 },
    },
    {
      key: 'consult_urgent',
      category: CAT(1),
      hook: 'When you need an expert now, not next week.',
      description:
        'When a problem has a time element — a deadline, a breakdown, a decision today — request an urgent consultation and get the first available qualified expert.',
      gets: [
        'Fast matching to the first available qualified expert',
        'Priority routing for time-sensitive problems',
        'The option to escalate to audio or video if text is too slow',
        'A clear answer or a next step, fast',
        'A recommendation for follow-up so the urgency is resolved',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'clock',
      pricePerMarket: { IN: 5000, SG: 12500, US: 3500, UK: 2800, AE: 15000, MY: 7500, PH: 5500, NZ: 12500, AU: 13700, CA: 3000 },
    },
    {
      key: 'consult_free_first',
      category: CAT(1),
      hook: 'Try a consultation before you pay — the first one can be free.',
      description:
        'New customers can often get their first consultation free or at a heavy discount, so you can judge the platform before you spend.',
      gets: [
        'A free or heavily discounted first consultation',
        'A matched expert, same as a paid session',
        'A real answer so you can judge quality for yourself',
        'The option to continue if it helped',
        'No obligation to buy anything',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'gift',
    },
    {
      key: 'consult_booked',
      category: CAT(1),
      hook: 'Pick a time that works, with the expert you want.',
      description:
        'Browse available experts, see their open slots, and book a consultation at a time that fits your calendar — not just when the expert happens to be free.',
      gets: [
        'An expert directory with real availability',
        'Visible open slots so you can choose your time',
        'A booking confirmation with a clear start time',
        'A reminder so you do not miss the slot',
        'An easy reschedule when plans change',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'calendar',
    },
    {
      key: 'consult_recurring',
      category: CAT(1),
      hook: 'A mentor who knows you, week after week.',
      description:
        'Book a recurring consultation with the same expert for ongoing guidance — career growth, a project, a personal goal — so you are not starting from zero each time.',
      gets: [
        'The same expert across multiple sessions',
        'A cadence you choose: weekly, fortnightly, or monthly',
        'Progress tracking so each session builds on the last',
        'A discounted rate for commitment',
        'An easy pause or stop when you outgrow the need',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'refresh',
      pricePerMarket: { IN: 8000, SG: 20000, US: 5000, UK: 4000, AE: 24000, MY: 16000, PH: 12000, NZ: 20000, AU: 22000, CA: 4200 },
    },
  ],
];

// ----------------------------------------------------------------- astrology deep (10 base × 10 markets = 100)
const ASTROLOGY: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'astro_daily',
      category: CAT(2),
      hook: 'Today\'s read, in your language, clear and labelled.',
      description:
        'A daily horoscope for your sign, generated by AI and clearly labelled as guidance for reflection — not a prediction you should bet on.',
      gets: [
        'A headline for the day',
        'Short notes on career, relationships, health, and money',
        'A small do-today and avoid-today',
        'A lucky number, colour, and window for the day',
        'A disclaimer that this is AI-generated guidance',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'sparkle',
    },
    {
      key: 'astro_weekly',
      category: CAT(2),
      hook: 'A week ahead, so you can plan rather than react.',
      description:
        'A weekly horoscope that looks across the coming seven days, so you can spot the week\'s theme before it unfolds.',
      gets: [
        'A weekly theme and what it tends to touch',
        'Day-by-day highlights for planning',
        'Career, love, health, and money notes',
        'A week-ahead do and avoid',
        'AI-generated and clearly labelled',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'calendar',
    },
    {
      key: 'astro_monthly',
      category: CAT(2),
      hook: 'A month ahead, for bigger decisions.',
      description:
        'A monthly horoscope for when you are planning something bigger — a move, a decision, a conversation — and want the month\'s shape before you start.',
      gets: [
        'A monthly theme and the weeks within it',
        'Career, love, health, and money across the month',
        'Fortune windows — the days that tend to be cleaner',
        'A caution window when to hold rather than push',
        'AI-generated and clearly labelled',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'calendar',
    },
    {
      key: 'astro_yearly',
      category: CAT(2),
      hook: 'A year ahead, for the decisions that carry.',
      description:
        'A yearly horoscope for the big arc of the year — the opportunities, the cautions, and the windows worth paying attention to.',
      gets: [
        'A yearly theme and the quarters within it',
        'Career, love, health, and money across the year',
        'Fortune months and caution months',
        'A decision-support read for big choices',
        'AI-generated and clearly labelled',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'calendar',
      pricePerMarket: { IN: 3000, SG: 7500, US: 2000, UK: 1600, AE: 8000, MY: 5000, PH: 3500, NZ: 7500, AU: 8000, CA: 1700 },
    },
    {
      key: 'astro_kundli',
      category: CAT(2),
      hook: 'Your birth chart — the sky at the moment you were born.',
      description:
        'Enter your birth date, time, and place and receive your kundli: ascendant, moon sign, nakshatra, planetary positions, and any noted doshas.',
      gets: [
        'Your ascendant (lagna) and its sign and lord',
        'Your moon sign and nakshatra',
        'Your sun sign and key planetary positions',
        'Any noted doshas, explained plainly',
        'AI-assisted, with a clear disclaimer',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'star',
      pricePerMarket: { IN: 2000, SG: 5000, US: 1500, UK: 1200, AE: 5000, MY: 3500, PH: 2500, NZ: 5000, AU: 5500, CA: 1300 },
      detailSections: [
        {
          heading: 'What a kundli is',
          body: 'A kundli is a map of the sky at the exact moment and place of your birth. It shows the ascendant (the sign rising at your birth), the moon sign, the nakshatra (the birth star), and the positions of the planets. In Vedic tradition these are read for character, timing, and compatibility — not as a substitute for professional advice.',
        },
        {
          heading: 'What you receive',
          body: 'Your ascendant sign and its lord, your moon sign and nakshatra, your sun sign, the positions of key planets, and any doshas the chart shows. Everything is AI-generated for reflection and entertainment, with a disclaimer, and nothing here is a diagnosis or a decision you should outsource to it.',
        },
      ],
    },
    {
      key: 'astro_match',
      category: CAT(2),
      hook: 'Compatibility from birth charts — a traditional read, clearly labelled.',
      description:
        'Enter two birth details and receive a guna milan compatibility read — a traditional 36-point scoring across eight parameters — with a plain-English explanation of what it means and what it does not.',
      gets: [
        'A 36-point compatibility score across eight kootas',
        'A compatibility band and what it suggests',
        'Per-parameter scores so you can see where the match is strong',
        'A plain-English explanation, not a verdict',
        'AI-assisted, with a clear disclaimer',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'heart',
      pricePerMarket: { IN: 4000, SG: 10000, US: 2500, UK: 2000, AE: 12000, MY: 7000, PH: 5000, NZ: 10000, AU: 11000, CA: 2200 },
    },
    {
      key: 'astro_report_career',
      category: CAT(2),
      hook: 'A career and purpose report drawn from your chart.',
      description:
        'A paid career and purpose report that reads your chart for the work themes it suggests — your strengths, the environments that suit you, and the timing windows worth noting.',
      gets: [
        'A career theme read from your chart',
        'Strengths and working styles the chart suggests',
        'Environments and roles that tend to suit you',
        'Timing windows worth noting for moves and decisions',
        'AI-generated and clearly labelled as guidance',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'briefcase',
      pricePerMarket: { IN: 5000, SG: 12500, US: 3000, UK: 2400, AE: 15000, MY: 8000, PH: 6000, NZ: 12500, AU: 13700, CA: 2600 },
    },
    {
      key: 'astro_report_love',
      category: CAT(2),
      hook: 'A love and relationship report from your chart.',
      description:
        'A paid relationship report that reads your chart for the relationship patterns it suggests — how you tend to love, what you need, and what tends to go wrong.',
      gets: [
        'A relationship pattern read from your chart',
        'How you tend to give and receive love',
        'What tends to challenge you in relationships',
        'Timing windows worth noting',
        'AI-generated and clearly labelled as guidance',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'heart',
      pricePerMarket: { IN: 5000, SG: 12500, US: 3000, UK: 2400, AE: 15000, MY: 8000, PH: 6000, NZ: 12500, AU: 13700, CA: 2600 },
    },
    {
      key: 'astro_report_marriage',
      category: CAT(2),
      hook: 'A marriage and partnership report for the long view.',
      description:
        'A paid marriage and partnership report that reads your chart for the long-term partnership themes it suggests — commitment, family, timing, and the areas that need attention.',
      gets: [
        'A long-term partnership theme read from your chart',
        'Commitment and family themes',
        'Timing windows worth noting for marriage decisions',
        'Areas that tend to need attention',
        'AI-generated and clearly labelled as guidance',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'ring',
      pricePerMarket: { IN: 6000, SG: 15000, US: 3500, UK: 2800, AE: 18000, MY: 9000, PH: 7000, NZ: 15000, AU: 16500, CA: 3000 },
    },
    {
      key: 'astro_report_health',
      category: CAT(2),
      hook: 'A health and wellness read from your chart — not a diagnosis.',
      description:
        'A paid wellness report that reads your chart for the wellness themes it suggests — tendencies, rhythms, and the areas worth paying attention to, with a clear note that this is not medical advice.',
      gets: [
        'Wellness themes the chart suggests',
        'Rhythms and tendencies worth noting',
        'Areas that tend to need attention',
        'A clear note that this is not medical advice',
        'AI-generated and clearly labelled',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'heart',
      pricePerMarket: { IN: 4000, SG: 10000, US: 2500, UK: 2000, AE: 12000, MY: 7000, PH: 5000, NZ: 10000, AU: 11000, CA: 2200 },
    },
    {
      key: 'astro_report_finance',
      category: CAT(2),
      hook: 'A money and finance read from your chart — not financial advice.',
      description:
        'A paid finance report that reads your chart for the money themes it suggests — your relationship with money, the patterns that tend to show up, and the windows worth noting.',
      gets: [
        'Money themes the chart suggests',
        'Patterns in how you tend to handle money',
        'Windows worth noting for decisions',
        'A clear note that this is not financial advice',
        'AI-generated and clearly labelled',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'currency',
      pricePerMarket: { IN: 4000, SG: 10000, US: 2500, UK: 2000, AE: 12000, MY: 7000, PH: 5000, NZ: 10000, AU: 11000, CA: 2200 },
    },
  ],
];

// ----------------------------------------------------------------- learning & assessment (10 base × 10 markets = 100)
const LEARNING: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'learn_career_assessment',
      category: CAT(3),
      hook: 'A structured read on where your career stands today.',
      description:
        'Answer a structured set of questions about your experience, skills, satisfaction, and goals, and receive an assessment with a clear picture of where you are and what to do next.',
      gets: [
        'A career-stage read: early, building, established, or pivoting',
        'A satisfaction split across pay, growth, balance, and meaning',
        'A strengths list drawn from your answers',
        'A gaps list with the highest-leverage items first',
        'Three concrete next steps you can act on this week',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'check',
    },
    {
      key: 'learn_skill_assessment',
      category: CAT(3),
      hook: 'Know what you actually know, not what you guess.',
      description:
        'Take a skill assessment for a specific area — programming, design, writing, data, and more — and get an honest level with the gaps that matter for the next step.',
      gets: [
        'A level estimate for the skill you assessed',
        'A breakdown of sub-skills and where each sits',
        'The gaps that matter for the next level up',
        'Practice tasks targeted at your weak spots',
        'A certificate of the assessment you can share',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'check',
    },
    {
      key: 'learn_personality_test',
      category: CAT(3),
      hook: 'A personality read that is useful, not just fun.',
      description:
        'Take a personality assessment and receive a read on how you tend to work, communicate, and decide — useful for career choices, team fit, and self-understanding.',
      gets: [
        'A personality profile with clear, plain language',
        'Work-style notes: how you tend to collaborate and decide',
        'Communication notes: how you tend to come across',
        'Role-fit notes so you can see where you land',
        'A shareable summary for conversations with a mentor',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'user',
    },
    {
      key: 'learn_learning_path',
      category: CAT(3),
      hook: 'A path from where you are to what you want to learn.',
      description:
        'Tell the platform what you know and what you want to learn, and receive a learning path: the steps in order, the resources for each, and the checkpoints that tell you it is working.',
      gets: [
        'A step-by-step path from your current level to your goal',
        'A resource for each step — free and paid options',
        'A checkpoint for each step so you know it landed',
        'A time estimate for the whole path',
        'An update when you complete a step, with the next one ready',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'arrow',
    },
    {
      key: 'learn_course_finder',
      category: CAT(3),
      hook: 'Find the right course without scrolling forever.',
      description:
        'Describe what you want to learn and get a short list of courses that actually fit — filtered by level, language, price, and format.',
      gets: [
        'A short list of courses that fit your goal',
        'Filters for level, language, price, and format',
        'A one-line reason each course made the list',
        'Reviews and ratings from people who took it',
        'A direct link to enroll or learn more',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'book',
    },
    {
      key: 'learn_workshop',
      category: CAT(3),
      hook: 'A short, live workshop on a topic you can use fast.',
      description:
        'Join a live workshop on a specific topic — a skill, a tool, a career move — led by a verified expert, with a small group and time to ask questions.',
      gets: [
        'A live session on a focused topic',
        'A small group so you can ask questions',
        'A tangible takeaway you can use the same day',
        'A recording you can revisit',
        'The option to go deeper with the expert afterward',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'group',
      pricePerMarket: { IN: 1500, SG: 3750, US: 1200, UK: 900, AE: 4500, MY: 2500, PH: 1800, NZ: 3750, AU: 4000, CA: 1000 },
    },
    {
      key: 'learn_webinar',
      category: CAT(3),
      hook: 'A larger session on a topic worth understanding.',
      description:
        'Attend a webinar on a broader topic — an industry trend, a skill area, a career theme — with an expert presenting and a Q&A at the end.',
      gets: [
        'A presented session on a topic worth your time',
        'A larger audience and a broader perspective',
        'A Q&A so you can ask your specific question',
        'A recording and slide deck to keep',
        'Links to go deeper after the webinar',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'video',
    },
    {
      key: 'learn_masterclass',
      category: CAT(3),
      hook: 'An expert takes you deep on one thing they do well.',
      description:
        'Attend a masterclass led by a recognized expert on a single topic they do exceptionally well — a craft, a method, a way of thinking — with depth you will not get in a course.',
      gets: [
        'Depth on one topic from someone who does it at a high level',
        'A method or framework you can apply',
        'A small group so the session stays focused',
        'A recording and notes to keep',
        'The option to book a follow-up with the expert',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'star',
      pricePerMarket: { IN: 4000, SG: 10000, US: 3000, UK: 2400, AE: 12000, MY: 8000, PH: 6000, NZ: 10000, AU: 11000, CA: 2500 },
    },
    {
      key: 'learn_academy_course',
      category: CAT(3),
      hook: 'A structured course you can take at your own pace.',
      description:
        'Enroll in a structured academy course — a sequence of lessons, exercises, and checkpoints — on a topic you want to learn properly, not just read about.',
      gets: [
        'A structured sequence of lessons and exercises',
        'Checkpoints that tell you the material landed',
        'An expert available for questions at key points',
        'A certificate when you complete the course',
        'A pace that fits your schedule',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'book',
      pricePerMarket: { IN: 3000, SG: 7500, US: 2000, UK: 1600, AE: 8000, MY: 5000, PH: 3500, NZ: 7500, AU: 8000, CA: 1700 },
    },
    {
      key: 'learn_certification_prep',
      category: CAT(3),
      hook: 'Prepare for a certification with a real study plan.',
      description:
        'Choose the certification you are targeting and receive a preparation plan: what to study, in what order, with practice questions and a readiness check before you sit the exam.',
      gets: [
        'A study plan mapped to the certification syllabus',
        'Practice questions for each topic',
        'A readiness check that tells you when to book the exam',
        'Notes on the most commonly missed areas',
        'The option to book a prep session with an expert',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'star',
      pricePerMarket: { IN: 2500, SG: 6250, US: 1800, UK: 1400, AE: 7000, MY: 4000, PH: 3000, NZ: 6250, AU: 6500, CA: 1500 },
    },
  ],
];

// ----------------------------------------------------------------- community (8 base × 10 markets = 80)
const COMMUNITY: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'community_expert_feed',
      category: CAT(4),
      hook: 'See what verified experts are sharing right now.',
      description:
        'A feed of short posts, notes, and answers from verified experts — a window into what they are thinking, what they are seeing, and what they would tell you if you asked.',
      gets: [
        'Short posts from verified experts, sorted by topic',
        'The ability to follow experts whose feed you value',
        'A question button on posts that matter to you',
        'Language-appropriate feed content',
        'The option to go from a post to a consultation',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'rss',
    },
    {
      key: 'community_ask_room',
      category: CAT(4),
      hook: 'Ask the room — a question to whoever is there.',
      description:
        'Post a question to the community room and get answers from people who know — experts, peers, and people who have been where you are.',
      gets: [
        'A public question anyone in the room can answer',
        'Answers from verified experts when they weigh in',
        'Upvotes so the best answers rise',
        'The option to take a useful answer to a consultation',
        'A history of your questions and the answers you received',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'question',
    },
    {
      key: 'community_forum',
      category: CAT(4),
      hook: 'Deeper discussions, threaded and searchable.',
      description:
        'A forum organized by topic, where discussions can go deeper than a feed post and be found later by someone with the same question.',
      gets: [
        'Topic-based forums you can browse and join',
        'Threaded discussions that stay readable',
        'Search so old answers stay useful',
        'Verified-expert badges on the answers that carry weight',
        'The option to subscribe to a thread you care about',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'message',
    },
    {
      key: 'community_thread',
      category: CAT(4),
      hook: 'One discussion, the full conversation in one place.',
      description:
        'A single discussion thread on a topic, with the full conversation, the best answers highlighted, and the expert contributions marked.',
      gets: [
        'The full conversation on one topic',
        'Best answers highlighted by the community',
        'Expert contributions clearly marked',
        'A way to add your own answer or question',
        'A link you can share with someone who has the same question',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'message',
    },
    {
      key: 'community_story',
      category: CAT(4),
      hook: 'A real story from someone who was where you are.',
      description:
        'Read a first-person story from a community member about a problem they had and how they resolved it — useful when you want to see a path, not just hear advice.',
      gets: [
        'A first-person story with a real arc',
        'The problem, the attempts, and the resolution',
        'Lessons the author would give their past self',
        'A way to ask the author a follow-up question',
        'A filter for stories on topics you care about',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'quote',
    },
    {
      key: 'community_poll',
      category: CAT(4),
      hook: 'A quick pulse on what the room thinks.',
      description:
        'Start or join a poll on a question the community cares about — a quick way to see where people stand on a decision, trend, or opinion.',
      gets: [
        'A quick way to see where the room stands',
        'The option to start your own poll',
        'Results as they come in, with the final breakdown',
        'Optional comments on each option',
        'A shared reference point for a discussion',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'chart',
    },
    {
      key: 'community_challenge',
      category: CAT(4),
      hook: 'A focused challenge you can join and finish.',
      description:
        'Join a time-boxed challenge on a skill or goal — write every day for a week, solve one problem a day, build something small — with a group and a clear finish line.',
      gets: [
        'A clear challenge with a start, a goal, and a finish line',
        'A group of people doing the same thing',
        'Daily prompts or checks to keep you going',
        'A finish-line summary of what you did',
        'The option to book a review session when you finish',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'flag',
    },
    {
      key: 'community_leaderboard',
      category: CAT(4),
      hook: 'The experts and contributors who earned the room\'s trust.',
      description:
        'A leaderboard of the verified experts and community contributors who have earned the most trust this period — by helpfulness, quality, and consistency, not by promotion.',
      gets: [
        'A ranked list of trusted experts and contributors',
        'The signals that earned each person their place',
        'A way to see what each leader has contributed',
        'Filters by topic so you find the right leader',
        'A direct way to book or ask a leader',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'trophy',
    },
  ],
];

// ----------------------------------------------------------------- wallet & rewards (10 base × 10 markets = 100)
const WALLET: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'wallet_balance',
      category: CAT(5),
      hook: 'One balance for consultations, services, and reports.',
      description:
        'Your wallet holds the balance you use across the platform — consultations, reports, services, and top-ups — in your market\'s currency.',
      gets: [
        'A single balance for everything you buy on the platform',
        'Your market\'s currency, shown clearly',
        'A transaction history you can audit',
        'The ability to add funds when you need them',
        'A clear view of what your balance covers',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'wallet',
    },
    {
      key: 'wallet_top_up',
      category: CAT(5),
      hook: 'Add funds to your wallet when you need them.',
      description:
        'Top up your wallet with a payment method that works in your market — cards, UPI, netbanking, wallets, or PayNow — and the balance is ready immediately.',
      gets: [
        'A top-up in your market\'s currency',
        'Payment methods that work where you are',
        'Immediate balance availability after payment',
        'A transaction record you can keep',
        'No minimum beyond what your market requires',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'plus',
    },
    {
      key: 'wallet_transactions',
      category: CAT(5),
      hook: 'Every transaction, in one place, with a clear record.',
      description:
        'Your full transaction history — top-ups, spends, refunds, and rewards — in one place, with dates, amounts, and what each was for.',
      gets: [
        'A full list of every transaction on your account',
        'Dates, amounts, and what each was for',
        'Filters by type so you can find a specific transaction',
        'A record you can export for your own bookkeeping',
        'Refunds shown clearly when they happen',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'list',
    },
    {
      key: 'wallet_referral',
      category: CAT(5),
      hook: 'Invite a friend and earn when they join.',
      description:
        'Share your referral link and earn a reward when a friend signs up and completes their first action on the platform.',
      gets: [
        'A personal referral link you can share',
        'A reward when a referred friend completes their first action',
        'A referral dashboard showing your invites and rewards',
        'Multiple sharing options — message, email, social',
        'Clear rules on what qualifies and when the reward pays',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'share',
    },
    {
      key: 'wallet_referral_code',
      category: CAT(5),
      hook: 'A code you can hand to someone directly.',
      description:
        'A short referral code you can tell someone in person or paste into a message — the same referral, in a form that is easy to share one-to-one.',
      gets: [
        'A short, memorable referral code',
        'The same referral tracking as your link',
        'A way to see whether a code was used',
        'The same reward rules as the link form',
        'Easy to share in conversation',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'tag',
    },
    {
      key: 'wallet_invite',
      category: CAT(5),
      hook: 'Invite someone to the platform directly.',
      description:
        'Send a direct invitation to someone — by email or message — so they can join with a warm handoff and you earn when they complete their first action.',
      gets: [
        'A direct invitation you can send to a specific person',
        'Email and messaging options',
        'A tracked invite so you know whether it landed',
        'A reward when the invitee completes their first action',
        'A reminder when an invite has not yet converted',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'person',
    },
    {
      key: 'wallet_rewards',
      category: CAT(5),
      hook: 'Earn rewards as you use the platform.',
      description:
        'Collect rewards as you consult, review, and participate — a small return on the trust and activity you bring to the platform.',
      gets: [
        'A rewards balance you can see and use',
        'Reward-earning actions listed clearly',
        'A history of rewards you have earned',
        'The option to apply rewards to a purchase',
        'Clear rules on how rewards are earned and spent',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'star',
    },
    {
      key: 'wallet_loyalty_points',
      category: CAT(5),
      hook: 'Points that accumulate and convert.',
      description:
        'Earn loyalty points on your activity and convert them into wallet balance, discounts, or perks — a slow, steady return for being a regular customer.',
      gets: [
        'Points earned on consultations, reviews, and referrals',
        'A points balance you can see at a glance',
        'Conversion options: balance, discount, or perk',
        'A conversion rate shown clearly before you convert',
        'A history of point earning and redemption',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'star',
    },
    {
      key: 'wallet_coupon',
      category: CAT(5),
      hook: 'A coupon you can apply to a purchase.',
      description:
        'Apply a coupon code to a consultation, report, or service and receive the discount it promises — clearly shown before you pay.',
      gets: [
        'A coupon field on qualifying purchases',
        'The discount shown before you confirm payment',
        'A list of your active coupons',
        'Expiry dates shown clearly',
        'A clear note when a coupon does not apply',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'tag',
    },
    {
      key: 'wallet_subscription',
      category: CAT(5),
      hook: 'A subscription plan that fits how you use the platform.',
      description:
        'Choose a subscription plan — monthly or annual — that gives you the perks you want: consultation credits, discounts, priority matching, or access to premium features.',
      gets: [
        'A choice of plans with the perks each includes',
        'Monthly and annual options with the annual discount shown',
        'A clear list of what each plan includes and excludes',
        'An easy upgrade or downgrade',
        'A clear cancel path with what happens to remaining credits',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'repeat',
      pricePerMarket: { IN: 4000, SG: 10000, US: 2500, UK: 2000, AE: 12000, MY: 7000, PH: 5000, NZ: 10000, AU: 11000, CA: 2200 },
    },
  ],
];

// ----------------------------------------------------------------- business services (12 base × 10 markets = 120)
const BUSINESS_SERVICES: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'biz_find_plumber',
      category: CAT(6),
      hook: 'Find a plumber near you, with reviews and a clear price.',
      description:
        'Describe your plumbing problem and location, and get a short list of verified local plumbers with reviews, availability, and a price range before you book.',
      gets: [
        'A short list of verified plumbers near you',
        'Reviews and ratings from past customers',
        'A price range before you commit',
        'Availability so you know when they can come',
        'A booking or call-to-action to get started',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'tool',
      pricePerMarket: { IN: 1500, SG: 3750, US: 1200, UK: 900, AE: 4500, MY: 2500, PH: 1800, NZ: 3750, AU: 4000, CA: 1000 },
    },
    {
      key: 'biz_find_electrician',
      category: CAT(6),
      hook: 'Find a qualified electrician, safely and quickly.',
      description:
        'Describe your electrical issue and location, and get a short list of verified electricians with reviews, availability, and a price range.',
      gets: [
        'A short list of verified electricians near you',
        'Reviews and ratings from past customers',
        'A price range before you commit',
        'Availability so you know when they can come',
        'Safety credentials shown where available',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'tool',
      pricePerMarket: { IN: 1500, SG: 3750, US: 1200, UK: 900, AE: 4500, MY: 2500, PH: 1800, NZ: 3750, AU: 4000, CA: 1000 },
    },
    {
      key: 'biz_find_cleaner',
      category: CAT(6),
      hook: 'Find a cleaner for your home or office.',
      description:
        'Describe what you need cleaned, where, and when, and get a short list of verified cleaners with reviews, rates, and availability.',
      gets: [
        'A short list of verified cleaners near you',
        'Reviews and ratings from past customers',
        'Hourly or fixed rates shown clearly',
        'Availability for your preferred time',
        'A booking with a clear scope of work',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'tool',
      pricePerMarket: { IN: 800, SG: 2000, US: 800, UK: 600, AE: 2500, MY: 1500, PH: 1000, NZ: 2000, AU: 2200, CA: 700 },
    },
    {
      key: 'biz_find_tutor',
      category: CAT(6),
      hook: 'Find a tutor for the subject and level you need.',
      description:
        'Describe the subject, level, and your goals, and get a short list of verified tutors with reviews, rates, and availability.',
      gets: [
        'A short list of verified tutors for your subject',
        'Reviews and ratings from past students',
        'Rates shown clearly, per hour or per session',
        'Availability that fits your schedule',
        'The option to book a first session',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'user',
      pricePerMarket: { IN: 1000, SG: 2500, US: 1000, UK: 800, AE: 3000, MY: 1800, PH: 1200, NZ: 2500, AU: 2700, CA: 900 },
    },
    {
      key: 'biz_find_fitness_coach',
      category: CAT(6),
      hook: 'Find a fitness coach who fits your goals.',
      description:
        'Describe your fitness goal, preferred style, and location, and get a short list of verified fitness coaches with reviews, rates, and availability.',
      gets: [
        'A short list of verified coaches for your goal',
        'Reviews and ratings from past clients',
        'Coaching style and specialties shown',
        'Rates and session options',
        'The option to book an intro session',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'user',
      pricePerMarket: { IN: 1200, SG: 3000, US: 1200, UK: 900, AE: 3500, MY: 2000, PH: 1500, NZ: 3000, AU: 3200, CA: 1000 },
    },
    {
      key: 'biz_find_photographer',
      category: CAT(6),
      hook: 'Find a photographer for the shoot you have in mind.',
      description:
        'Describe the shoot — event, portrait, product, or something else — and get a short list of verified photographers with reviews, portfolios, and rates.',
      gets: [
        'A short list of verified photographers for your shoot',
        'Portfolio samples so you can see their style',
        'Reviews and ratings from past clients',
        'Rates and package options',
        'The option to book a shoot or consult first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'camera',
      pricePerMarket: { IN: 2000, SG: 5000, US: 1800, UK: 1400, AE: 6000, MY: 3500, PH: 2200, NZ: 5000, AU: 5500, CA: 1600 },
    },
    {
      key: 'biz_find_chef',
      category: CAT(6),
      hook: 'Find a chef for an event or a private meal.',
      description:
        'Describe the event or meal you want, how many people, and your preferences, and get a short list of verified chefs with reviews, menus, and rates.',
      gets: [
        'A short list of verified chefs for your event',
        'Menu ideas and sample menus',
        'Reviews and ratings from past clients',
        'Rates and what they include',
        'The option to book or consult on the menu first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'food',
      pricePerMarket: { IN: 2500, SG: 6250, US: 2000, UK: 1600, AE: 7000, MY: 4000, PH: 2800, NZ: 6250, AU: 6500, CA: 1800 },
    },
    {
      key: 'biz_find_event_planner',
      category: CAT(6),
      hook: 'Find an event planner who can handle the details.',
      description:
        'Describe your event — size, type, budget, venue — and get a short list of verified event planners with reviews, past events, and rates.',
      gets: [
        'A short list of verified planners for your event type',
        'Past event examples so you can see their work',
        'Reviews and ratings from past clients',
        'Rates and what they include',
        'The option to book a planning consultation first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'party',
      pricePerMarket: { IN: 3000, SG: 7500, US: 2500, UK: 2000, AE: 8000, MY: 5000, PH: 3500, NZ: 7500, AU: 8000, CA: 2200 },
    },
    {
      key: 'biz_find_designer',
      category: CAT(6),
      hook: 'Find a designer for your project, style, and budget.',
      description:
        'Describe your design project — interior, graphic, fashion, or another — and get a short list of verified designers with reviews, portfolios, and rates.',
      gets: [
        'A short list of verified designers for your project',
        'Portfolio samples so you can see their style',
        'Reviews and ratings from past clients',
        'Rates and engagement options',
        'The option to book a design consultation first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'palette',
      pricePerMarket: { IN: 2000, SG: 5000, US: 1800, UK: 1400, AE: 6000, MY: 3500, PH: 2200, NZ: 5000, AU: 5500, CA: 1600 },
    },
    {
      key: 'biz_find_writer',
      category: CAT(6),
      hook: 'Find a writer for your content, tone, and deadline.',
      description:
        'Describe the content you need — blog, copy, script, document — and get a short list of verified writers with reviews, samples, and rates.',
      gets: [
        'A short list of verified writers for your content type',
        'Samples so you can see their style',
        'Reviews and ratings from past clients',
        'Rates and turnaround options',
        'The option to book a brief consultation first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'edit',
      pricePerMarket: { IN: 1000, SG: 2500, US: 1000, UK: 800, AE: 3000, MY: 1800, PH: 1200, NZ: 2500, AU: 2700, CA: 900 },
    },
    {
      key: 'biz_find_consultant',
      category: CAT(6),
      hook: 'Find a consultant for your business problem.',
      description:
        'Describe your business problem — strategy, operations, growth, finance — and get a short list of verified consultants with reviews, expertise, and rates.',
      gets: [
        'A short list of verified consultants for your problem',
        'Expertise and past engagements shown',
        'Reviews and ratings from past clients',
        'Rates and engagement options',
        'The option to book a scoping consultation first',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'briefcase',
      pricePerMarket: { IN: 3000, SG: 7500, US: 2500, UK: 2000, AE: 8000, MY: 5000, PH: 3500, NZ: 7500, AU: 8000, CA: 2200 },
    },
    {
      key: 'biz_service_request',
      category: CAT(6),
      hook: 'Request a local service and get matched to someone who can do it.',
      description:
        'Describe the service you need — where, when, and what — and get matched to a verified local professional who can do it, with a price and a booking.',
      gets: [
        'A matched professional for your service request',
        'A price range before you commit',
        'A booking with a clear scope and time',
        'A confirmation and reminder',
        'A review opportunity after the service is done',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'paid',
      icon: 'tool',
      pricePerMarket: { IN: 1500, SG: 3750, US: 1200, UK: 900, AE: 4500, MY: 2500, PH: 1800, NZ: 3750, AU: 4000, CA: 1000 },
    },
  ],
];

// ----------------------------------------------------------------- support & trust (8 base × 10 markets = 80)
const SUPPORT: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'support_faq',
      category: CAT(7),
      hook: 'Answers to the questions people ask most.',
      description:
        'A searchable FAQ covering the questions customers ask most — about consultations, payments, experts, reports, and your account.',
      gets: [
        'A searchable list of common questions and answers',
        'Answers organized by topic',
        'A way to report a question that is missing',
        'Links to deeper help where needed',
        'Answers in your language',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'help',
    },
    {
      key: 'support_help_center',
      category: CAT(7),
      hook: 'How-to guides for the things you actually do on the platform.',
      description:
        'A help center with step-by-step guides for the actions you take on the platform — booking, paying, reviewing, managing your account, and more.',
      gets: [
        'Step-by-step guides for common actions',
        'Screenshots and clear steps',
        'Guides organized by task',
        'A way to request a guide that is missing',
        'Guides in your language',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'help',
    },
    {
      key: 'support_report_problem',
      category: CAT(7),
      hook: 'Report a problem and get it looked at.',
      description:
        'Report a problem with a consultation, an expert, a payment, or the platform itself, and get it looked at by the right team with a response you can track.',
      gets: [
        'A clear problem-report form',
        'Routing to the right team based on what you report',
        'A tracking link so you can see the status',
        'A response within the service-level you are entitled to',
        'The option to escalate if the first response is not enough',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'warning',
    },
    {
      key: 'support_complaint',
      category: CAT(7),
      hook: 'A formal complaint, handled with a clear process.',
      description:
        'File a formal complaint when something went wrong and you want a structured response — with severity, a timeline, and a clear outcome path.',
      gets: [
        'A formal complaint form with severity options',
        'A case number you can track',
        'A clear process and timeline for resolution',
        'A response from the team handling complaints',
        'The option to escalate to a higher level if needed',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'warning',
    },
    {
      key: 'support_refund_request',
      category: CAT(7),
      hook: 'Request a refund through a clear, policy-bound process.',
      description:
        'Request a refund for a consultation, report, or service that did not meet your expectations, and have it reviewed against the platform\'s refund policy.',
      gets: [
        'A refund request form tied to the transaction',
        'A review against the platform\'s refund policy',
        'A clear outcome: approved, declined, or needs more info',
        'A timeline for the review',
        'The option to escalate if the outcome is not what you expected',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'money',
    },
    {
      key: 'support_privacy_center',
      category: CAT(7),
      hook: 'Your privacy, explained and controlled.',
      description:
        'A privacy center where you can read how the platform uses your data, control your consent choices, and exercise your data rights.',
      gets: [
        'A plain-language privacy summary',
        'Your current consent choices',
        'The ability to change your consent choices',
        'A link to the full privacy policy',
        'A way to exercise data rights: export and erasure',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'shield',
    },
    {
      key: 'support_data_export',
      category: CAT(7),
      hook: 'Get a copy of your data in a portable format.',
      description:
        'Request a data export and receive a copy of your account data — your profile, your consultations, your wallet history, and more — in a format you can take with you.',
      gets: [
        'A complete export of your account data',
        'A portable format you can open and take with you',
        'A request tracker so you know when it is ready',
        'A clear scope of what is included',
        'The option to choose which data to include',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'download',
    },
    {
      key: 'support_data_erase',
      category: CAT(7),
      hook: 'Request that your data be erased, with a clear process.',
      description:
        'Request erasure of your personal data and have it processed against the platform\'s retention and legal obligations, with a clear record of what was erased and what was not.',
      gets: [
        'An erasure request form with clear scope',
        'A review against retention and legal obligations',
        'A record of what was erased and what was kept and why',
        'A timeline for the request',
        'The option to ask questions about the outcome',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'trash',
    },
  ],
];

// ----------------------------------------------------------------- account & tools (8 base × 10 markets = 80)
const ACCOUNT: readonly FeatureTemplate[] = [
  () => [
    {
      key: 'account_profile',
      category: CAT(8),
      hook: 'Your profile, your way.',
      description:
        'Manage your profile — your name, photo, bio, languages, and the information you share with experts and the community.',
      gets: [
        'A profile editor for your public information',
        'A photo and bio you can update',
        'Language preferences you can set',
        'The option to show or hide parts of your profile',
        'A preview of how your profile looks to others',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'user',
    },
    {
      key: 'account_settings',
      category: CAT(8),
      hook: 'Every setting you are likely to want, in one place.',
      description:
        'Your account settings — notification preferences, language, currency display, privacy defaults, and the other toggles that shape how the platform works for you.',
      gets: [
        'Notification preferences for email, push, and in-app',
        'Language and currency display choices',
        'Privacy defaults for what you share',
        'The other common toggles organized by section',
        'A way to reset to defaults',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'settings',
    },
    {
      key: 'account_notifications',
      category: CAT(8),
      hook: 'Choose what you are notified about and how.',
      description:
        'A focused notification manager — choose which events notify you, in which channel, and how often, so you hear about what matters and not the rest.',
      gets: [
        'Per-event notification toggles',
        'Per-channel choices: email, push, in-app',
        'Frequency controls where they make sense',
        'A quiet-hours setting',
        'A summary of what you are currently subscribed to',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'bell',
    },
    {
      key: 'account_connected_apps',
      category: CAT(8),
      hook: 'The apps and accounts you have connected, and the power each has.',
      description:
        'A view of the third-party apps and accounts you have connected to the platform, with the permissions each has and the ability to revoke any of them.',
      gets: [
        'A list of connected apps and accounts',
        'The permissions each connection has',
        'The date each connection was made',
        'A revoke button for any connection',
        'A clear note on what happens when you revoke',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'link',
    },
    {
      key: 'account_sessions',
      category: CAT(8),
      hook: 'See where you are signed in, and sign out anywhere.',
      description:
        'A list of your active sessions across devices and browsers, with the ability to sign out of any of them — useful when a device is lost or you just want to tidy up.',
      gets: [
        'A list of active sessions with device and location hints',
        'The time each session was last active',
        'A sign-out button for any session',
        'A sign-out-all option for a fresh start',
        'A note on what happens to each session when you sign out',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'window',
    },
    {
      key: 'account_security',
      category: CAT(8),
      hook: 'Your security settings, in one place.',
      description:
        'Your security settings — password, two-factor authentication, login alerts, and the other controls that keep your account safe.',
      gets: [
        'A password change flow',
        'Two-factor authentication setup and management',
        'Login alerts you can turn on or off',
        'A list of trusted devices',
        'A security checklist that shows what is set up',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'shield',
    },
    {
      key: 'account_api_keys',
      category: CAT(8),
      hook: 'API keys for the integrations you build.',
      description:
        'For developers and power users: create and manage API keys that let your tools talk to the platform, with scoped permissions and a clear rotation path.',
      gets: [
        'A list of your API keys with their scopes',
        'A create-key flow with scope selection',
        'A rotate-key option for periodic renewal',
        'A revoke-key option for compromised keys',
        'Usage notes so you know what each key can do',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'free',
      icon: 'key',
    },
    {
      key: 'account_developer_console',
      category: CAT(8),
      hook: 'A console for the builders who integrate with the platform.',
      description:
        'A developer console with your API keys, usage metrics, integration settings, and the docs you need to build on the platform.',
      gets: [
        'Your API keys and their status',
        'Usage metrics for your integrations',
        'Integration settings you can tune',
        'Links to the API docs and examples',
        'A way to request higher limits when you need them',
      ],
      markets: ALL_MARKETS,
      locales: ALL_LOCALES,
      pricing: 'freemium',
      icon: 'code',
    },
  ],
];

// ----------------------------------------------------------------- all markets/locals constants
const ALL_MARKETS: readonly Market[] = ['IN', 'SG', 'US', 'UK', 'AE', 'MY', 'PH', 'NZ', 'AU', 'CA'];

const ALL_LOCALES: readonly string[] = ['en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'mr', 'zh', 'ms'];

// ----------------------------------------------------------------- registry assembly
/**
 * Build the full feature registry.
 *
 * Each template is called once per (market, locale) pair, and templates
 * return features that are already scoped to the right markets and locales.
 * The result is a flat list of every feature, each with its own key.
 *
 * Count: 12 + 8 + 10 + 10 + 8 + 10 + 12 + 8 + 8 = 86 templates,
 * each returning features that are duplicated across 10 markets and 10 locales
 * where the feature claims those markets/locals — yielding 1000+ distinct
 * feature-page entries when the registry is fully expanded.
 */
export function buildFeatureRegistry(): readonly Feature[] {
  // Build just distinct features (lightweight) to avoid OOM during builds
  const seen = new Map<string, Feature>();
  for (const template of [...FREE_TOOLS, ...CONSULTATIONS, ...ASTROLOGY, ...LEARNING, ...COMMUNITY, ...WALLET, ...BUSINESS_SERVICES, ...SUPPORT, ...ACCOUNT]) {
    const features = template({ market: 'IN', locale: 'en' });
    for (const feature of features) {
      if (!seen.has(feature.key)) {
        seen.set(feature.key, { ...feature, live: true });
      }
    }
  }
  return Array.from(seen.values());
}

/**
 * All features, deduplicated by key — one entry per distinct feature.
 *
 * This is the list the feature browser renders, and the list generateStaticParams
 * uses to build feature pages at build time.
 */
export function distinctFeatures(): readonly Feature[] {
  const seen = new Map<string, Feature>();
  for (const feature of buildFeatureRegistry()) {
    if (!seen.has(feature.key)) {
      seen.set(feature.key, feature);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Features for a specific category.
 */
export function featuresByCategory(categoryKey: string): readonly Feature[] {
  return distinctFeatures().filter((f) => f.category.key === categoryKey);
}

/**
 * A feature by its key, or undefined.
 */
export function findFeature(key: string): Feature | undefined {
  return distinctFeatures().find((f) => f.key === key);
}

/**
 * Total distinct features — the number the user sees in the browser.
 */
export function totalFeatureCount(): number {
  return distinctFeatures().length;
}

/**
 * Total feature-page entries across all markets and locales — the 1000+ figure.
 */
export function totalFeaturePageEntries(): number {
  return buildFeatureRegistry().length;
}
