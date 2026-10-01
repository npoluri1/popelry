/// Seed catalog: categories and experts.
///
/// The same seed as the web app and the same rows as Flyway V1/V2, because a
/// client that shows a different catalog from the web is a client that will be
/// reported as a bug against the wrong thing.
///
/// This is a seed, not a source of truth. `/v1/categories` and
/// `/v1/experts?available_now=true` replace both when those endpoints land in
/// Stage 2, and these profiles are illustrative until then.
library;

class CategorySeed {
  const CategorySeed({required this.key, required this.title, required this.glyph});

  final String key;
  final String title;

  /// Icon glyph. A production build ships an icon font or an SVG sprite.
  final String glyph;
}

class ExpertSeed {
  const ExpertSeed({
    required this.id,
    required this.name,
    required this.headline,
    required this.skills,
    required this.languages,
    required this.rating,
    required this.sessions,
    required this.repeatRate,
    required this.availableNow,
    required this.identityVerified,
    required this.responseRate,
    required this.rateInMinor,
    required this.rateSgMinor,
  });

  final String id;
  final String name;
  final String headline;

  /// Keys from the Flyway V2 skill taxonomy.
  final List<String> skills;

  /// BCP-47 language codes.
  final List<String> languages;

  final double rating;
  final int sessions;
  final double repeatRate;
  final bool availableNow;
  final bool identityVerified;
  final double responseRate;

  /// Illustrative per-minute rate, in integer minor units. Paise for INR,
  /// cents for SGD. Never a float: money is integer minor units everywhere.
  final int rateInMinor;
  final int rateSgMinor;
}

const List<CategorySeed> categorySeeds = <CategorySeed>[
  CategorySeed(key: 'AI_TECHNOLOGY', title: 'AI & Technology', glyph: '\u25C8'),
  CategorySeed(key: 'CAREER_EDUCATION', title: 'Career & Education', glyph: '\u2726'),
  CategorySeed(key: 'HOME_SERVICES', title: 'Home Services', glyph: '\u2692'),
  CategorySeed(key: 'AUTO', title: 'Auto', glyph: '\u26ED'),
  CategorySeed(key: 'FASHION_INTERIOR', title: 'Fashion & Interior', glyph: '\u2756'),
];

/// Skill key to display label. The key is data; the label is presentation.
const Map<String, String> skillLabels = <String, String>{
  'python': 'Python',
  'java': 'Java',
  'machine_learning': 'Machine learning',
  'llm_agents': 'LLM agents',
  'cloud_aws': 'AWS',
  'devops': 'DevOps',
  'cybersecurity': 'Cybersecurity',
  'career_coaching': 'Career coaching',
  'resume_review': 'Resume review',
  'interview_prep': 'Interview prep',
};

const Map<String, String> languageLabels = <String, String>{
  'en': 'English',
  'hi': 'Hindi',
  'te': 'Telugu',
  'ta': 'Tamil',
  'kn': 'Kannada',
  'ml': 'Malayalam',
  'bn': 'Bengali',
  'mr': 'Marathi',
  'zh': 'Chinese',
  'ms': 'Malay',
};

const List<ExpertSeed> expertSeeds = <ExpertSeed>[
  ExpertSeed(
    id: 'exp_aarav',
    name: 'Aarav Menon',
    headline: 'Applied AI and LLM systems',
    skills: <String>['python', 'machine_learning', 'llm_agents'],
    languages: <String>['en', 'hi', 'ml'],
    rating: 4.9,
    sessions: 412,
    repeatRate: 0.71,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.96,
    rateInMinor: 2000,
    rateSgMinor: 50,
  ),
  ExpertSeed(
    id: 'exp_priya',
    name: 'Priya Raghavan',
    headline: 'Career strategy and interview preparation',
    skills: <String>['career_coaching', 'interview_prep'],
    languages: <String>['en', 'hi', 'te'],
    rating: 4.8,
    sessions: 358,
    repeatRate: 0.64,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.94,
    rateInMinor: 1400,
    rateSgMinor: 45,
  ),
  ExpertSeed(
    id: 'exp_weiling',
    name: 'Wei Ling Tan',
    headline: 'Cloud architecture and security',
    skills: <String>['cloud_aws', 'devops', 'cybersecurity'],
    languages: <String>['en', 'zh', 'ms'],
    rating: 4.9,
    sessions: 289,
    repeatRate: 0.58,
    availableNow: true,
    identityVerified: true,
    responseRate: 0.92,
    rateInMinor: 2600,
    rateSgMinor: 60,
  ),
  ExpertSeed(
    id: 'exp_ananya',
    name: 'Ananya Sharma',
    headline: 'Resume and portfolio review',
    skills: <String>['resume_review', 'career_coaching'],
    languages: <String>['en', 'hi', 'bn'],
    rating: 4.8,
    sessions: 197,
    repeatRate: 0.61,
    availableNow: false,
    identityVerified: true,
    responseRate: 0.91,
    rateInMinor: 1200,
    rateSgMinor: 40,
  ),
];

String skillLabel(String key) => skillLabels[key] ?? key;

String languageLabel(String code) => languageLabels[code] ?? code;

/// Two letters for the avatar. Falls back to the id so a card is never blank.
String initialsFor(ExpertSeed expert) {
  final List<String> parts = expert.name.trim().split(RegExp(r'\s+'));
  final String first = parts.isNotEmpty && parts.first.isNotEmpty ? parts.first[0] : '?';
  final String last =
      parts.length > 1 && parts.last.isNotEmpty ? parts.last[0] : '';
  return '$first$last'.toUpperCase();
}

/// Formats a whole-rupee per-minute rate. Minor units are divided exactly once,
/// here, at the point of display — which is the only place a fraction is
/// acceptable on a money value.
String formatRupeesPerMinute(int minorUnits) {
  final int major = minorUnits ~/ 100;
  return '\u20B9$major';
}
