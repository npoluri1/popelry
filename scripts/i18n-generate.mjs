/**
 * Locale catalogue generator — authoring source for translated UI strings.
 *
 * WHY A SCRIPT AND NOT JUST THE JSON
 * en.json is the reference tree. A locale catalogue must have exactly en's key set, and hand-editing
 * nine files to keep that true is how orphan keys appear. This script deep-merges a locale's strings
 * into the en tree, so a partial translation is structurally valid by construction and the missing
 * keys simply keep their English value.
 *
 * THE RULE THIS ENFORCES
 * FSD §2: "Never silently translate legal or safety instructions — always show the original."
 * Keys listed in the manifest's `authoritativeKeys` are SKIPPED here, always. They keep the English
 * string in every locale, and the UI shows them as the original text. A translated emergency
 * instruction or refund policy is a compliance defect, so this script cannot produce one even by
 * accident — there is no code path that writes a translated value into an authoritative key.
 *
 * Usage:  node scripts/i18n-generate.mjs
 * Verify: node scripts/i18n-generate.mjs --check   (fails if committed catalogues are stale)
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const messagesDir = join(root, 'apps/web/src/messages');
const manifest = JSON.parse(readFileSync(join(root, 'packages/i18n/locales/manifest.json'), 'utf8'));
const authoritative = new Set(manifest.authoritativeKeys);

const flatten = (obj, prefix = '', out = {}) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
};

const unflatten = (flat) => {
  const out = {};
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split('.');
    let node = out;
    for (const p of parts.slice(0, -1)) node = node[p] ??= {};
    node[parts.at(-1)] = value;
  }
  return out;
};

/** Translated chrome. Legal, safety, trust-policy and provenance strings are deliberately absent. */
const TRANSLATIONS = {
  hi: {
    metadata: {
      title: 'popelry — कुछ भी पूछें, विशेषज्ञ सहायता पाएँ',
      description: 'AI आपकी समस्या समझता है, सही सत्यापित विशेषज्ञ या स्थानीय सेवा ढूँढता है, और आपको तुरंत जोड़ता है।',
    },
    nav: {
      primary: 'मुख्य', home: 'होम', howItWorks: 'यह कैसे काम करता है', categories: 'श्रेणियाँ',
      experts: 'विशेषज्ञ', trust: 'विश्वास', verification: 'सत्यापन', safetyTitle: 'सुरक्षा',
      legal: 'कानूनी', askAi: 'AI से पूछें', product: 'उत्पाद', markets: 'भारत · सिंगापुर',
      currentLanguage: 'वर्तमान भाषा', bookings: 'आपकी बुकिंग', footerTagline: 'कुछ भी पूछें। AI का उत्तर पाएँ, या सत्यापित मानव विशेषज्ञ से।',
    },
    hero: {
      eyebrow: 'AI + सत्यापित मानव विशेषज्ञ',
      title: 'समस्या बताइए।', titleAccent: 'हम सही व्यक्ति ढूँढते हैं।',
      subtitle: 'अपनी ही भाषा में, जो तरीका सबसे आसान हो। AI बताता है कि आपको क्या चाहिए और आपको सत्यापित विशेषज्ञ या स्थानीय सेवा से जोड़ता है।',
      statCategories: 'श्रेणियाँ उपलब्ध', statLanguages: 'भाषाएँ', statMarkets: 'बाज़ार',
    },
    ask: {
      label: 'आपको किस विषय में सहायता चाहिए?',
      placeholder: 'मेरी साइकिल की चेन जंग लगी है और गियर स्लिप कर रहे हैं...',
      submit: 'AI से पूछें', submitting: 'आपका अनुरोध समझा जा रहा है…',
      nextAi: 'AI अभी इसमें मदद कर सकता है',
      nextHuman: 'सत्यापित मानव विशेषज्ञ अगला सही कदम है',
      errorTitle: 'AI सेवा तक नहीं पहुँच सके', errorCode: 'त्रुटि कोड',
      resultTitle: 'AI ने आपका अनुरोध समझा', intent: 'उद्देश्य', category: 'श्रेणी',
      subcategory: 'उपश्रेणी', action: 'सुझाया गया', urgency: 'तात्कालिकता', confidence: 'विश्वास',
      skills: 'कौशल', flags: 'सुरक्षा संकेत', clarifyTitle: 'कुछ प्रश्न',
      revalidated: 'सर्वर ने मॉडल का आउटपुट सही किया',
    },
    match: {
      title: 'आपके अनुरोध से मेल खाते विशेषज्ञ',
      considered: '{count} विशेषज्ञों पर विचार किया गया',
      degraded: 'रैंकिंग इंजन उपलब्ध नहीं था, इसलिए यह क्रम व्यक्तिगत नहीं है।',
      empty: 'अभी कोई विशेषज्ञ इस अनुरोध से मेल नहीं खाता। इसे अलग तरीके से बताएँ, या बताएँ कि आपको किस शहर में सहायता चाहिए।',
      breakdown: 'स्कोर कैसे बना', scoreTitle: '100 में से मैच स्कोर', rateOnRequest: 'अनुरोध पर दर',
    },
    categories: { title: 'श्रेणी से चुनें', subtitle: 'या इसे छोड़ दें और सीधे पूछें — AI तय करेगा कि आपको कहाँ जाना है।' },
    catalog: { subcategories: 'इसमें क्या शामिल है', onsite: 'ऑनसाइट', noServices: 'अभी कोई सेवा सूचीबद्ध नहीं है।' },
    experts: { title: 'अभी उपलब्ध विशेषज्ञ', subtitle: 'पहचान और योग्यता जाँची गई, कारण बताए गए हैं।' },
    how: {
      title: 'popelry कैसे काम करता है',
      subtitle: 'समस्या से भुगतान और समीक्षा तक चार चरण।',
      step1Title: 'अपने तरीके से बताइए',
      step2Title: 'AI सही मिलान ढूँढता है',
      step3Title: 'किसी मानव से बात करें',
      step4Title: 'भुगतान करें, फिर समीक्षा करें',
    },
    home: {
      greeting: 'नमस्ते', askLabel: 'आपको किस विषय में सहायता चाहिए?',
      placeholder: 'मेरी कार से अजीब आवाज़ आ रही है...', inputModes: 'आप कैसे बताना चाहेंगे?',
      modes: { voice: 'आवाज़', photo: 'फ़ोटो', video: 'वीडियो', file: 'फ़ाइल', text: 'टेक्स्ट' },
      askAi: 'AI से पूछें', popularHeading: 'लोकप्रिय', expertsAvailableNow: 'अभी उपलब्ध विशेषज्ञ',
      popular: { aiTechnology: 'AI और तकनीक', careerEducation: 'करियर और शिक्षा', auto: 'ऑटो', homeServices: 'घरेलू सेवाएँ' },
    },
    expert: {
      verified: 'सत्यापित', unverified: 'अभी सत्यापित नहीं', availableNow: 'अभी उपलब्ध',
      bookAhead: 'आगे बुक करें', ratingLabel: 'रेटिंग', perMinute: 'प्रति मिनट',
      trustScore: 'विश्वास स्कोर', identityVerified: 'पहचान सत्यापित',
      qualificationVerified: 'योग्यता सत्यापित', responseRate: 'प्रतिक्रिया दर',
      completedSessions: 'सत्र', repeatCustomers: 'दोबारा आने वाले',
      cancellationRate: 'रद्दीकरण दर', matchReasons: 'यह विशेषज्ञ क्यों', connect: 'जुड़ें',
    },
    booking: {
      chat: 'चैट', audio: 'ऑडियो', video: 'वीडियो', scheduled: 'निर्धारित',
      state: {
        CREATED: 'बनाया गया', PENDING_PAYMENT: 'भुगतान की प्रतीक्षा', PAID: 'भुगतान हो गया',
        CONFIRMED: 'पुष्टि हुई', IN_PROGRESS: 'प्रगति पर', COMPLETED: 'पूर्ण', REVIEWED: 'समीक्षित',
        CANCELLED: 'रद्द', REFUNDED: 'धनवापसी', DISPUTED: 'विवाद में', NO_SHOW: 'उपस्थित नहीं',
        EXPIRED: 'समय-सीमा समाप्त',
      },
    },
  },

  te: {
    metadata: {
      title: 'popelry — ఏదైనా అడగండి, నిపుణ సహాయం పొందండి',
      description: 'మీ సమస్యను AI అర్థం చేసుకుంటుంది, సరైన ధృవీకరించిన నిపుణుడిని లేదా స్థానిక సేవను కనుగొని, వెంటనే మిమ్మల్ని కలిపిస్తుంది.',
    },
    nav: {
      primary: 'ప్రధాన', home: 'హోమ్', howItWorks: 'ఇది ఎలా పనిచేస్తుంది', categories: 'విభాగాలు',
      experts: 'నిపుణులు', trust: 'విశ్వాసం', verification: 'ధృవీకరణ', safetyTitle: 'భద్రత',
      legal: 'చట్టపరంగా', askAi: 'AI ను అడగండి', product: 'ఉత్పత్తి', markets: 'భారత్ · సింగపూర్',
      currentLanguage: 'ప్రస్తుత భాష', bookings: 'మీ బుకింగ్‌లు', footerTagline: 'ఏదైనా అడగండి. AI సమాధానం పొందండి, లేదా ధృవీకరించిన మానవ నిపుణుడి దగ్గరకు.',
    },
    hero: {
      eyebrow: 'AI + ధృవీకరించిన మానవ నిపుణులు',
      title: 'సమస్యను వివరించండి.', titleAccent: 'సరైన వ్యక్తిని మేము కనుగొంటాము.',
      subtitle: 'మీ స్వంగ భాషలో, మీకు సులభమైన రీతిలో. AI మీకు ఏమి కావాలో తెలుసుకుంటుంది, ధృవీకరించిన నిపుణుడి లేదా స్థానిక సేవతో కలుపుతుంది.',
      statCategories: 'విభాగాలు అందుబాటులో', statLanguages: 'భాషలు', statMarkets: 'మార్కెట్లు',
    },
    ask: {
      label: 'మీకు ఏ విషయంలో సహాయం కావాలి?',
      placeholder: 'నా సైకిల్ చెయిన్ చciblyగా ఉంది, గియర్లు జారుతున్నాయి...',
      submit: 'AI ను అడగండి', submitting: 'మీ అభ్యర్థన అర్థం అవుతోంది…',
      nextAi: 'AI ఇప్పుడు దీనికి సహాయపడగలదు',
      nextHuman: 'ధృవీకరించిన మానవ నిపుణుడే తదుపరి సరైన సోపు',
      errorTitle: 'AI సేవను చేరుకోలేకపోయాము', errorCode: 'ఎర్రర్ కోడ్',
      resultTitle: 'AI మీ అభ్యర్థనను అర్థం చేసుకుంది', intent: 'ఉద్దేశం', category: 'విభాగం',
      subcategory: 'ఉపవిభాగం', action: 'సిఫారసు', urgency: 'అత్యవసరం', confidence: 'విశ్వాసం',
      skills: 'నైపుణ్యాలు', flags: 'భద్రతా సంకేతాలు', clarifyTitle: 'కొన్ని ప్రశ్నలు',
      revalidated: 'సర్వర్ మోడల్ అౌట్‌పుట్‌ను సరిచేసింది',
    },
    match: {
      title: 'మీ అభ్యర్థనకు సరిపోలే నిపుణులు',
      considered: '{count} నిపుణులను పరిశీలించారు',
      degraded: 'ర్యాంకింగ్ ఇంజిన్ అందుబాటులో లేదు, కాబట్టి ఈ క్రమం వ్యక్తిగతం కాదు.',
      empty: 'ఈ అభ్యర్థనకు సరిపోలే నిపుణుడు ఇంకా లేరు. వేరుగా వర్ణించండి, లేదా ఏ నగరంలో సహాయం కావాలో చెప్పండి.',
      breakdown: 'స్కోరు ఎలా లెక్కించబడింది', scoreTitle: '100లో మ్యాచ్ స్కోరు', rateOnRequest: 'అభ్యర్థనపై రేట్',
    },
    categories: { title: 'విభాగం ద్వారా చూడండి', subtitle: 'లేదా దీన్ని వద్దేసి నేరుగా అడగండి — మీకు ఎక్కడ వెళ్లాలో AI నిర్ణయిస్తుంది.' },
    catalog: { subcategories: 'దీనిలో ఏమి ఉంది', onsite: 'ఆన్‌సైట్', noServices: 'ఇంకా సేవలు జాబితా చేయలేదు.' },
    experts: { title: 'ఇప్పుడు అందుబాటులో ఉన్న నిపుణులు', subtitle: 'గుర్తింపు, అర్హతలు తనిఖీ చేయబడ్డాయి, కారణాలు చూపబడ్డాయి.' },
    how: {
      title: 'popelry ఎలా పనిచేస్తుంది',
      subtitle: 'సమస్య నుండి చెల్లింపు, సమీక్ష వరకు నాలుగు దశలు.',
      step1Title: 'మీ రీతిలో వివరించండి',
      step2Title: 'AI సరైన సరిపోలుపు కనుగొంటుంది',
      step3Title: 'ఒక మానవుడితో మాట్లాడండి',
      step4Title: 'చెల్లించి, తర్వాత సమీక్షించండి',
    },
    home: {
      greeting: 'నమస్కారం', askLabel: 'మీకు ఏ విషయంలో సహాయం కావాలి?',
      placeholder: 'నా కారు నుండి విచిత్రమైన శబ్దం వస్తోంది...', inputModes: 'మీరు ఎలా వివరించాలనుకుంటున్నారు?',
      modes: { voice: 'వాయిస్', photo: 'ఫోటో', video: 'వీడియో', file: 'ఫైల్', text: 'టెక్స్ట్' },
      askAi: 'AI ను అడగండి', popularHeading: 'ప్రసిద్ధం', expertsAvailableNow: 'ఇప్పుడు అందుబాటులో ఉన్న నిపుణులు',
      popular: { aiTechnology: 'AI & టెక్నాలజీ', careerEducation: 'కెరీర్ & విద్య', auto: 'ఆటో', homeServices: 'గృహ సేవలు' },
    },
    expert: {
      verified: 'ధృవీకరించబడింది', unverified: 'ఇంకా ధృవీకరించలేదు', availableNow: 'ఇప్పుడు అందుబాటులో',
      bookAhead: 'ముందుగా బుక్ చేయండి', ratingLabel: 'రేటింగ్', perMinute: 'నిమిషానికి',
      trustScore: 'విశ్వాస స్కోరు', identityVerified: 'గుర్తింపు ధృవీకరించబడింది',
      qualificationVerified: 'అర్హతలు ధృవీకరించబడ్డాయి', responseRate: 'స్పందన రేటు',
      completedSessions: 'సెషన్లు', repeatCustomers: 'మళ్లీ వచ్చేవారు',
      cancellationRate: 'రద్దుపరచు రేటు', matchReasons: 'ఈ నిపుణుడు ఎందుకు', connect: 'కలవండి',
    },
    booking: {
      chat: 'చాట్', audio: 'ఆడియో', video: 'వీడియో', scheduled: 'షెడ్యూల్ చేసినది',
      state: {
        CREATED: 'సృష్టించబడింది', PENDING_PAYMENT: 'చెల్లింపు కోసం వేచి ఉంది', PAID: 'చెల్లించారు',
        CONFIRMED: 'నిర్ధారించబడింది', IN_PROGRESS: 'కొనసాగుతోంది', COMPLETED: 'పూర్తి',
        REVIEWED: 'సమీక్షించబడింది', CANCELLED: 'రద్దు', REFUNDED: 'రిఫండ్',
        DISPUTED: 'వివాదంలో', NO_SHOW: 'రాలేదు', EXPIRED: 'గడువు ముగిసింది',
      },
    },
  },

  ta: {
    metadata: {
      title: 'popelry — எதுவும் கேளுங்கள், நிபுண உதவி பெறுங்கள்',
      description: 'உங்கள் சிக்கலை AI புரிந்துகொள்கிறது, சரியான சரிபார்க்கப்பட்ட நிபுணரை அல்லது உள்ளூர் சேவையைக் கண்டு, உடனே இணைக்கிறது.',
    },
    nav: {
      primary: 'முதன்மை', home: 'முகப்பு', howItWorks: 'இது எப்படி வேலை செய்கிறது', categories: 'வகைகள்',
      experts: 'நிபுணர்கள்', trust: 'நம்பிக்கை', verification: 'சரிபார்ப்பு', safetyTitle: 'பாதுகாப்பு',
      legal: 'சட்டம்', askAi: 'AI-ஐக் கேளுங்கள்', product: 'தயாரிப்பு', markets: 'இந்தியா · சிங்கப்பூர்',
      currentLanguage: 'தற்போதைய மொழி', bookings: 'உங்கள் முன்பதிவுகள்', footerTagline: 'எதுவும் கேளுங்கள். AI பதிலைப் பெறுங்கள், அல்லது சரிபார்க்கப்பட்ட மனித நிபுணரிடம்.',
    },
    hero: {
      eyebrow: 'AI + சரிபார்க்கப்பட்ட மனித நிபுணர்கள்',
      title: 'சிக்கலை விவரிக்கவும்.', titleAccent: 'சரியான நபரை நாங்கள் கண்டறிவோம்.',
      subtitle: 'உங்கள் சொந்த மொழியில், உங்களுக்கு எளிய வழியில். AI உங்களுக்கு என்ன தேவை என்பதை கண்டு, சரிபார்க்கப்பட்ட நிபுணர் அல்லது உள்ளூர் சேவையுடன் இணைக்கிறது.',
      statCategories: 'வகைகள் கிடைக்கின்றன', statLanguages: 'மொழிகள்', statMarkets: 'சந்தைகள்',
    },
    ask: {
      label: 'எதற்கு உதவி தேவை?',
      placeholder: 'என் சைக்கிள் சங்கிலி துருப்பாகிவிட்டது, கியர்கள் ஜாய்வுகள்...',
      submit: 'AI-ஐக் கேளுங்கள்', submitting: 'உங்கள் கோரிக்கை புரிந்துகொள்ளப்படுகிறது…',
      nextAi: 'AI இப்போது இதற்கு உதவ முடியும்',
      nextHuman: 'சரிபார்க்கப்பட்ட மனித நிபுணரே சரியான அடுத்த படி',
      errorTitle: 'AI சேவையை அணுக முடியவில்லை', errorCode: 'பிழைக் குறியீடு',
      resultTitle: 'AI உங்கள் கோரிக்கையைப் புரிந்துகொண்டது', intent: 'நோக்கம்', category: 'வகை',
      subcategory: 'துணை வகை', action: 'பரிந்துரை', urgency: 'அவசரம்', confidence: 'நம்பிக்கை',
      skills: 'திறன்கள்', flags: 'பாதுகாப்புக் குறியீடுகள்', clarifyTitle: 'சில கேள்விகள்',
      revalidated: 'சர்வரர் மாதிரி வெளியீட்டைச் சரிசெய்தது',
    },
    match: {
      title: 'உங்கள் கோரிக்கைக்குப் பொருந்தும் நிபுணர்கள்',
      considered: '{count} நிபுணர்கள் ஆராயப்பட்டார்கள்',
      degraded: 'தரவரிசை இயந்திரம் கிடைக்கவில்லை, எனவே இது தனிப்பயனாக இல்லை.',
      empty: 'இந்தக் கோரிக்கைக்கு பொருந்தும் நிபுணர் இன்னும் இல்லை. வேறு முறையில் விவரிக்கவும், அல்லது எந்த நகரத்தில் உதவி வேண்டும் என்று சொல்லவும்.',
      breakdown: 'மதிப்பெண் எப்படி உருவானது', scoreTitle: '100 இல் பொருத்த மதிப்பெண்', rateOnRequest: 'கோரிக்கைக்கான கட்டணம்',
    },
    categories: { title: 'வகை வாரியாகப் பார்க்கவும்', subtitle: 'அல்லது இதை விட்டு நேரடியாகக் கேளுங்கள் — எங்கே செல்ல வேண்டும் என்பதை AI முடிவு செய்கிறது.' },
    catalog: { subcategories: 'இதில் என்ன உள்ளது', onsite: 'இடத்தில்', noServices: 'இன்னும் சேவைகள் பட்டியலிடப்படவில்லை.' },
    experts: { title: 'இப்போது கிடைக்கும் நிபுணர்கள்', subtitle: 'அடையாளமும் தகுதியும் சரிபார்க்கப்பட்டது, காரணங்கள் காட்டப்பட்டன.' },
    how: {
      title: 'popelry எப்படி வேலை செய்கிறது',
      subtitle: 'சிக்கலிலிருந்து கட்டணம், மதிப்புரை வரை நான்கு படிகள்.',
      step1Title: 'உங்கள் முறையில் விவரிக்கவும்',
      step2Title: 'AI சரியான பொருத்தத்தை கண்டறிகிறது',
      step3Title: 'ஒருவருடன் பேசுங்கள்',
      step4Title: 'செலுத்தி, பின்னர் மதிப்பிடுங்கள்',
    },
    home: {
      greeting: 'வணக்கம்', askLabel: 'எதற்கு உதவி தேவை?',
      placeholder: 'என் கார் விசிறியான ஒலி செய்கிறது...', inputModes: 'எப்படி விவரிக்க விரும்புகிறீர்கள்?',
      modes: { voice: 'குரல்', photo: 'படம்', video: 'வீடியோ', file: 'கோப்பு', text: 'உரை' },
      askAi: 'AI-ஐக் கேளுங்கள்', popularHeading: 'பிரபலம்', expertsAvailableNow: 'இப்போது கிடைக்கும் நிபுணர்கள்',
      popular: { aiTechnology: 'AI & தொழில்நுட்பம்', careerEducation: 'வேலைவாய்ப்பு & கல்வி', auto: 'இயற்கை', homeServices: 'வீட்டு சேவைகள்' },
    },
    expert: {
      verified: 'சரிபார்க்கப்பட்டது', unverified: 'இன்னும் சரிபார்க்கப்படவில்லை', availableNow: 'இப்போது கிடைக்கும்',
      bookAhead: 'முன்கூட்டியே முன்பதிவு', ratingLabel: 'மதிப்பீடு', perMinute: 'நிமிடத்துக்கு',
      trustScore: 'நம்பிக்கை மதிப்பெண்', identityVerified: 'அடையாளம் சரிபார்க்கப்பட்டது',
      qualificationVerified: 'தகுதிகள் சரிபார்க்கப்பட்டன', responseRate: 'பதில் வீதம்',
      completedSessions: 'அமர்வுகள்', repeatCustomers: 'மீண்டும் வரும்',
      cancellationRate: 'ரத்து வீதம்', matchReasons: 'இந்த நிபுணர் ஏன்', connect: 'இணைக்கவும்',
    },
    booking: {
      chat: 'உரையாடல்', audio: 'ஒலி', video: 'வீடியோ', scheduled: 'திட்டமிடப்பட்டது',
      state: {
        CREATED: 'உருவாக்கப்பட்டது', PENDING_PAYMENT: 'கட்டணத்திற்காக காத்திருக்கிறது', PAID: 'செலுத்தப்பட்டது',
        CONFIRMED: 'உறுதிப்படுத்தப்பட்டது', IN_PROGRESS: 'நடக்கிறது', COMPLETED: 'முடிந்தது',
        REVIEWED: 'மதிப்பிடப்பட்டது', CANCELLED: 'ரத்து', REFUNDED: 'திரும்பப்பெறப்பட்டது',
        DISPUTED: 'மறுத்துக்கொள்ளப்பட்டுள்ளது', NO_SHOW: 'வரவில்லை', EXPIRED: 'காலாவதி',
      },
    },
  },

  zh: {
    metadata: {
      title: 'popelry — 有任何问题都能问，遇见专家',
      description: 'AI 理解你的问题，找到合适的已验证专家或本地服务，并立即为你连接。',
    },
    nav: {
      primary: '主要', home: '首页', howItWorks: '运作方式', categories: '分类',
      experts: '专家', trust: '信任', verification: '认证', safetyTitle: '安全',
      legal: '法律', askAi: '询问 AI', product: '产品', markets: '印度 · 新加坡',
      currentLanguage: '当前语言', bookings: '你的预约', footerTagline: '有任何问题都可以问。获得 AI 答复，或已认证的人类专家帮助。',
    },
    hero: {
      eyebrow: 'AI + 已认证的人类专家',
      title: '描述你的问题。', titleAccent: '我们帮你找到对的人。',
      subtitle: '用你自己的语言，用你最方便的方式。AI 判断你的需要，并为你连接已认证的专家或本地服务。',
      statCategories: '已开通分类', statLanguages: '语言', statMarkets: '市场',
    },
    ask: {
      label: '你需要什么帮助？',
      placeholder: '我的自行车链条生锈了，齿轮打滑...',
      submit: '询问 AI', submitting: '正在理解你的请求…',
      nextAi: 'AI 现在就能帮上这个忙',
      nextHuman: '已认证的人类专家才是正确的下一步',
      errorTitle: '无法连接 AI 服务', errorCode: '错误代码',
      resultTitle: 'AI 已理解你的请求', intent: '意图', category: '分类',
      subcategory: '子分类', action: '建议', urgency: '紧急程度', confidence: '置信度',
      skills: '技能', flags: '安全标记', clarifyTitle: '几个问题',
      revalidated: '服务器已修正模型输出',
    },
    match: {
      title: '与你的请求匹配的专家',
      considered: '已评估 {count} 位专家',
      degraded: '排序引擎不可用，因此此顺序并非个性化推荐。',
      empty: '目前没有匹配该请求的专家。请换个方式描述，或告诉我们你需要在哪个城市。',
      breakdown: '分数是如何得出的', scoreTitle: '匹配分数，满分 100', rateOnRequest: '按需定价',
    },
    categories: { title: '按分类浏览', subtitle: '或者别管它，直接问 — AI 会判断你该去哪里。' },
    catalog: { subcategories: '涵盖内容', onsite: '上门', noServices: '尚未列出服务。' },
    experts: { title: '当前可预约的专家', subtitle: '身份与资历均已核验，并说明原因。' },
    how: {
      title: 'popelry 如何运作',
      subtitle: '从遇到问题到付款与评价，共四步。',
      step1Title: '用你的方式描述',
      step2Title: 'AI 找到合适的人选',
      step3Title: '与真人沟通',
      step4Title: '付款，然后评价',
    },
    home: {
      greeting: '你好', askLabel: '你需要什么帮助？',
      placeholder: '我的车发出奇怪的声音...', inputModes: '你想如何描述？',
      modes: { voice: '语音', photo: '照片', video: '视频', file: '文件', text: '文字' },
      askAi: '询问 AI', popularHeading: '热门', expertsAvailableNow: '当前可预约的专家',
      popular: { aiTechnology: 'AI 与科技', careerEducation: '职业与教育', auto: '汽车', homeServices: '家居服务' },
    },
    expert: {
      verified: '已认证', unverified: '尚未认证', availableNow: '当前可预约',
      bookAhead: '提前预约', ratingLabel: '评分', perMinute: '每分钟',
      trustScore: '信任分数', identityVerified: '身份已核验',
      qualificationVerified: '资历已核验', responseRate: '响应率',
      completedSessions: '服务次数', repeatCustomers: '回头客',
      cancellationRate: '取消率', matchReasons: '为什么推荐这位专家', connect: '联系',
    },
    booking: {
      chat: '聊天', audio: '语音', video: '视频', scheduled: '已预约',
      state: {
        CREATED: '已创建', PENDING_PAYMENT: '等待付款', PAID: '已付款',
        CONFIRMED: '已确认', IN_PROGRESS: '进行中', COMPLETED: '已完成',
        REVIEWED: '已评价', CANCELLED: '已取消', REFUNDED: '已退款',
        DISPUTED: '争议中', NO_SHOW: '未到场', EXPIRED: '已过期',
      },
    },
  },

  ms: {
    metadata: {
      title: 'popelry — Tanya apa sahaja, dapatkan bantuan pakar',
      description: 'AI memahami masalah anda, mencari webmaster atau perkhidmatan tempatan yang tepat, dan menyambungkan anda serta-merta.',
    },
    nav: {
      primary: 'Utama', home: 'Laman utama', howItWorks: 'Cara ia berfungsi', categories: 'Kategori',
      experts: 'Pakar', trust: 'Kepercayaan', verification: 'Pengesahan', safetyTitle: 'Keselamatan',
      legal: 'Undang-undang', askAi: 'Tanya AI', product: 'Produk', markets: 'India · Singapura',
      currentLanguage: 'Bahasa semasa', bookings: 'Tempahan anda', footerTagline: 'Tanya apa sahaja. Dapatkan jawapan AI, atau webmaster yang disahkan.',
    },
    hero: {
      eyebrow: 'AI + webmaster manusia disahkan',
      title: 'Terangkan masalah anda.', titleAccent: 'Kami cari orang yang sesuai.',
      subtitle: 'Dalam bahasa anda sendiri, dengan cara yang paling mudah. AI menentukan apa yang anda perlukan dan menyambungkan anda kepada webmaster disahkan atau perkhidmatan tempatan.',
      statCategories: 'Kategori tersedia', statLanguages: 'Bahasa', statMarkets: 'Pasaran',
    },
    ask: {
      label: 'Apakah bantuan yang anda perlukan?',
      placeholder: 'Rantai-basikal saya berkarat dan gear tergelincir...',
      submit: 'Tanya AI', submitting: 'Memahami permintaan anda…',
      nextAi: 'AI boleh membantu dengan ini sekarang',
      nextHuman: 'Webmaster manusia yang disahkan ialah langkah seterusnya yang betul',
      errorTitle: 'Tidak dapat menghubungi perkhidmatan AI', errorCode: 'Kod ralat',
      resultTitle: 'AI telah memahami permintaan anda', intent: 'Niat', category: 'Kategori',
      subcategory: 'Subkategori', action: 'Disyorkan', urgency: 'Kecemasan', confidence: 'Keyakinan',
      skills: 'Kemahiran', flags: 'Tanda keselamatan', clarifyTitle: 'Beberapa soalan',
      revalidated: 'Pelayan telah membetulkan output model',
    },
    match: {
      title: 'Webmaster yang sepadan dengan permintaan anda',
      considered: '{count} webmaster telah dipertimbangkan',
      degraded: 'Enjin kedudukan tidak tersedia, jadi susunan ini tidak diperibatakan.',
      empty: 'Tiada webmaster sepadan dengan permintaan ini lagi. Cubaanother cara, atau beritahu kami bandar mana anda perlukan bantuan.',
      breakdown: 'Bagaimana skor dibina', scoreTitle: 'Skor padanan, daripada 100', rateOnRequest: 'Kadar atas permintaan',
    },
    categories: { title: 'Layari mengikut kategori', subtitle: 'Atau abaikan sahaja dan tanya terus — AI akan menentukan ke mana anda perlu pergi.' },
    catalog: { subcategories: 'Apa yang dicakup', onsite: 'Di lokasi', noServices: 'Tiada perkhidmatan disenaraikan lagi.' },
    experts: { title: 'Webmaster tersedia sekarang', subtitle: 'Identiti dan kelayakan disemak, dengan sebabnya dipaparkan.' },
    how: {
      title: 'Cara popelry berfungsi',
      subtitle: 'Empat langkah daripada masalah kepada bayaran dan penilaian.',
      step1Title: 'Terangkan dengan cara anda',
      step2Title: 'AI mencari padanan yang tepat',
      step3Title: 'Bercakap dengan manusia',
      step4Title: 'Bayar, kemudian nilai',
    },
    home: {
      greeting: 'Helo', askLabel: 'Apakah bantuan yang anda perlukan?',
      placeholder: 'Kereta saya mengeluarkan bunyi pelik...', inputModes: 'Bagaimana anda mahu menerangkannya?',
      modes: { voice: 'Suara', photo: 'Foto', video: 'Video', file: 'Fail', text: 'Teks' },
      askAi: 'Tanya AI', popularHeading: 'Popular', expertsAvailableNow: 'Webmaster tersedia sekarang',
      popular: { aiTechnology: 'AI & Teknologi', careerEducation: 'Kerjaya & Pendidikan', auto: 'Automotif', homeServices: 'Perkhidmatan rumah' },
    },
    expert: {
      verified: 'Disahkan', unverified: 'Belum disahkan', availableNow: 'Tersedia sekarang',
      bookAhead: 'Tempah awal', ratingLabel: 'Penilaian', perMinute: 'seminit',
      trustScore: 'Skor kepercayaan', identityVerified: 'Identiti disahkan',
      qualificationVerified: 'Kelayakan disahkan', responseRate: 'Kadar maklum balas',
      completedSessions: 'Sesi', repeatCustomers: 'Pulang',
      cancellationRate: 'Kadar pembatalan', matchReasons: 'Mengapa webmaster ini', connect: 'Hubungi',
    },
    booking: {
      chat: 'Sembang', audio: 'Audio', video: 'Video', scheduled: 'Dijadualkan',
      state: {
        CREATED: 'Dicipta', PENDING_PAYMENT: 'Menunggu pembayaran', PAID: 'Dibayar',
        CONFIRMED: 'Disahkan', IN_PROGRESS: 'Sedang berjalan', COMPLETED: 'Selesai',
        REVIEWED: 'Dinilai', CANCELLED: 'Dibatalkan', REFUNDED: 'Dikembalikan',
        DISPUTED: 'Dalam pertikaian', NO_SHOW: 'Tidak hadir', EXPIRED: 'Luput',
      },
    },
  },
};

