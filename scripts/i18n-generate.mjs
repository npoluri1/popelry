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
      legal: 'कानूनी', askAi: 'AI से पूछें', becomeExpert: 'विशेषज्ञ बनें', product: 'उत्पाद', markets: 'भारत · सिंगापुर',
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
    privacy: {
      "title": "गोपनीयता और आपका डेटा",
      "subtitle": "अपने डेटा पर अधिकारों का प्रयोग करें — हमारे पास आपके बारे में जो कुछ है उसे डाउनलोड करें, या हमसे उसे मिटाने के लिए कहें।",
      "exportTitle": "अपना डेटा डाउनलोड करें",
      "exportDescription": "popelry के पास आपके बारे में मौजूद हर चीज़ की मशीन-पठनीय प्रति: आपका खाता, प्रोफ़ाइल, सहमति इतिहास, बुकिंग, संदेश और AI इंटरैक्शन।",
      "exportCta": "डेटा एक्सपोर्ट का अनुरोध करें",
      "exportWorking": "तैयार किया जा रहा है…",
      "exportSuccess": "आपका एक्सपोर्ट तैयार है। इसमें वह सब कुछ है जो popelry के पास आपके बारे में है।",
      "exportRequestId": "अनुरोध संदर्भ",
      "exportEmpty": "एक्सपोर्ट खाली आया है, जो नहीं होना चाहिए। कृपया सहायता से संपर्क करें।",
      "exportError": "हम आपका एक्सपोर्ट नहीं बना सके। कृपया फिर से कोशिश करें।",
      "eraseTitle": "मेरा खाता हटाएँ",
      "eraseDescription": "अपना खाता अनाम करें और हमारे सिस्टम से आपके व्यक्तिगत पहचानकर्ता हटाएँ।",
      "eraseWarning": "यह स्थायी है। आपकी प्रोफ़ाइल और व्यक्तिगत डेटा मिटा दिया जाता है। वित्तीय रिकॉर्ड — भुगतान, रिफ़ंड और इनवॉइस — बने रहते हैं, क्योंकि कर और लेखा कानून हमें उन्हें रखने के लिए बाध्य करता है।",
      "eraseCta": "मेरा खाता मिटाएँ",
      "eraseConfirm": "यह पूर्ववत नहीं किया जा सकता। क्या मेरा खाता अनाम करें और व्यक्तिगत डेटा मिटाएँ?",
      "eraseConfirmCta": "हाँ, मेरा खाता मिटाएँ",
      "eraseCancel": "रद्द करें",
      "eraseWorking": "प्रोसेस हो रहा है…",
      "eraseSuccess": "आपका खाता अनाम कर दिया गया है।",
      "eraseAlreadyDone": "आपका खाता पहले ही अनाम कर दिया गया था, इसलिए और कुछ करने को नहीं था।",
      "eraseRequestId": "अनुरोध संदर्भ",
      "eraseError": "हम आपके मिटाने के अनुरोध को संसाधित नहीं कर सके। कृपया फिर से कोशिश करें।",
      "disabledNotice": "इस वातावरण में गोपनीयता अनुरोध उपलब्ध नहीं हैं।"
    },
    signup: {
      "title": "विशेषज्ञ के रूप में शामिल होने के लिए आवेदन करें",
      "subtitle": "चार चरण। आप रुक कर फिर आ सकते हैं — आपने जो कुछ भी सहेजा है वह रहता है।",
      "progressLabel": "आवेदन के चरण",
      "progress": "{total} में से {done} चरण सहेजे गए।",
      "save": "सहेजें और आगे बढ़ें",
      "saving": "सहेजा जा रहा है…",
      "submit": "समीक्षा के लिए भेजें",
      "submitting": "भेजा जा रहा है…",
      "saveError": "यह चरण सहेजा नहीं जा सका।",
      "submitError": "आपका आवेदन जमा नहीं हो सका।",
      "needOneVerification": "कम से कम एक प्रकार का सत्यापन चुनें।",
      "addSlot": "एक और समय-सारणी जोड़ें",
      "removeSlot": "यह समय-सारणी हटाएँ",
      "disabledNotice": "इस वातावरण में विशेषज्ञ आवेदन उपलब्ध नहीं हैं।",
      "submittedTitle": "आवेदन प्राप्त हुआ",
      "submittedLead": "एक समीक्षक आपके प्रमाण जाँचेगा। स्वीकृति के बाद आपकी सूची बनेगी।",
      "reference": "संदर्भ",
      "steps": {
        "profile": "प्रोफ़ाइल",
        "credentials": "प्रमाण",
        "services": "सेवाएँ",
        "availability": "उपलब्धता"
      },
      "fields": {
        "displayName": "पूरा नाम",
        "headline": "व्यावसायिक शीर्षक",
        "experienceYears": "अनुभव के वर्ष",
        "verificationTypes": "हम क्या सत्यापित कर सकते हैं?",
        "pricingModel": "आप कैसे शुल्क लगाते हैं?",
        "pricePerMinute": "प्रति मिनट शुल्क",
        "fixedPrice": "निश्चित शुल्क",
        "slots": "आप कब उपलब्ध हैं?",
        "day": "दिन",
        "startTime": "शुरू",
        "endTime": "समाप्त",
        "timezone": "समय क्षेत्र"
      },
      "hints": {
        "years": "0 से 60 के बीच।",
        "minorUnits": "सबसे छोटी मुद्रा इकाई में — INR के लिए पैसे, SGD के लिए सेंट।"
      },
      "verification": {
        "identity": "सरकारी फोटो पहचान पत्र",
        "qualification": "व्यावसायिक लाइसेंस या योग्यता",
        "experience": "रोज़गार या संदर्भ इतिहास"
      },
      "pricing": {
        "perMinute": "प्रति मिनट",
        "fixed": "प्रति परामर्श निश्चित शुल्क",
        "both": "दोनों"
      },
      "weekdays": {
        "sunday": "रविवार",
        "monday": "सोमवार",
        "tuesday": "मंगलवार",
        "wednesday": "बुधवार",
        "thursday": "गुरुवार",
        "friday": "शुक्रवार",
        "saturday": "शनिवार"
      }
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
      legal: 'చట్టపరంగా', askAi: 'AI ను అడగండి', becomeExpert: 'నిపుణుడిగా చేరండి', product: 'ఉత్పత్తి', markets: 'భారత్ · సింగపూర్',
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
    privacy: {
      "title": "గోప్యత మరియు మీ డేటా",
      "subtitle": "మీ డేటా హక్కులను వినియోగించండి — మీ గురించి మేము కలిగి ఉన్నదాన్ని డౌన్‌లోడ్ చేయండి, లేదా దాన్ని తొలగించమంటి చెప్పండి.",
      "exportTitle": "మీ డేటాను డౌన్‌లోడ్ చేయండి",
      "exportDescription": "popelryలో మీ గురించి ఉన్న అన్నీ యంత్రి-చదవగల నకలు: మీ ఖాతా, ప్రొఫైల్, సమ్మతి చరిత్ర, బుకింగ్‌లు, సందేశాలు మరియు AI పరస్పర చర్యలు.",
      "exportCta": "డేటా ఎక్స్‌పోర్ట్ అనురోధించండి",
      "exportWorking": "సిద్ధమవుతోంది…",
      "exportSuccess": "మీ ఎక్స్‌పోర్ట్ సిద్ధంగా ఉంది. ఇందులో popelryలో మీ గురించి ఉన్న అన్నీ ఉంది.",
      "exportRequestId": "అనురోధ సూచన",
      "exportEmpty": "ఎక్స్‌పోర్ట్ ఖాళీగా వచ్చింది, అది ఉండకూడదు. దయచేసి సహాయాన్ని సంప్రదించండి.",
      "exportError": "మేము మీ ఎక్స్‌పోర్ట్‌ను సృష్టించలేకపోయాము. దయచేసి మళ్ళీ ప్రయత్నించండి.",
      "eraseTitle": "నా ఖాతాను తొలగించండి",
      "eraseDescription": "మీ ఖాతాను అనామీయంగా చేసి, మా వ్యవస్థల నుండి మీ వ్యక్తిగత గుర్తింపులను తొలగించండి.",
      "eraseWarning": "ఇది శాశ్వరం. మీ ప్రొఫైల్ మరియు వ్యక్తిగత డేటా తొలగించబడుతాయి. ఆర్థిక రికార్డులు — చెల్లింపులు, రీఫండ్‌లు మరియు ఇన్‌వాయిస్‌లు — పన్ను మరియు లెక్కింగ్ చట్టం మేము వాటిని ఉంచాలని ఆశిస్తుంది కాబట్టి ఉంచబడతాయి.",
      "eraseCta": "నా ఖాతాను తొలగించు",
      "eraseConfirm": "దీనిని తిరిగి వెనుకకు తీసుకోలేరు. నా ఖాతాను అనామీయంగా చేసి వ్యక్తిగత డేటాను తొలగించాలా?",
      "eraseConfirmCta": "అవును, నా ఖాతాను తొలగించు",
      "eraseCancel": "రద్దు",
      "eraseWorking": "ప్రాసెస్ అవుతోంది…",
      "eraseSuccess": "మీ ఖాతా అనామీయంగా చేయబడింది.",
      "eraseAlreadyDone": "మీ ఖాతా ఇప్పటికే అనామీయంగా చేయబడింది, కాబట్టి మరేమీ చేయాల్సిన అవసరం లేదు.",
      "eraseRequestId": "అనురోధ సూచన",
      "eraseError": "మేము మీ తొలగింపు అనురోధను ప్రాసెస్ చేయలేకపోయాము. దయచేసి మళ్ళీ ప్రయత్నించండి.",
      "disabledNotice": "ఈ పరిసరాలలో గోప్యత అనురోధలు అందుబాటులో లేవు."
    },
    signup: {
      "title": "నిపుణుడిగా చేరడానికి దరఖాస్తు చేయండి",
      "subtitle": "నాలుగు దశలు. మీరు ఆపి మళ్ళీ రావచ్చు — మీరు సేవ్ చేసినదంతా ఉంటుంది.",
      "progressLabel": "దరఖాస్తు దశలు",
      "progress": "{total} లో {done} దశలు సేవ్ అయ్యాయి.",
      "save": "సేవ్ చేసి కొనసాగించండి",
      "saving": "సేవ్ అవుతోంది…",
      "submit": "సమీక్ష కోసం సమర్పించండి",
      "submitting": "సమర్పిస్తోంది…",
      "saveError": "ఈ దశను సేవ్ చేయలేకపోయాము.",
      "submitError": "మీ దరఖాస్తును సమర్పించలేకపోయాము.",
      "needOneVerification": "కనీసం ఒక రకమైన ధృవీకరణను ఎంచుకోండి.",
      "addSlot": "మరో సమయ స్లాట్ జోడించండి",
      "removeSlot": "ఈ సమయ స్లాట్ తీసివేయండి",
      "disabledNotice": "ఈ పరిసరాలలో నిపుణ అనురోధలు అందుబాటులో లేవు.",
      "submittedTitle": "దరఖాస్తు అందుకోబడింది",
      "submittedLead": "ఒక సమీక్షకుడు మీ ఉపాధి పత్రాలను తనిఖీ చేస్తారు. ఆమె ఆమోదించిన తర్వాత మీరు జాబితాలో చేరుస్తారు.",
      "reference": "సూచన",
      "steps": {
        "profile": "ప్రొఫైల్",
        "credentials": "ఉపాధి పత్రాలు",
        "services": "సేవలు",
        "availability": "లభ్యత"
      },
      "fields": {
        "displayName": "పూర్తి పేరు",
        "headline": "వృత్తిపరమైన శీర్షిక",
        "experienceYears": "అనుభవ సంవత్సరాలు",
        "verificationTypes": "మేము ఏది ధృవీకరించగలం?",
        "pricingModel": "మీరు ఎలా ఛార్జీ చేస్తారు?",
        "pricePerMinute": "నిమిషానికి ధర",
        "fixedPrice": "నిర్ధిత ధర",
        "slots": "మీరు ఎప్పుడు అందుబాటులో ఉంటారు?",
        "day": "రోజు",
        "startTime": "ప్రారంభం",
        "endTime": "ముగింపు",
        "timezone": "టైం‌జోన్"
      },
      "hints": {
        "years": "0 నుండి 60 వరకు.",
        "minorUnits": "చిన్న కరెన్సీ యూనిట్‌లో — INR కోసం పైసా, SGD కోసం సెంట్."
      },
      "verification": {
        "identity": "ప్రభుత్వ ఫోటో గుర్తింపు పత్రం",
        "qualification": "వృత్తిపరమైన లైసెన్స్ లేదా అర్హత",
        "experience": "ఉద్యోగం లేదా సూచన చరిత్ర"
      },
      "pricing": {
        "perMinute": "నిమిషానికి",
        "fixed": "సలహా సమయానికి నిర్ధిత ధర",
        "both": "రెండు"
      },
      "weekdays": {
        "sunday": "ఆదివారం",
        "monday": "సోమవారం",
        "tuesday": "మంగళవారం",
        "wednesday": "బుధవారం",
        "thursday": "గురువారం",
        "friday": "శుక్రవారం",
        "saturday": "శనివారం"
      }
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
      legal: 'சட்டம்', askAi: 'AI-ஐக் கேளுங்கள்', becomeExpert: 'நிபுணராக சேருங்கள்', product: 'தயாரிப்பு', markets: 'இந்தியா · சிங்கப்பூர்',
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
    privacy: {
      "title": "தனியுரிமை மற்றும் உங்கள் தரவு",
      "subtitle": "உங்கள் தரவு உரிமைகளைப் பயன்படுத்துங்கள் — உங்களைப் பற்றி எங்களிடம் உள்ளதைத் தவிர்க்கவும், அல்லது அதை நீக்கச் சொல்லவும்.",
      "exportTitle": "உங்கள் தரவைத் தவிர்க்கவும்",
      "exportDescription": "popelry-இல் உங்களைப் பற்றி உள்ள அனைத்தையும் இயந்தி-வாசிக்கக்கூடிய நகல்: உங்கள் கணக்கு, சுயவிவரம், ஒப்புதல் வரலாறு, முன்பதிவுகள், செய்திகள் மற்றும் AI தொடர்புகள்.",
      "exportCta": "தரவு ஏற்றுமதி கோரவும்",
      "exportWorking": "தயாரிக்கப்படுகிறது…",
      "exportSuccess": "உங்கள் ஏற்றுமதி தயாராக உள்ளது. அது popelry-இல் உங்களைப் பற்றி உள்ள அனைத்தையும் உள்ளடக்கியுள்ளது.",
      "exportRequestId": "கோரிக்கை குறிப்பு",
      "exportEmpty": "ஏற்றுமதி காலியாக வந்தது, அது இருக்கக்கூடாது. தயவுசெய்து ஆதரவைத் தொடர்புபடுத்தவும்.",
      "exportError": "உங்கள் ஏற்றுமதியை உருவாக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
      "eraseTitle": "எனது கணக்கை நீக்கவும்",
      "eraseDescription": "உங்கள் கணக்கை அடையாளமற்றதாக்கி, எங்கள் அமைப்புகளிலிருந்து உங்கள் தனிப்பட்ட அடையாளக் குறியீடுகளை அகற்றவும்.",
      "eraseWarning": "இது நிர்யாதமானது. உங்கள் சுயவிவரமும் தனிப்பட்ட தரவும் நீக்கப்படும். நிதி பதிவுகள் — கட்டணம், திரும்பம் மற்றும் பொருள் — வரி மற்றும் கணக்காள்கைச் சட்டம் எங்களை அவற்றை வைத்திருக்கச் சொல்வதால் அவை தக்கவைக்கப்படும்.",
      "eraseCta": "எனது கணக்கை நீக்கு",
      "eraseConfirm": "இதைச் செய்ய முடியாது. எனது கணக்கை அடையாளமற்றதாக்கி தனிப்பட்ட தரவை நீக்கவா?",
      "eraseConfirmCta": "ஆம், எனது கணக்கை நீக்கு",
      "eraseCancel": "ரத்து",
      "eraseWorking": "செயலாக்கப்படுகிறது…",
      "eraseSuccess": "உங்கள் கணக்கு அடையாளமற்றதாக்கப்பட்டுவிட்டது.",
      "eraseAlreadyDone": "உங்கள் கணக்கு ஏற்கனவே அடையாளமற்றதாக்கப்பட்டிருந்தது, எனவே மேலும் எதுவும் செய்யத் தேவையில்லை.",
      "eraseRequestId": "கோரிக்கை குறிப்பு",
      "eraseError": "உங்கள் நீக்கும் கோரிக்கையைச் செயலாக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
      "disabledNotice": "இந்தச் சூழலில் தனியுரிமை கோரிக்கைகள் கிடைக்கவில்லை."
    },
    signup: {
      "title": "வல்லுநராக இணைய விண்ணப்பிக்கவும்",
      "subtitle": "நான்கு படிகள். நீங்கள் நிறுத்திவிட்டு மீண்டும் வரலாம் — நீங்கள் சேமித்த அனைத்தும் தக்கவைக்கப்படும்.",
      "progressLabel": "விண்ணப்பிக் கட்டங்கள்",
      "progress": "{total} இல் {done} கட்டங்கள் சேமிக்கப்பட்டன.",
      "save": "சேமித்து தொடரவும்",
      "saving": "சேமிக்கப்படுகிறது…",
      "submit": "மறுஆய்வுக்கு அனுப்பவும்",
      "submitting": "அனுப்பப்படுகிறது…",
      "saveError": "இந்தக் கட்டத்தைச் சேமிக்க முடியவில்லை.",
      "submitError": "உங்கள் விண்ணப்பத்தை அனுப்ப முடியவில்லை.",
      "needOneVerification": "குறைந்தது ஒரு வகையான சரிபார்ப்பைத் தேர்ந்தெடுக்கவும்.",
      "addSlot": "மேலும் ஒரு நேர இடைவெளியைச் சேர்க்கவும்",
      "removeSlot": "இந்த நேர இடைவெளியை அகற்றவும்",
      "disabledNotice": "இந்தச் சூழலில் வல்லுநர் விண்ணப்பங்கள் கிடைக்கவில்லை.",
      "submittedTitle": "விண்ணப்பம் பெறப்பட்டது",
      "submittedLead": "ஒரு மறுஆய்வாளர் உங்கள் சான்றுகளைச் சரிபார்க்கிறார். அவர் ஒப்புதல் அளித்த பிறகு நீங்கள் பட்டியலிடப்படுவீர்கள்.",
      "reference": "குறிப்பு",
      "steps": {
        "profile": "சுயவிவரம்",
        "credentials": "சான்றுகள்",
        "services": "சேவைகள்",
        "availability": "கிடைக்கும் நேரம்"
      },
      "fields": {
        "displayName": "முழுப் பெயர்",
        "headline": "தொழில்துறைத் தலைப்பு",
        "experienceYears": "அனுபவ ஆண்டுகள்",
        "verificationTypes": "எதைச் சரிபார்க்கலாம்?",
        "pricingModel": "நீங்கள் எப்படி கட்டணம் விதிக்கிறீர்கள்?",
        "pricePerMinute": "நிமிடத்துக்கான கட்டணம்",
        "fixedPrice": "நிலையான கட்டணம்",
        "slots": "எப்போது கிடைக்கும்?",
        "day": "நாள்",
        "startTime": "தொடக்கம்",
        "endTime": "முடிவு",
        "timezone": "நேர மண்டலம்"
      },
      "hints": {
        "years": "0 முதல் 60 வரை.",
        "minorUnits": "சிறிய பணத் துண்டில் — INR க்கு பைசா, SGD க்கு சென்ட்."
      },
      "verification": {
        "identity": "அரசு புகைப்பட அடையாள அட்டை",
        "qualification": "தொழில்துறை உரிமம் அல்லது தகுதி",
        "experience": "பணி அல்லது பரிந்துரை வரலாறு"
      },
      "pricing": {
        "perMinute": "நிமிடத்துக்கு",
        "fixed": "ஒரு ஆலோசனைக்கு நிலையான கட்டணம்",
        "both": "இரண்டும்"
      },
      "weekdays": {
        "sunday": "ஞாயிறு",
        "monday": "திங்கட்கிழமை",
        "tuesday": "செவ்வாய்க்கிழமை",
        "wednesday": "புதன்கிழமை",
        "thursday": "வியாழக்கிழமை",
        "friday": "வெள்ளிக்கிழமை",
        "saturday": "சனிக்கிழமை"
      }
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
      legal: '法律', askAi: '询问 AI', becomeExpert: '成为专家', product: '产品', markets: '印度 · 新加坡',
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
    privacy: {
      "title": "隐私与你的数据",
      "subtitle": "行使你的数据主体权利——下载我们持有的关于你的全部数据，或要求我们将其删除。",
      "exportTitle": "下载你的数据",
      "exportDescription": "popelry 持有的关于你的全部信息的机器可读副本：你的账户、个人资料、同意记录、预约、消息和 AI 交互。",
      "exportCta": "申请数据导出",
      "exportWorking": "正在生成…",
      "exportSuccess": "你的导出已准备好。其中包含 popelry 持有的关于你的全部信息。",
      "exportRequestId": "请求编号",
      "exportEmpty": "导出内容为空，这不应发生。请联系客服。",
      "exportError": "我们无法生成你的导出。请重试。",
      "eraseTitle": "删除我的账户",
      "eraseDescription": "对你的账户进行匿名化处理，并从我们的系统中移除你的个人标识符。",
      "eraseWarning": "此操作不可逆。你的个人资料和个人数据将被删除。财务记录——支付、退款和发票——将予保留，因为税务和会计法规要求我们保存这些记录。",
      "eraseCta": "删除我的账户",
      "eraseConfirm": "此操作无法撤销。是否对我的账户进行匿名化处理并删除我的个人数据？",
      "eraseConfirmCta": "是的，删除我的账户",
      "eraseCancel": "取消",
      "eraseWorking": "正在处理…",
      "eraseSuccess": "你的账户已被匿名化。",
      "eraseAlreadyDone": "你的账户此前已被匿名化，因此无需进一步处理。",
      "eraseRequestId": "请求编号",
      "eraseError": "我们无法处理你的删除请求。请重试。",
      "disabledNotice": "此环境中无法使用隐私请求。"
    },
    signup: {
      "title": "申请成为专家",
      "subtitle": "四个步骤。你可以随时中断并返回——已保存的内容都会保留。",
      "progressLabel": "申请步骤",
      "progress": "已保存 {total} 步中的 {done} 步。",
      "save": "保存并继续",
      "saving": "正在保存…",
      "submit": "提交审核",
      "submitting": "正在提交…",
      "saveError": "无法保存此步骤。",
      "submitError": "无法提交你的申请。",
      "needOneVerification": "请至少选择一种验证方式。",
      "addSlot": "添加另一个时段",
      "removeSlot": "删除此时段",
      "disabledNotice": "此环境中无法使用专家申请。",
      "submittedTitle": "申请已收到",
      "submittedLead": "审核人员将核验你的资质。批准后你会被列入名录。",
      "reference": "编号",
      "steps": {
        "profile": "个人资料",
        "credentials": "资质证明",
        "services": "服务",
        "availability": "可预约时间"
      },
      "fields": {
        "displayName": "全名",
        "headline": "职业头衔",
        "experienceYears": "从业年限",
        "verificationTypes": "我们可以核验哪些内容？",
        "pricingModel": "你如何收费？",
        "pricePerMinute": "每分钟价格",
        "fixedPrice": "固定价格",
        "slots": "你何时有空？",
        "day": "星期",
        "startTime": "开始",
        "endTime": "结束",
        "timezone": "时区"
      },
      "hints": {
        "years": "0 至 60 之间。",
        "minorUnits": "以最小货币单位填写——INR 为分，SGD 为分。"
      },
      "verification": {
        "identity": "政府签发的带照片身份证件",
        "qualification": "执业许可或专业资格",
        "experience": "工作经历或推荐人"
      },
      "pricing": {
        "perMinute": "按分钟",
        "fixed": "每次咨询固定价格",
        "both": "两者都用"
      },
      "weekdays": {
        "sunday": "星期日",
        "monday": "星期一",
        "tuesday": "星期二",
        "wednesday": "星期三",
        "thursday": "星期四",
        "friday": "星期五",
        "saturday": "星期六"
      }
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
      legal: 'Undang-undang', askAi: 'Tanya AI', becomeExpert: 'Jadi pakar', product: 'Produk', markets: 'India · Singapura',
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
    privacy: {
      "title": "Privasi & data anda",
      "subtitle": "Guna hak data subjek anda — muat turun apa yang kami simpan tentang anda, atau minta kami memadamnya.",
      "exportTitle": "Muat turun data anda",
      "exportDescription": "Salinan boleh dibaca mesin bagi semua yang popelry simpan tentang anda: akaun, profil, sejarah kebenaran, tempahan, mesej dan interaksi AI.",
      "exportCta": "Mohon eksport data",
      "exportWorking": "Menyediakan…",
      "exportSuccess": "Eksport anda sudah siap. Ia mengandungi semua yang popelry simpan tentang anda.",
      "exportRequestId": "Rujukan permintaan",
      "exportEmpty": "Eksport kembali kosong, yang tidak sepatutnya berlaku. Sila hubungi sokongan.",
      "exportError": "Kami tidak dapat menyediakan eksport anda. Sila cuba lagi.",
      "eraseTitle": "Padam akaun saya",
      "eraseDescription": "Nyahnamakan akaun anda dan buang pengenali peribadi daripada sistem kami.",
      "eraseWarning": "Ini adalah kekal. Profil dan data peribadi anda dipadam. Rekod kewangan — bayaran, bayaran balik dan invois — dikekalkan, kerana undang-undang cukai dan perakaunan mewajibkan kami menyimpannya.",
      "eraseCta": "Padam akaun saya",
      "eraseConfirm": "Tindakan ini tidak boleh dibatalkan. Nyahnamakan akaun saya dan padam data peribadi saya?",
      "eraseConfirmCta": "Ya, padam akaun saya",
      "eraseCancel": "Batal",
      "eraseWorking": "Memproses…",
      "eraseSuccess": "Akaun anda telah dinyahnamakan.",
      "eraseAlreadyDone": "Akaun anda telah pun dinyahnamakan, jadi tiada apa lagi perlu dilakukan.",
      "eraseRequestId": "Rujukan permintaan",
      "eraseError": "Kami tidak dapat memproses permintaan pemadaman anda. Sila cuba lagi.",
      "disabledNotice": "Permintaan privasi tidak tersedia dalam persekitaran ini."
    },
    signup: {
      "title": "Mohon menjadi ahli",
      "subtitle": "Empat langkah. Anda boleh berhenti dan kembali — semua yang anda simpan akan kekal.",
      "progressLabel": "Langkah permohonan",
      "progress": "{done} daripada {total} langkah telah disimpan.",
      "save": "Simpan dan teruskan",
      "saving": "Menyimpan…",
      "submit": "Hantar untuk semakan",
      "submitting": "Menghantar…",
      "saveError": "Langkah itu tidak dapat disimpan.",
      "submitError": "Permohonan anda tidak dapat dihantar.",
      "needOneVerification": "Pilih sekurang-kurangnya satu jenis pengesahan.",
      "addSlot": "Tambah slot lain",
      "removeSlot": "Buang slot ini",
      "disabledNotice": "Permohonan ahli tidak tersedia dalam persekitaran ini.",
      "submittedTitle": "Permohonan diterima",
      "submittedLead": "Penyemak akan memeriksa kelayakan anda. Anda akan disenaraikan selepas mereka meluluskannya.",
      "reference": "Rujukan",
      "steps": {
        "profile": "Profil",
        "credentials": "Kelayakan",
        "services": "Perkhidmatan",
        "availability": "Ketersediaan"
      },
      "fields": {
        "displayName": "Nama penuh",
        "headline": "Gelaran profesional",
        "experienceYears": "Tahun pengalaman",
        "verificationTypes": "Apa yang boleh kami sahkan?",
        "pricingModel": "Bagaimana anda menetapkan harga?",
        "pricePerMinute": "Harga semasa minit",
        "fixedPrice": "Harga tetap",
        "slots": "Bila anda tersedia?",
        "day": "Hari",
        "startTime": "Mula",
        "endTime": "Tamat",
        "timezone": "Zon waktu"
      },
      "hints": {
        "years": "Antara 0 dan 60.",
        "minorUnits": "Dalam unit mata wangan terkecil — paisa untuk INR, sen untuk SGD."
      },
      "verification": {
        "identity": "Kad pengenalan rasmi dengan foto",
        "qualification": "Lesen atau kelayakan profesional",
        "experience": "Sejarah pekerjaan atau rujukan"
      },
      "pricing": {
        "perMinute": "Semasa minit",
        "fixed": "Harga tetap setiap perundingan",
        "both": "Kedua-duanya"
      },
      "weekdays": {
        "sunday": "Ahad",
        "monday": "Isnin",
        "tuesday": "Selasa",
        "wednesday": "Rabu",
        "thursday": "Khamis",
        "friday": "Jumaat",
        "saturday": "Sabtu"
      }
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
