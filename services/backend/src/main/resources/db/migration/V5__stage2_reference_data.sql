-- =====================================================================
-- V5: Stage 2 reference data — subcategories, skills, services, and the
-- translations they resolve through.
--
-- WHAT WAS ACTUALLY MISSING
--
-- V2 seeded three subcategories (AI_CONSULTING under AI_TECHNOLOGY,
-- CAREER_COACHING and RESUME_REVIEW under CAREER_EDUCATION) and ten skills,
-- all of them technology or career. V4 then seeded services by joining
-- `subcategories` on key.
--
-- The join is the reason this migration exists. It is correct SQL, and it
-- meant three of the five Wave 1 categories — HOME_SERVICES, AUTO and
-- FASHION_INTERIOR — silently received nothing, because no subcategory for
-- them had ever been created. The catalogue looked configured: five
-- categories appeared in browse, three of them with no leaves and no
-- services, and nothing failed. A seed whose result depends on rows another
-- migration was supposed to create fails quietly, and quiet is the expensive
-- part.
--
-- So this migration completes the reference data: the missing subcategories,
-- the missing skills (all ten existing skills were technology or career, so
-- an electrician could not declare a skill and the matching engine had
-- nothing to match on), the services under the new subcategories, and the
-- translations all of it resolves through.
--
-- Ordered parents-first, and every statement guarded, so re-running against
-- an already-populated database is a no-op rather than a duplicate-key
-- error. V4 is not edited: it has already been applied to developer
-- databases, and Flyway validates its checksum on every start — editing an
-- applied migration makes the next boot fail with a checksum mismatch, which
-- is a confusing error for whoever did not make the change.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Subcategories for the categories that have none. A category with no
-- subcategories and no services is a title in a list that leads nowhere, and
-- it is also a gap in the AI platform's vocabulary: the intake agent
-- classifies against catalog keys, so a category it cannot subdivide is one
-- it can only ever answer vaguely about.
-- ---------------------------------------------------------------------
INSERT INTO subcategories (category_id, key, sort_order)
SELECT c.id, v.key, v.sort_order
FROM (VALUES
  ('AI_TECHNOLOGY',    'AI_CONSULTING',     10),
  ('AI_TECHNOLOGY',    'MACHINE_LEARNING',  20),
  ('AI_TECHNOLOGY',    'CLOUD_DEVOPS',      30),
  ('CAREER_EDUCATION', 'RESUME_REVIEW',     10),
  ('CAREER_EDUCATION', 'CAREER_COACHING',   20),
  ('CAREER_EDUCATION', 'STUDY_ABROAD',      30),
  ('HOME_SERVICES',    'ELECTRICAL',        10),
  ('HOME_SERVICES',    'PLUMBING',          20),
  ('HOME_SERVICES',    'APPLIANCE_REPAIR',  30),
  ('AUTO',             'CAR_SERVICE',       10),
  ('AUTO',             'CAR_REPAIR',        20),
  ('FASHION_INTERIOR', 'PERSONAL_STYLING',  10),
  ('FASHION_INTERIOR', 'INTERIOR_DESIGN',   20)
) AS v(category_key, key, sort_order)
JOIN categories c ON c.key = v.category_key
WHERE NOT EXISTS (
  SELECT 1 FROM subcategories existing
  WHERE existing.category_id = c.id AND existing.key = v.key
);

