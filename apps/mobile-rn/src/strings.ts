/**
 * UI strings, keyed.
 *
 * A stopgap, deliberately a small one. It exists so no component contains a
 * display string, which is the rule the localisation model rests on: store a
 * key, resolve it per locale. When the translation pipeline lands, this file is
 * replaced and the call sites do not change, because they already look strings
 * up by key.
 *
 * It is not a translation system. One locale, no pluralisation, no fallback
 * chain, and it should not grow one.
 */
export const strings = {
  appName: 'popelry',

  // Header and hero
  tagline: 'Ask anything. Get an AI answer, or a verified human expert.',
  heroEyebrow: 'AI + VERIFIED HUMAN EXPERTS',
  heroTitle: 'Describe the problem.',
  heroAccent: 'We find the right person.',
  heroSubtitle:
    'In your own language, in whatever form is easiest. AI works out what you need and connects you to the right expert.',
  statCategories: 'Categories',
  statLanguages: 'Languages',
  statMarkets: 'Markets',

  // Ask panel
  askHeading: 'What do you need help with?',
  askPlaceholder: 'My bicycle chain is rusty and the gears slip...',
  askSubmit: 'Ask AI',
  askSubmitting: 'Understanding your request...',
  aiDisclosure: 'You are chatting with an AI assistant',
  askHint: 'No sign-up needed to try. Answers come from a local model with a seeded catalog.',
  modeText: 'Text',
  modeVoice: 'Voice',
  modePhoto: 'Photo',
  modeVideo: 'Video',
  modeFile: 'File',
  soon: 'soon',

  // Result
  resultTitle: 'AI understood your request',
  nextAi: 'AI can help with this now',
  nextHuman: 'A verified human expert is the right next step',
  fieldIntent: 'Intent',
  fieldCategory: 'Category',
  fieldSubcategory: 'Subcategory',
  fieldAction: 'Recommended',
  fieldUrgency: 'Urgency',
  fieldConfidence: 'Confidence',
  fieldSkills: 'Skills',
  flags: 'Safety flags',
  diagnostics: 'Model, latency and tokens',
  none: '--',

  // Ranked matches
  matchTitle: 'Experts matched to your request',
  matchConsidered: 'considered',
  matchDegraded: 'The ranking engine was unavailable, so this order is not personalised.',
  matchEmpty:
    'No expert matches this request yet. Try describing it differently, or name the city.',
  // A different situation from "nobody matched": with no supply at all in this
  // market, describing it differently is not the fix, and saying so is honest.
  matchNoSupply: 'No experts are listed for this category in your market yet.',
  matchReasons: 'Why this expert',
  matchBreakdown: 'How the score was built',
  rateOnRequest: 'Rate on request',

  // Errors
  errorTitle: 'Could not reach the service',
  errorHint: 'The backend must be running at API_BASE_URL. See src/config.ts.',
  errorCode: 'Error code',
  emergencyReference: 'Reference',

  // Sections
  categoriesTitle: 'Browse by category',
  categoriesSubtitle: 'Or ignore this and just ask — the AI works out where you need to go.',
  expertsTitle: 'Experts available now',
  expertsSubtitle: 'Identity and qualifications checked, with the reasons shown.',
  seedNotice:
    'Illustrative profiles: the expert directory is unreachable, so these are the bundled seed, not real people.',
  directoryNotice: 'Live profiles: active, verified and published, filtered to your market.',
  trustTitle: 'Built for trust',
  trustBody: 'Verified identity · Qualifications checked · Server-timed billing · No card data on our servers',
  footerNote: 'Prices are illustrative pending unit-economics validation.',

  // Expert card
  verified: 'Verified',
  availableNow: 'Available now',
  bookAhead: 'Book ahead',
  ratingLabel: 'Rating',
  sessions: 'Sessions',
  repeat: 'Repeat',
  perMinute: ' /min',
  responseRate: 'Responds',
  chat: 'Chat',
  audio: 'Audio',
  video: 'Video',
  nextSlots: 'Next available',
  noSlots: 'No open times in the next few days',
  estimate: 'Estimated',
  minutesShort: ' min',

  // Emergency
  emergencyTitle: 'This looks like an emergency',
  emergencyMessage:
    'Please contact local emergency services now. popelry is not an emergency ' +
    'response service and cannot dispatch help.',

  // Clarification loop (web `clarify` keys, without the plural chains)
  clarify: {
    titleLeft: 'questions left',
    done: 'Thanks — resend to get a sharper match',
    why: 'A more specific answer gets you a more specific expert.',
    next: 'next',
    placeholder: 'Type your answer',
    resubmit: 'Get a sharper match',
    resubmitting: 'Re-matching…',
    hint: 'Your original request is sent again with these answers, so nothing is lost.',
    answer: 'answer',
    answerAdded: 'added to your request',
  },

  // Shortlist
  shortlist: {
    title: 'Your shortlist',
    subtitle: 'Keep up to three and compare them side by side.',
    add: 'Shortlist',
    added: 'Shortlisted',
    remove: 'Remove',
    full: 'Your shortlist is full — remove one to add another.',
    empty: 'Nothing shortlisted yet. Add up to three experts to compare them here.',
    compare: 'Compare',
    clear: 'Clear shortlist',
    savedHere: 'Saved on this device only. Signing in is not required and nothing is uploaded.',
    notPersisted: 'This device will not keep your shortlist after the app closes.',
    rate: 'Rate',
    rating: 'Rating',
    why: 'Why them',
    actions: 'Next step',
    axis: 'Attribute',
    notRanked: 'Not from a match',
    limit: 'of 3 shortlisted',
    unknown: 'Not reported',
    cheapest: 'lowest',
    bestRated: 'top rated',
    availableNow: 'Available now',
    bookAhead: 'Book ahead',
  },

  // Cases and continuity
  cases: {
    title: 'Your cases',
    subtitle: 'Pick up where you left off. Resending a case includes everything you have said so far.',
    empty: 'No cases yet. Describe a problem and it will be kept here on this device.',
    one: 'case',
    many: 'cases',
    open: 'Open',
    matched: 'Matched',
    turns: 'updates',
    resume: 'Continue this case',
    clear: 'Clear all cases',
    lastExperts: 'Last matched',
    removeOne: 'Delete',
    localOnly: 'Cases are kept on this device only. Nothing is uploaded and no one else can read them.',
  },

  // Demand radar
  demand: {
    title: 'Demand Radar',
    subtitle: 'What people are asking for right now, and where the platform has nobody to answer it.',
    empty: 'No unanswered requests captured yet.',
    emptyWhy:
      'When the AI cannot find a match, the request is kept here — on this device — so the gap is visible instead of lost.',
    unclassified:
      'Your requests are here, but the AI could not place them in a category, so there is nothing to chart yet.',
    captured: 'Saved on this device. No one has been notified, because there is no notification service yet.',
    customers: 'people',
    strong: 'Worth recruiting for',
    weak: 'One person so far',
    showRequests: 'Show your requests',
    clear: 'Clear these requests',
    notPersisted: 'This device will not keep these requests after the app closes.',
  },

  // Chat (Stage 6). Named `chatPanel` because `chat` is already the consultation-
  // type label ("Chat") used by the expert card.
  chatPanel: {
    title: 'Conversation',
    placeholder: 'Write a message…',
    send: 'Send',
    sending: 'Sending…',
    empty: 'No messages yet.',
    live: 'Live',
    connecting: 'Connecting…',
    offline: 'Live updates are off — messages update when you send.',
    online: 'online',
    typing: 'typing…',
    sendFailed: 'The message could not be sent.',
    loadFailed: 'The conversation could not be loaded.',
  },

  // Tab bar
  tabs: {
    home: 'Home',
    shortlist: 'Shortlist',
    cases: 'Cases',
    radar: 'Radar',
  },
} as const;
