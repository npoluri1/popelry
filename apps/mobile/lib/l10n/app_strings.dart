/// UI strings, keyed.
///
/// A stopgap, deliberately a small one. It exists so no widget contains a
/// display string, which is the rule the whole localisation model rests on:
/// store a key, resolve it per locale. When the ARB pipeline lands with Stage 2,
/// this file is deleted and the keys move to `app_en.arb` — the call sites do
/// not change, because they already look strings up by key.
///
/// It is not a translation system. One locale, no pluralisation, no fallback
/// chain, and it should not grow one.
library;

class AppStrings {
  const AppStrings._();

  static const String appName = 'popelry';
  static const String tagline = 'Ask anything. Get an AI answer, or a verified human expert.';

  // Hero
  static const String heroEyebrow = 'AI + VERIFIED HUMAN EXPERTS';
  static const String heroTitle = 'Describe the problem.';
  static const String heroAccent = 'We find the right person.';
  static const String heroSubtitle =
      'In your own language, in whatever form is easiest. AI works out what you '
      'need and connects you to the right expert.';
  static const String statCategories = 'Categories';
  static const String statLanguages = 'Languages';
  static const String statMarkets = 'Markets';

  // Ask panel
  static const String askHeading = 'What do you need help with?';
  static const String askPlaceholder = 'My bicycle chain is rusty and the gears slip...';
  static const String askSubmit = 'Ask AI';
  static const String askSubmitting = 'Understanding your request...';
  static const String aiDisclosure = 'You are chatting with an AI assistant';
  static const String askHint =
      'No sign-up needed to try. Answers come from a local model with a seeded catalog.';
  static const String modeText = 'Text';
  static const String modeVoice = 'Voice';
  static const String modePhoto = 'Photo';
  static const String modeVideo = 'Video';
  static const String soon = 'soon';

  // Result
  static const String resultTitle = 'AI understood your request';
  static const String nextAi = 'AI can help with this now';
  static const String nextHuman = 'A verified human expert is the right next step';
  static const String fieldIntent = 'Intent';
  static const String fieldCategory = 'Category';
  static const String fieldSubcategory = 'Subcategory';
  static const String fieldAction = 'Recommended';
  static const String fieldUrgency = 'Urgency';
  static const String fieldConfidence = 'Confidence';
  static const String fieldSkills = 'Skills';
  static const String flags = 'Safety flags';
  static const String diagnostics = 'Model, latency and tokens';
  static const String none = '--';

  // Errors
  static const String errorTitle = 'Could not reach the AI service';
  static const String errorHint = 'Start it with: node scripts/dev.mjs';
  static const String errorCode = 'Error code';

  // Sections
  static const String categoriesTitle = 'Browse by category';
  static const String categoriesSubtitle =
      'Or ignore this and just ask — the AI works out where you need to go.';
  static const String expertsTitle = 'Experts available now';
  static const String expertsSubtitle = 'Identity and qualifications checked, with the reasons shown.';
  static const String seedNotice =
      'Illustrative profiles. Expert onboarding opens with Stage 2 — these are '
      'not real people yet.';
  static const String trustTitle = 'Built for trust';
  static const String trustBody = 'Verified identity  ·  Qualifications checked  ·  '
      'Server-timed billing  ·  No card data on our servers';
  static const String footerNote = 'Prices are illustrative pending unit-economics validation.';

  // Expert card
  static const String verified = 'Verified';
  static const String availableNow = 'Available now';
  static const String bookAhead = 'Book ahead';
  static const String nextSlots = 'Next available';
  static const String noSlots = 'No open times in the next few days';
  static const String ratingLabel = 'Rating';
  static const String sessions = 'Sessions';
  static const String repeat = 'Repeat';
  static const String perMinute = ' /min';
  static const String responseRate = 'Responds';
  static const String chat = 'Chat';
  static const String audio = 'Audio';
  static const String video = 'Video';

  // Emergency
  static const String emergencyTitle = 'This looks like an emergency';
  static const String emergencyMessage =
      'Please contact local emergency services now. popelry is not an emergency '
      'response service and cannot dispatch help.';

  // Privacy and data-subject rights (Stage 9). Export is the right of access;
  // erasure is the right to be forgotten. Both act on the caller's own identity.
  static const String privacyTitle = 'Privacy & your data';
  static const String privacySubtitle =
      'Download everything we hold about you, or erase your account.';
  static const String privacyExportTitle = 'Download your data';
  static const String privacyExportDescription =
      'A copy of your account, profile, bookings, messages and AI records.';
  static const String privacyExportCta = 'Request my data';
  static const String privacyExportWorking = 'Preparing your export…';
  static const String privacyExportSuccess = 'Your export is ready.';
  static const String privacyExportError = 'The export could not be prepared.';
  static const String privacyEraseTitle = 'Erase my account';
  static const String privacyEraseDescription =
      'Anonymise your account and remove your personal identifiers.';
  static const String privacyEraseWarning =
      'This is permanent. Financial records are kept where the law requires, and '
      'open disputes are preserved.';
  static const String privacyEraseCta = 'Erase my account';
  static const String privacyEraseConfirm = 'Erase my account now? This cannot be undone.';
  static const String privacyEraseConfirmCta = 'Yes, erase it';
  static const String privacyEraseCancel = 'Cancel';
  static const String privacyEraseWorking = 'Erasing…';
  static const String privacyEraseSuccess = 'Your account has been anonymised.';
  static const String privacyEraseAlreadyDone = 'Your account was already anonymised.';
  static const String privacyEraseError = 'The erasure could not be completed.';
  static const String privacyReference = 'Reference';
  static const String privacyEraseReason = 'MOBILE_APP_REQUEST';

  // Shown while the app has no sign-in: the authenticated privacy endpoints act on
  // a verified identity, so offering the buttons without a session would only fail.
  static const String privacyDisabledNotice =
      'These controls need a signed-in session, which is not available in this build yet.';
}