const en = JSON.parse(readFileSync(join(messagesDir, 'en.json'), 'utf8'));
const enFlat = flatten(en);
const check = process.argv.includes('--check');
let stale = 0;
const written = [];

for (const [locale, strings] of Object.entries(TRANSLATIONS)) {
  const flat = flatten(strings);
  const rejected = Object.keys(flat).filter((k) => authoritative.has(k));

  if (rejected.length) {
    console.error(
      `[${locale}] REFUSED: these keys are authoritative and must stay English (FSD §2):\n` +
        rejected.map((k) => `  - ${k}`).join('\n'),
    );
    process.exitCode = 1;
    continue;
  }

  const unknown = Object.keys(flat).filter((k) => !(k in enFlat));
  if (unknown.length) {
    console.error(`[${locale}] unknown keys not present in en.json:\n` + unknown.map((k) => `  - ${k}`).join('\n'));
    process.exitCode = 1;
    continue;
  }

  // Merge over the English tree: untranslated keys keep their English value, and the key set is
  // therefore always exactly en's. No locale file can ever be missing a key.
  const merged = { ...enFlat, ...flat };
  const out = JSON.stringify(unflatten(merged), null, 2) + '\n';
  const target = join(messagesDir, `${locale}.json`);

  if (check) {
    const current = readdirSync(messagesDir).includes(`${locale}.json`)
      ? readFileSync(target, 'utf8')
      : null;
    if (current !== out) {
      console.error(`[${locale}] catalogue is stale — run: node scripts/i18n-generate.mjs`);
      stale += 1;
      process.exitCode = 1;
    }
  } else {
    writeFileSync(target, out, 'utf8');
    written.push(`${locale}.json (${Object.keys(flat)}/${Object.keys(enFlat).length} keys translated)`);
  }
}

if (check) {
  console.log(stale ? `${stale} catalogue(s) stale` : 'all catalogues current');
} else {
  console.log(`wrote ${written.length} catalogue(s):\n  ${written.join('\n  ')}`);
  console.log(`\nen.json is the reference tree: ${Object.keys(enFlat).length} keys, ${manifest.authoritativeKeys.length} authoritative.`);
}
