-- =====================================================================
-- V2: Seed translations for Wave 1 categories and reference data.
--
-- Note the key/value split. Nothing in the application stores "Home Services"
-- as a display string — it stores category.home_services and maps per language.
-- A missing language falls back to en rather than rendering a raw key.
-- =====================================================================

INSERT INTO translations (key, language_code, value) VALUES
  -- Category names
  ('category.ai_technology',        'en', 'AI & Technology'),
  ('category.ai_technology',        'hi', 'एआई और प्रौद्योगिकी'),
  ('category.ai_technology',        'te', 'ఏఐ మరియు టెక్నాలజీ'),
  ('category.ai_technology',        'ta', 'ஏஐ மற்றும் தொழில்நுட்பம்'),
  ('category.ai_technology',        'zh', '人工智能与技术'),
  ('category.ai_technology',        'ms', 'AI & Teknologi'),

  ('category.career_education',     'en', 'Career & Education'),
  ('category.career_education',     'hi', 'करियर और शिक्षा'),
  ('category.career_education',     'te', 'కెరీర్ మరియు విద్య'),
  ('category.career_education',     'ta', 'வேலைவாய்ப்பு மற்றும் கல்வி'),
  ('category.career_education',     'zh', '职业与教育'),
  ('category.career_education',     'ms', 'Karier & Pendidikan'),

  ('category.home_services',        'en', 'Home Services'),
  ('category.home_services',        'hi', 'घरेलू सेवाएँ'),
  ('category.home_services',        'te', 'గృహ సేవలు'),
  ('category.home_services',        'ta', 'வீட்டு சேவைகள்'),
  ('category.home_services',        'zh', '家居服务'),
  ('category.home_services',        'ms', 'Perkhidmatan Rumah'),

  ('category.auto',                 'en', 'Auto'),
  ('category.auto',                 'hi', 'ऑटो'),
  ('category.auto',                 'te', 'ఆటో'),
  ('category.auto',                 'ta', 'ஆட்டோ'),
  ('category.auto',                 'zh', '汽车'),
  ('category.auto',                 'ms', 'Automotif'),

  ('category.fashion_interior',     'en', 'Fashion & Interior'),
  ('category.fashion_interior',     'hi', 'फ़ैशन और इंटीरियर'),
  ('category.fashion_interior',     'te', 'ఫ్యాషన్ మరియు ఇంటీరియర్'),
  ('category.fashion_interior',     'ta', 'ஃபேஷன் மற்றும் அக வடிவமைப்பு'),
  ('category.fashion_interior',     'zh', '时尚与室内设计'),
  ('category.fashion_interior',     'ms', 'Fesyen & Dalaman'),

  -- Legal and safety text. Never silently translated — the original is always shown.
  ('legal.terms',                   'en', 'Terms of Service'),
  ('legal.terms',                   'hi', 'सेवा की शर्तें'),
  ('legal.terms',                   'te', 'సేవా నిబంధనలు'),
  ('legal.terms',                   'ta', 'சேவை விதிமுறைகள்'),

  ('legal.privacy',                 'en', 'Privacy Policy'),
  ('legal.privacy',                 'hi', 'गोपनीयता नीति'),
  ('legal.privacy',                 'te', 'గోప్యతా విధానం'),
  ('legal.privacy',                 'ta', 'தனியுரிமைக் கொள்கை'),

  ('legal.refund_policy',           'en', 'Refund Policy'),
  ('legal.refund_policy',           'hi', 'धनवापसी नीति'),
  ('legal.refund_policy',           'te', 'రీఫండ్ విధానం'),
  ('legal.refund_policy',           'ta', 'ரீபண்டு கொள்கை'),

  ('legal.cancellation_policy',     'en', 'Cancellation Policy'),
  ('legal.cancellation_policy',     'hi', 'रद्दीकरण नीति'),
  ('legal.cancellation_policy',     'te', 'రద్దు చేయడం విధానం'),
  ('legal.cancellation_policy',     'ta', 'ரத்து கொள்கை'),

  -- Mandatory AI disclosure. FSD 8.8: customers must always know when they talk to AI.
  ('disclosure.ai_assistant',       'en', 'You are chatting with an AI assistant'),
  ('disclosure.ai_assistant',       'hi', 'आप एक AI सहायक से बात कर रहे हैं'),
  ('disclosure.ai_assistant',       'te', 'మీరు AI సహాయకుడితో మాట్లాడుతున్నారు'),
  ('disclosure.ai_assistant',       'ta', 'நீங்கள் AI உதவியாளருடன் பேசுகிறீர்கள்'),

  ('disclosure.human_expert',       'en', 'Human expert'),
  ('disclosure.human_expert',       'hi', 'मानव विशेषज्ञ'),
  ('disclosure.human_expert',       'te', 'మానవ నిపుణుడు'),
  ('disclosure.human_expert',       'ta', 'மனித நிபுணர்'),

  -- Off-platform protection warning
  ('safety.offplatform_warning',    'en', 'For your protection, keep payment and communication on the platform'),
  ('safety.offplatform_warning',    'hi', 'आपकी सुरक्षा के लिए, भुगतान और संवाद प्लेटफ़ॉर्म पर ही रखें'),
  ('safety.offplatform_warning',    'te', 'మీ భద్రత కోసం, చెల్లింపు మరియు సంభాషణను ప్లాట్‌ఫారమ్‌లోనే ఉంచండి'),
  ('safety.offplatform_warning',    'ta', 'உங்கள் பாதுகாப்பிற்காக, கட்டணம் மற்றும் தொடர்புகளை தளத்திலேயே வைத்திருங்கள்'),

  -- Emergency. The platform does not impersonate emergency services.
  ('safety.emergency_title',        'en', 'This looks like an emergency'),
  ('safety.emergency_title',        'hi', 'यह आपातकाल जैसा लगता है'),
  ('safety.emergency_title',        'te', 'ఇది అత్యవసర పరిస్థితి'),
  ('safety.emergency_title',        'ta', 'இது அவசர நிலை போல் தெரிகிறது')
ON CONFLICT (key, language_code) DO NOTHING;

-- Subcategories for Wave 1.
INSERT INTO subcategories (category_id, key, sort_order)
SELECT id, 'AI_CONSULTING', 10 FROM categories WHERE key = 'AI_TECHNOLOGY';

INSERT INTO subcategories (category_id, key, sort_order)
SELECT id, 'CAREER_COACHING', 10 FROM categories WHERE key = 'CAREER_EDUCATION';

INSERT INTO subcategories (category_id, key, sort_order)
SELECT id, 'RESUME_REVIEW', 20 FROM categories WHERE key = 'CAREER_EDUCATION';

-- Skills taxonomy backing the matching engine.
INSERT INTO skills (key, name_key, category_id) VALUES
  ('python',            'skill.python',            (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('java',              'skill.java',              (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('machine_learning',  'skill.machine_learning',  (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('llm_agents',        'skill.llm_agents',        (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('cloud_aws',         'skill.cloud_aws',         (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('devops',            'skill.devops',            (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('cybersecurity',     'skill.cybersecurity',     (SELECT id FROM categories WHERE key = 'AI_TECHNOLOGY')),
  ('career_coaching',   'skill.career_coaching',   (SELECT id FROM categories WHERE key = 'CAREER_EDUCATION')),
  ('resume_review',     'skill.resume_review',     (SELECT id FROM categories WHERE key = 'CAREER_EDUCATION')),
  ('interview_prep',    'skill.interview_prep',    (SELECT id FROM categories WHERE key = 'CAREER_EDUCATION'));
