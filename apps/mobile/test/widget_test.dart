import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:popelry/app.dart';
import 'package:popelry/data/catalog.dart';
import 'package:popelry/features/intake/ask_panel.dart';

/// The app shell renders its home screen with the real seed data.
///
/// A pumpWidget of `PopelryApp` exercises the whole widget tree below the root:
/// theme construction, the scroll view, and the sections that come from
/// `data/catalog.dart`. Networking is not touched — the home screen reads the
/// bundled seed, and the ask panel only calls the API on submit.
void main() {
  testWidgets('the home screen renders the brand, categories and experts', (
    WidgetTester tester,
  ) async {
    // Mounted the way main.dart mounts it: ProviderScope is part of the app,
    // not part of the test — AskPanel reads providers below the root.
    await tester.pumpWidget(
      const ProviderScope(child: PopelryApp()),
    );
    // One frame for the tree; no pending timers, because nothing async runs.
    await tester.pump();

    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byType(AskPanel), findsOneWidget);

    // The category grid is the seed, not a hard-coded list in the widget.
    expect(find.text(categorySeeds.first.title), findsOneWidget);
    expect(find.text(categorySeeds.last.title), findsOneWidget);

    // The expert rail shows the seed profiles.
    expect(find.text(expertSeeds.first.name), findsOneWidget);
  });
}
