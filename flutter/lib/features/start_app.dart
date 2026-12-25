import 'dart:async';

import 'package:flutter/material.dart';

import '../core/theme/theme.dart';
import 'gate_backdrop.dart';
import 'i18n/i18n.dart';

class StartApp extends StatefulWidget {
  const StartApp({super.key, required this.boot});

  static const quiet = Duration(milliseconds: 300);

  final Future<Widget> Function() boot;

  @override
  State<StartApp> createState() => _StartAppState();
}

class _StartAppState extends State<StartApp> {
  Widget? _ready;
  Object? _error;
  bool _shown = false;
  Timer? _reveal;

  @override
  void initState() {
    super.initState();
    _reveal = Timer(StartApp.quiet, () => setState(() => _shown = true));
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_run()));
  }

  @override
  void dispose() {
    _reveal?.cancel();
    super.dispose();
  }

  Future<void> _run() async {
    if (_error != null) setState(() => _error = null);
    try {
      final app = await widget.boot();
      _reveal?.cancel();
      if (mounted) setState(() => _ready = app);
    } catch (e, stack) {
      FlutterError.reportError(FlutterErrorDetails(
          exception: e, stack: stack, library: 'nymbot', context: ErrorDescription('while starting')));
      if (mounted) setState(() => _error = e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ready = _ready;
    if (ready != null) return ready;
    final error = _error;
    return MaterialApp(
      title: 'Nymbot',
      debugShowCheckedModeBanner: false,
      theme: nymbotTheme(Brightness.light),
      darkTheme: nymbotTheme(Brightness.dark),
      home: Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 520),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_shown || error != null) const GateWordmark(),
                    if (error != null) ...[
                      const SizedBox(height: 24),
                      Text('$error', textAlign: TextAlign.center, maxLines: 6),
                      const SizedBox(height: 16),
                      FilledButton(
                        key: const ValueKey('start-retry'),
                        onPressed: () => unawaited(_run()),
                        child: Text(t('Try again')),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
