import 'package:flutter/material.dart';
import 'package:popelry/features/home/home_screen.dart';
import 'package:popelry/theme.dart';

class PopelryApp extends StatelessWidget {
  const PopelryApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'popelry',
      // The debug banner is removed because it is the first thing a screenshot
      // of a demo build shows, and a mislabelled environment is worse than none.
      debugShowCheckedModeBanner: false,

      // The theme comes from lib/theme.dart, never from a literal here. The
      // violet/amber split is the AI-versus-human signal the FSD requires, so it
      // has exactly one definition that every client shares.
      theme: buildAppTheme(),
      home: const HomeScreen(),
    );
  }
}