-- ---------------------------------------------------------------------
-- Services: what is actually delivered and priced.
--
-- Distinct from subcategories on purpose. "Resume review" is a topic a
-- customer browses; "ATS keyword review" is a line item with a duration and
-- a price. Conflating them means every price change is a schema change.
-- ---------------------------------------------------------------------
INSERT INTO services (subcategory_id, key, description_key, requires_onsite)
SELECT s.id, v.key, v.description_key, v.requires_onsite
FROM (VALUES
  ('AI_CONSULTING',      'ai_architecture_review', 'service.ai_architecture_review', FALSE),
  ('AI_CONSULTING',      'llm_integration',        'service.llm_integration',        FALSE),
  ('MACHINE_LEARNING',   'model_evaluation',       'service.model_evaluation',       FALSE),
  ('CLOUD_DEVOPS',       'aws_cost_audit',         'service.aws_cost_audit',         FALSE),
  ('RESUME_REVIEW',      'ats_keyword_review',     'service.ats_keyword_review',     FALSE),
  ('RESUME_REVIEW',      'portfolio_review',       'service.portfolio_review',       FALSE),
  ('CAREER_COACHING',    'career_roadmap',         'service.career_roadmap',         FALSE),
  ('CAREER_COACHING',    'interview_preparation',  'service.interview_preparation',  FALSE),
  ('STUDY_ABROAD',       'sop_review',             'service.sop_review',             FALSE),
  ('ELECTRICAL',         'wiring_safety_check',    'service.wiring_safety_check',    TRUE),
  ('PLUMBING',           'leak_repair',            'service.leak_repair',            TRUE),
  ('APPLIANCE_REPAIR',   'ac_service',             'service.ac_service',             TRUE),
  ('CAR_SERVICE',        'pre_purchase_inspection','service.pre_purchase_inspection',TRUE),
  ('CAR_SERVICE',        'periodic_maintenance',   'service.periodic_maintenance',   TRUE),
  ('CAR_REPAIR',         'engine_diagnosis',       'service.engine_diagnosis',       TRUE),
  ('PERSONAL_STYLING',   'wardrobe_audit',         'service.wardrobe_audit',         FALSE),
  ('INTERIOR_DESIGN',    'room_layout_plan',       'service.room_layout_plan',       FALSE)
) AS v(subcategory_key, key, description_key, requires_onsite)
JOIN subcategories s ON s.key = v.subcategory_key
WHERE NOT EXISTS (
  SELECT 1 FROM services existing
  WHERE existing.subcategory_id = s.id AND existing.key = v.key
);

-- ---------------------------------------------------------------------
-- The remainder of the skill taxonomy. The ten skills V2 seeded are all
-- technology or career, so supply in the other three categories had nothing
-- to declare — and the matching engine in Stage 3 ranks on skills, which
-- means those categories could not be matched at all.
--
-- `category_id` scopes a skill to the category that owns it, which is what
-- stops "electrical wiring" being offered as an AI skill.
-- ---------------------------------------------------------------------
INSERT INTO skills (key, name_key, category_id)
SELECT v.key, v.name_key, c.id
FROM (VALUES
  -- Technology
  ('python',            'skill.python',            'AI_TECHNOLOGY'),
  ('java',              'skill.java',              'AI_TECHNOLOGY'),
  ('machine_learning',  'skill.machine_learning',  'AI_TECHNOLOGY'),
  ('llm_agents',        'skill.llm_agents',        'AI_TECHNOLOGY'),
  ('cloud_aws',         'skill.cloud_aws',         'AI_TECHNOLOGY'),
  ('devops',            'skill.devops',            'AI_TECHNOLOGY'),
  ('cybersecurity',     'skill.cybersecurity',     'AI_TECHNOLOGY'),
  ('data_engineering',  'skill.data_engineering',  'AI_TECHNOLOGY'),
  ('system_design',     'skill.system_design',     'AI_TECHNOLOGY'),
  -- Career
  ('resume_review',     'skill.resume_review',     'CAREER_EDUCATION'),
  ('interview_prep',    'skill.interview_prep',    'CAREER_EDUCATION'),
  ('career_coaching',   'skill.career_coaching',   'CAREER_EDUCATION'),
  ('study_abroad',      'skill.study_abroad',      'CAREER_EDUCATION'),
  -- Home
  ('electrical',        'skill.electrical',        'HOME_SERVICES'),
  ('plumbing',          'skill.plumbing',          'HOME_SERVICES'),
  ('appliance_repair',  'skill.appliance_repair',  'HOME_SERVICES'),
  -- Auto
  ('car_diagnostics',   'skill.car_diagnostics',   'AUTO'),
  ('car_maintenance',   'skill.car_maintenance',   'AUTO'),
  -- Fashion / interior
  ('personal_styling',  'skill.personal_styling',  'FASHION_INTERIOR'),
  ('interior_design',   'skill.interior_design',   'FASHION_INTERIOR')
) AS v(key, name_key, category_key)
JOIN categories c ON c.key = v.category_key
WHERE NOT EXISTS (SELECT 1 FROM skills existing WHERE existing.key = v.key);

