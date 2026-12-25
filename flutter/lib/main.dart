import 'dart:io';

import 'package:flutter/material.dart';

import 'app.dart';
import 'config.dart';
import 'core/crypto/native_schnorr.dart';
import 'features/i18n/i18n.dart';
import 'features/start_app.dart';
import 'features/unlock_screen.dart';
import 'services/background_check.dart';
import 'services/reply_notify.dart';
import 'state/app_controller.dart';
import 'state/store.dart';

class _NymbotHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) {
    final client = super.createHttpClient(context);
    client.userAgent = NymbotConfig.userAgent;
    return client;
  }
}

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = _NymbotHttpOverrides();
  runApp(const StartApp(boot: _boot));
}

Future<Widget> _boot() async {
  // Loads the bundled libsecp256k1; never throws, and pure-Dart paths remain as fallback.
  await NativeSchnorr.ensureLoaded();
  final store = await Store.open();
  // Before the app's own first frame so it never paints English first.
  await I18n.load(preferred: store.getString('lang'));
  ReplyNotify.warm();
  if (store.vault.locked) return LockedApp(store: store);
  final controller = await AppController.boot(store: store);
  return NymbotApp(controller: controller);
}

@pragma('vm:entry-point')
Future<void> nymbotCheck() async {
  WidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = _NymbotHttpOverrides();
  await NativeSchnorr.ensureLoaded();
  await BackgroundCheck.run();
  await BackgroundCheck.done();
}
