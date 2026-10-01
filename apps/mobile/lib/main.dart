import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:popelry/app.dart';

void main() {
  // ProviderScope wraps the whole app: the API client must be a single instance,
  // because it owns the refresh-token interceptor and two instances would rotate
  // the same token twice — which the backend reads as reuse and revokes.
  runApp(const ProviderScope(child: PopelryApp()));
}