-- ---------------------------------------------------------------------
-- Translations for everything above.
--
-- `en` is mandatory — it terminates the fallback chain in
-- `TranslationService`, so a key missing its English value is a key that can
-- only ever render humanised. `hi` and `te` are seeded because they are the
-- two locales the intake and matching work is validated against; the
-- remaining Indian languages fall back to English by design until real
-- translations exist, because machine-generated filler in a catalogue that
-- customers browse is worse than English.
-- ---------------------------------------------------------------------
INSERT INTO translations (key, language_code, value)
SELECT v.key, v.language_code, v.value
FROM (VALUES
  -- Categories (V2 covers these in en; hi/te added here for telugu/hindi browse)
  ('category.ai_technology',    'hi', 'एआई और तकनीक'),
  ('category.ai_technology',    'te', 'ఏఐ మరియు టెక్నాలజీ'),
  ('category.career_education', 'hi', 'करियर और शिक्षा'),
  ('category.career_education', 'te', 'కెరీర్ మరియు విద్య'),
  ('category.home_services',    'hi', 'घरेलू सेवाएँ'),
  ('category.home_services',    'te', 'గృహ సేవలు'),
  ('category.auto',             'hi', 'ऑटो'),
  ('category.auto',             'te', 'ఆటో'),
  ('category.fashion_interior', 'hi', 'फ़ैशन और इंटीरियर'),
  ('category.fashion_interior', 'te', 'ఫ్యాషన్ మరియు ఇంటీరియర్'),

  -- Subcategories
  ('subcategory.ai_consulting',     'en', 'AI Consulting'),
  ('subcategory.ai_consulting',     'hi', 'एआई परामर्श'),
  ('subcategory.ai_consulting',     'te', 'ఏఐ కన్సల్టింగ్'),
  ('subcategory.machine_learning',  'en', 'Machine Learning'),
  ('subcategory.machine_learning',  'hi', 'मशीन लर्निंग'),
  ('subcategory.machine_learning',  'te', 'మెషిన్ లెర్నింగ్'),
  ('subcategory.cloud_devops',      'en', 'Cloud & DevOps'),
  ('subcategory.cloud_devops',      'hi', 'क्लाउड और डेवऑप्स'),
  ('subcategory.cloud_devops',      'te', 'క్లౌడ్ మరియు డెవాప్స్'),
  ('subcategory.resume_review',     'en', 'Resume Review'),
  ('subcategory.resume_review',     'hi', 'रिज़्यूमे समीक्षा'),
  ('subcategory.resume_review',     'te', 'రెజ్యూమె సమీక్ష'),
  ('subcategory.career_coaching',   'en', 'Career Coaching'),
  ('subcategory.career_coaching',   'hi', 'करियर कोचिंग'),
  ('subcategory.career_coaching',   'te', 'కెరీర్ కోచింగ్'),
  ('subcategory.study_abroad',      'en', 'Study Abroad'),
  ('subcategory.study_abroad',      'hi', 'विदेश में पढ़ाई'),
  ('subcategory.study_abroad',      'te', 'విదేశీ విద్య'),
  ('subcategory.electrical',        'en', 'Electrical'),
  ('subcategory.electrical',        'hi', 'बिजली का काम'),
  ('subcategory.electrical',        'te', 'ఎలక్ట్రికల్'),
  ('subcategory.plumbing',          'en', 'Plumbing'),
  ('subcategory.plumbing',          'hi', 'प्लंबिंग'),
  ('subcategory.plumbing',          'te', 'ప్లంబింగ్'),
  ('subcategory.appliance_repair',  'en', 'Appliance Repair'),
  ('subcategory.appliance_repair',  'hi', 'उपकरण मरम्मत'),
  ('subcategory.appliance_repair',  'te', 'ఉపకరణాల మరమ్మత్తు'),
  ('subcategory.car_service',       'en', 'Car Service'),
  ('subcategory.car_service',       'hi', 'कार सेवा'),
  ('subcategory.car_service',       'te', 'కార్ సర్వీస్'),
  ('subcategory.car_repair',        'en', 'Car Repair'),
  ('subcategory.car_repair',        'hi', 'कार मरम्मत'),
  ('subcategory.car_repair',        'te', 'కార్ మరమ్మత్తు'),
  ('subcategory.personal_styling',  'en', 'Personal Styling'),
  ('subcategory.personal_styling',  'hi', 'पर्सनल स्टाइलिंग'),
  ('subcategory.personal_styling',  'te', 'పర్సనల్ స్టైలింగ్'),
  ('subcategory.interior_design',   'en', 'Interior Design'),
  ('subcategory.interior_design',   'hi', 'इंटीरियर डिज़ाइन'),
  ('subcategory.interior_design',   'te', 'ఇంటీరియర్ డిజైన్'),

  -- Services
  ('service.ai_architecture_review', 'en', 'AI architecture review'),
  ('service.ai_architecture_review', 'hi', 'एआई आर्किटेक्चर समीक्षा'),
  ('service.ai_architecture_review', 'te', 'ఏఐ ఆర్కిటెక్చర్ సమీక్ష'),
  ('service.llm_integration',        'en', 'LLM integration'),
  ('service.llm_integration',        'hi', 'एलएलएम एकीकरण'),
  ('service.llm_integration',        'te', 'ఎల్ఎల్ఎమ్ ఇంటిగ్రేషన్'),
  ('service.model_evaluation',       'en', 'Model evaluation'),
  ('service.model_evaluation',       'hi', 'मॉडल मूल्यांकन'),
  ('service.model_evaluation',       'te', 'మాడల్ మూల్యాంకనం'),
  ('service.aws_cost_audit',         'en', 'AWS cost audit'),
  ('service.aws_cost_audit',         'hi', 'एडब्ल्यूएस लागत ऑडिट'),
  ('service.aws_cost_audit',         'te', 'ఏడబ్ల్యూఎస్ ఖర్చు ఆడిట్'),
  ('service.ats_keyword_review',     'en', 'ATS keyword review'),
  ('service.ats_keyword_review',     'hi', 'एटीएस कीवर्ड समीक्षा'),
  ('service.ats_keyword_review',     'te', 'ఏటీఎస్ కీవర్డ్ సమీక్ష'),
  ('service.portfolio_review',       'en', 'Portfolio review'),
  ('service.portfolio_review',       'hi', 'पोर्टफ़ोलियो समीक्षा'),
  ('service.portfolio_review',       'te', 'పోర్ట్‌ఫోలియో సమీక్ష'),
  ('service.career_roadmap',         'en', 'Career roadmap'),
  ('service.career_roadmap',         'hi', 'करियर रोडमैप'),
  ('service.career_roadmap',         'te', 'కెరీర్ రోడ్‌మ్యాప్'),
  ('service.interview_preparation',  'en', 'Interview preparation'),
  ('service.interview_preparation',  'hi', 'साक्षात्कार की तैयारी'),
  ('service.interview_preparation',  'te', 'ఇంటర్వ్యూ సన్నాహం'),
  ('service.sop_review',             'en', 'SOP review'),
  ('service.sop_review',             'hi', 'एसओपी समीक्षा'),
  ('service.sop_review',             'te', 'ఎస్‌ఓపీ సమీక్ష'),
  ('service.wiring_safety_check',    'en', 'Wiring safety check'),
  ('service.wiring_safety_check',    'hi', 'वायरिंग सुरक्षा जाँच'),
  ('service.wiring_safety_check',    'te', 'వైరింగ్ భద్రతా తనిఖీ'),
  ('service.leak_repair',            'en', 'Leak repair'),
  ('service.leak_repair',            'hi', 'रिसाव मरम्मत'),
  ('service.leak_repair',            'te', 'లీక్ మరమ్మత్తు'),
  ('service.ac_service',             'en', 'Air conditioner service'),
  ('service.ac_service',             'hi', 'एसी सर्विस'),
  ('service.ac_service',             'te', 'ఏసీ సర్వీస్'),
  ('service.pre_purchase_inspection','en', 'Pre-purchase inspection'),
  ('service.pre_purchase_inspection','hi', 'खरीद से पहले निरीक्षण'),
  ('service.pre_purchase_inspection','te', 'కొనుగోలుకు ముందు తనిఖీ'),
  ('service.periodic_maintenance',   'en', 'Periodic maintenance'),
  ('service.periodic_maintenance',   'hi', 'नियमित रखरखाव'),
  ('service.periodic_maintenance',   'te', 'ఆవర్తన నిర్వహణ'),
  ('service.engine_diagnosis',       'en', 'Engine diagnosis'),
  ('service.engine_diagnosis',       'hi', 'इंजन निदान'),
  ('service.engine_diagnosis',       'te', 'ఇంజిన్ నిర్ధారణ'),
  ('service.wardrobe_audit',         'en', 'Wardrobe audit'),
  ('service.wardrobe_audit',         'hi', 'वार्डरोब ऑडिट'),
  ('service.wardrobe_audit',         'te', 'వార్డ్‌రోబ్ ఆడిట్'),
  ('service.room_layout_plan',       'en', 'Room layout plan'),
  ('service.room_layout_plan',       'hi', 'कमरे का लेआउट प्लान'),
  ('service.room_layout_plan',       'te', 'గది లేఅవుట్ ప్లాన్'),

  -- Skills. V2 created the skill rows with `name_key` values and never added the
  -- corresponding translations, so every skill name in the UI was coming from the
  -- service's last-resort humaniser: "Python" survived that, "llm_agents" became
  -- "Llm Agents" and "cloud_aws" became "Cloud Aws". Seeding the real names here
  -- is what stops a browse list from reading like a machine wrote it.
  ('skill.python',           'en', 'Python'),
  ('skill.python',           'hi', 'पायथन'),
  ('skill.python',           'te', 'పైథాన్'),
  ('skill.java',             'en', 'Java'),
  ('skill.java',             'hi', 'जावा'),
  ('skill.java',             'te', 'జావా'),
  ('skill.machine_learning', 'en', 'Machine learning'),
  ('skill.machine_learning', 'hi', 'मशीन लर्निंग'),
  ('skill.machine_learning', 'te', 'మెషిన్ లెర్నింగ్'),
  ('skill.llm_agents',       'en', 'LLM & AI agents'),
  ('skill.llm_agents',       'hi', 'एलएलएम और एआई एजेंट'),
  ('skill.llm_agents',       'te', 'ఎల్ఎల్ఎమ్ మరియు ఏఐ ఏజెంట్లు'),
  ('skill.cloud_aws',        'en', 'AWS cloud'),
  ('skill.cloud_aws',        'hi', 'एडब्ल्यूएस क्लाउड'),
  ('skill.cloud_aws',        'te', 'ఏడబ్ల్యూఎస్ క్లౌడ్'),
  ('skill.devops',           'en', 'DevOps'),
  ('skill.devops',           'hi', 'डेवऑप्स'),
  ('skill.devops',           'te', 'డెవాప్స్'),
  ('skill.cybersecurity',    'en', 'Cybersecurity'),
  ('skill.cybersecurity',    'hi', 'साइबर सुरक्षा'),
  ('skill.cybersecurity',    'te', 'సైబర్ భద్రత'),
  ('skill.career_coaching',  'en', 'Career coaching'),
  ('skill.career_coaching',  'hi', 'करियर कोचिंग'),
  ('skill.career_coaching',  'te', 'కెరీర్ కోచింగ్'),
  ('skill.resume_review',    'en', 'Resume review'),
  ('skill.resume_review',    'hi', 'रिज्यूमे समीक्षा'),
  ('skill.resume_review',    'te', 'రెజ్యూమె సమీక్ష'),
  ('skill.interview_prep',   'en', 'Interview preparation'),
  ('skill.interview_prep',   'hi', 'साक्षात्कार की तैयारी'),
  ('skill.interview_prep',   'te', 'ఇంటర్వ్యూ సన్నాహం'),

  -- Skills added by this migration
  ('skill.data_engineering', 'en', 'Data engineering'),
  ('skill.data_engineering', 'hi', 'डेटा इंजीनियरिंग'),
  ('skill.data_engineering', 'te', 'డేటా ఇంజినీరింగ్'),
  ('skill.system_design',    'en', 'System design'),
  ('skill.system_design',    'hi', 'सिस्टम डिज़ाइन'),
  ('skill.system_design',    'te', 'సిస్టమ్ డిజైన్'),
  ('skill.study_abroad',     'en', 'Study abroad guidance'),
  ('skill.study_abroad',     'hi', 'विदेश में पढ़ाई मार्गदर्शन'),
  ('skill.study_abroad',     'te', 'విదేశీ విద్య మార్గదర్శనం'),
  ('skill.electrical',       'en', 'Electrical work'),
  ('skill.electrical',       'hi', 'बिजली का काम'),
  ('skill.electrical',       'te', 'ఎలక్ట్రికల్ పని'),
  ('skill.plumbing',         'en', 'Plumbing'),
  ('skill.plumbing',         'hi', 'प्लंबिंग'),
  ('skill.plumbing',         'te', 'ప్లంబింగ్'),
  ('skill.appliance_repair', 'en', 'Appliance repair'),
  ('skill.appliance_repair', 'hi', 'उपकरण मरम्मत'),
  ('skill.appliance_repair', 'te', 'ఉపకరణాల మరమ్మత్తు'),
  ('skill.car_diagnostics',  'en', 'Car diagnostics'),
  ('skill.car_diagnostics',  'hi', 'कार निदान'),
  ('skill.car_diagnostics',  'te', 'కార్ నిర్ధారణ'),
  ('skill.car_maintenance',  'en', 'Car maintenance'),
  ('skill.car_maintenance',  'hi', 'कार रखरखाव'),
  ('skill.car_maintenance',  'te', 'కార్ నిర్వహణ'),
  ('skill.personal_styling', 'en', 'Personal styling'),
  ('skill.personal_styling', 'hi', 'पर्सनल स्टाइलिंग'),
  ('skill.personal_styling', 'te', 'పర్సనల్ స్టైలింగ్'),
  ('skill.interior_design',  'en', 'Interior design'),
  ('skill.interior_design',  'hi', 'इंटीरियर डिज़ाइन'),
  ('skill.interior_design',  'te', 'ఇంటీరియర్ డిజైన్'),

  -- Trust score component labels. The API returns component names; the client
  -- renders them, so they are display strings like any other.
  ('trust.verification',        'en', 'Identity verified'),
  ('trust.verification',        'hi', 'पहचान सत्यापित'),
  ('trust.verification',        'te', 'గుర్తింపు ధృవీకరించబడింది'),
  ('trust.rating',              'en', 'Customer ratings'),
  ('trust.rating',              'hi', 'ग्राहक रेटिंग'),
  ('trust.rating',              'te', 'గ్రాహక రేటింగ్‌లు'),
  ('trust.response_rate',       'en', 'Response rate'),
  ('trust.response_rate',       'hi', 'प्रतिक्रिया दर'),
  ('trust.response_rate',       'te', 'ప్రతిస్పందన రేటు'),
  ('trust.completed',           'en', 'Consultations completed'),
  ('trust.completed',           'hi', 'पूर्ण परामर्श'),
  ('trust.completed',           'te', 'పూర్తయిన సంప్రదింపులు'),
  ('trust.repeat_customers',    'en', 'Repeat customers'),
  ('trust.repeat_customers',    'hi', 'दोबारा आने वाले ग्राहक'),
  ('trust.repeat_customers',    'te', 'పునరావృత వినియోగదారులు'),
  ('trust.reliability',         'en', 'Reliability'),
  ('trust.reliability',         'hi', 'विश्वसनीयता'),
  ('trust.reliability',         'te', 'విశ్వసనీయత')
) AS v(key, language_code, value)
WHERE NOT EXISTS (
  SELECT 1 FROM translations existing
  WHERE existing.key = v.key AND existing.language_code = v.language_code
);
