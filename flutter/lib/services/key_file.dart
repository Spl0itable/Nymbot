import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

typedef KeyFileSink = Future<bool> Function(String body, String name);

class KeyFile {
  const KeyFile._();

  static const name = 'nymbot-recovery-keys.txt';

  static KeyFileSink sink = _platform;

  static Future<bool> save(String body) => sink(body, name);

  static Future<bool> _platform(String body, String name) async {
    try {
      final path = await FilePicker.saveFile(
        fileName: name,
        type: FileType.custom,
        allowedExtensions: const ['txt'],
        bytes: utf8.encode(body),
      );
      return path != null;
    } finally {
      if (!kIsWeb && Platform.isIOS) {
        final left = File('${(await getApplicationDocumentsDirectory()).path}/$name');
        if (await left.exists()) await left.delete();
      }
    }
  }
}
