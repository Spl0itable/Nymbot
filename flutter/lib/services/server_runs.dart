import 'dart:convert';

import '../features/i18n/i18n.dart';
import 'sandbox_protocol.dart';
import 'site_checks.dart';

class RunnerImage {
  const RunnerImage({
    required this.name,
    required this.label,
    this.instanceType = '',
    this.maxTimeoutSec = 900,
    this.creditsPerMinute = 0,
    this.setupSec = 0,
    this.browser = false,
    this.surcharge = 0,
  });

  final String name;
  final String label;
  final String instanceType;
  final int maxTimeoutSec;
  final double creditsPerMinute;
  final int setupSec;
  final bool browser;
  final double surcharge;

  static RunnerImage? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final name = raw['name'];
    if (name is! String || name.isEmpty) return null;
    final label = raw['label'];
    final max = raw['maxTimeoutSec'];
    final cpm = raw['creditsPerMinute'];
    final setup = raw['setupSec'];
    final extra = raw['surcharge'];
    return RunnerImage(
      name: name,
      label: label is String && label.isNotEmpty ? label : name,
      instanceType: '${raw['instanceType'] ?? ''}',
      maxTimeoutSec: max is num && max > 0 ? max.toInt() : 900,
      creditsPerMinute: cpm is num && cpm > 0 ? cpm.toDouble() : 0,
      setupSec: setup is num && setup > 0 ? setup.ceil() : 0,
      browser: raw['browser'] == true,
      surcharge: extra is num && extra > 1 ? extra.toDouble() : 0,
    );
  }
}

class RunnerInfo {
  const RunnerInfo({this.available = false, this.images = const [], this.siteCheck = const SiteCheckInfo()});

  final bool available;
  final List<RunnerImage> images;
  final SiteCheckInfo siteCheck;

  RunnerImage? image(String? name) {
    for (final i in images) {
      if (i.name == name) return i;
    }
    return null;
  }

  static RunnerInfo fromJson(Object? raw) {
    if (raw is! Map) return const RunnerInfo();
    final site = SiteCheckInfo.fromJson(raw['siteCheck']);
    if (raw['available'] != true) return RunnerInfo(siteCheck: site);
    final images = [
      for (final i in (raw['images'] is List ? raw['images'] as List : const []))
        if (RunnerImage.fromJson(i) != null) RunnerImage.fromJson(i)!,
    ];
    return RunnerInfo(available: images.isNotEmpty, images: images, siteCheck: site);
  }
}

class ServerRunEvent {
  const ServerRunEvent(this.type, this.data);

  final String type;
  final Map<String, dynamic> data;
}

class ServerRunResponse {
  const ServerRunResponse({required this.status, this.error = const {}, this.events});

  final int status;
  final Map<String, dynamic> error;
  final Stream<ServerRunEvent>? events;
}

class ServerRunState {
  String stdout = '';
  String stderr = '';
  String? error;
  int? exitCode;
  bool timedOut = false;
  int ms = 0;
  bool truncated = false;
  bool filesTruncated = false;
  List<Map<String, dynamic>> files = const [];
  List<Map<String, dynamic>> artifacts = const [];
  bool artifactsTruncated = false;
  double? charged;
  double? balance;
  bool done = false;

  void take(ServerRunEvent e) {
    final d = e.data;
    switch (e.type) {
      case 'out':
        final text = d['data'] is String ? d['data'] as String : '';
        if (d['stream'] == 'stderr') {
          stderr = _clip(stderr + text);
        } else {
          stdout = _clip(stdout + text);
        }
      case 'note':
        truncated = true;
      case 'exit':
        exitCode = d['code'] is num ? (d['code'] as num).toInt() : null;
        timedOut = d['timedOut'] == true;
        ms = d['runMs'] is num ? (d['runMs'] as num).toInt() : 0;
        filesTruncated = d['filesTruncated'] == true;
        files = [
          for (final f in (d['files'] is List ? d['files'] as List : const []))
            if (f is Map && f['path'] is String)
              {'name': f['path'], 'size': f['size'], 'data': f['data']},
        ];
        artifacts = ServerRuns.artifactsOf(d['artifacts']);
        artifactsTruncated = d['artifactsTruncated'] == true;
      case 'error':
        error = d['message'] is String && (d['message'] as String).isNotEmpty
            ? d['message'] as String
            : t('The server run failed.');
        ms = d['billedMs'] is num ? (d['billedMs'] as num).toInt() : ms;
      case 'charged':
        charged = d['credits'] is num ? (d['credits'] as num).toDouble() : 0;
        final b = d['balanceCredits'] ?? d['balance'];
        balance = b is num ? b.toDouble() : null;
        done = true;
    }
  }

  static String _clip(String s) => s.length > SandboxProtocol.textMax
      ? s.substring(s.length - SandboxProtocol.textMax)
      : s;

  SandboxResult result() => SandboxProtocol.result({
        'stdout': stdout,
        'stderr': stderr,
        'files': files,
        'error': error,
        'truncated': truncated || filesTruncated,
        'ms': ms,
      });
}

class ServerRuns {
  ServerRuns._();

  static const timeouts = [60, 300, 900];
  static const filesMax = 200;
  static const filesMaxBytes = 20 * 1024 * 1024;

  static const _languages = {
    'python': 'python',
    'javascript': 'javascript',
    'typescript': 'typescript',
    'bash': 'bash',
    'sh': 'sh',
    'go': 'go',
    'rust': 'rust',
    'java': 'java',
    'dart': 'dart',
    'py': 'python',
    'python3': 'python',
    'js': 'javascript',
    'node': 'javascript',
    'mjs': 'javascript',
    'ts': 'typescript',
    'shell': 'bash',
    'zsh': 'bash',
    'golang': 'go',
    'rs': 'rust',
  };

  static const _images = {
    'python': 'python',
    'javascript': 'node',
    'typescript': 'node',
    'bash': 'polyglot',
    'sh': 'polyglot',
    'go': 'polyglot',
    'rust': 'polyglot',
    'java': 'polyglot',
    'dart': 'flutter',
  };

  static String? languageOf(String fence) => _languages[fence.trim().toLowerCase()];

  static const _shellWord = r'(?:^|[\s;&|(`!])';
  static final _shellPolyglot =
      RegExp('$_shellWord' r'(?:go|cargo|rustc|rustup|javac|java|mvn|gradle|gradlew|ruby|gem|bundle|bundler|rake|rails|php|composer|shellcheck|hadolint)(?=[\s;&|)`]|$)', multiLine: true);
  static final _shellPython =
      RegExp('$_shellWord' r'(?:pip3?|python3?|pytest|poetry|uv|pipx)(?=[\s;&|)`]|$)', multiLine: true);
  static final _shellNode =
      RegExp('$_shellWord' r'(?:npm|npx|node|yarn|pnpm|tsx|corepack)(?=[\s;&|)`]|$)', multiLine: true);

  static String shellImage(String code) {
    final text = code.replaceAll(RegExp(r'^\s*#.*$', multiLine: true), '');
    if (_shellPolyglot.hasMatch(text)) return 'polyglot';
    final py = _shellPython.hasMatch(text);
    final js = _shellNode.hasMatch(text);
    if (py && !js) return 'python';
    if (js && !py) return 'node';
    return 'polyglot';
  }

  static String? imageFor(String language, {String? code}) =>
      (language == 'bash' || language == 'sh') && code != null ? shellImage(code) : _images[language];

  static final _browserImport = RegExp(
      r'''(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'](?:playwright(?:-core|-chromium)?|@playwright/test|puppeteer(?:-core)?|selenium-webdriver|cypress)(?:/[^"'\n]*)?["']''');
  static final _browserCommand =
      RegExp(r'(?:^|[\s;&|(`!/])(?:playwright|puppeteer|cypress)(?=[\s;&|)`.\-]|$)', multiLine: true);

  static bool needsBrowser(String? language, String code) {
    final lang = language == null ? null : languageOf(language);
    if (lang == 'javascript' || lang == 'typescript') return _browserImport.hasMatch(code);
    if (lang == 'bash' || lang == 'sh') {
      return _browserCommand.hasMatch(code.replaceAll(RegExp(r'^\s*#.*$', multiLine: true), ''));
    }
    return false;
  }

  static RunnerImage? imageIn(RunnerInfo info, String? language, String code) {
    if (language == null || !info.available) return null;
    if (needsBrowser(language, code)) {
      final browser = info.image('browser');
      if (browser != null) return browser;
    }
    return info.image(imageFor(language, code: code));
  }

  static bool canRun(RunnerInfo info, String? language, String code) => imageIn(info, language, code) != null;

  static List<Map<String, dynamic>> artifactsOf(Object? raw, {bool hostedOnly = false}) {
    final out = <Map<String, dynamic>>[];
    for (final a in (raw is List ? raw : const [])) {
      if (a is! Map) continue;
      final name = '${a['name'] ?? ''}';
      final type = '${a['type'] ?? ''}';
      final url = a['url'] is String && (a['url'] as String).startsWith('https://') ? a['url'] as String : null;
      final data = !hostedOnly && a['data'] is String && RegExp(r'^[A-Za-z0-9+/=]+$').hasMatch(a['data'] as String)
          ? a['data'] as String
          : null;
      if (name.isEmpty || (url == null && data == null)) continue;
      out.add({
        'name': safeName(name),
        'type': type.length > 60 ? type.substring(0, 60) : type,
        'size': a['size'] is num ? (a['size'] as num).toInt() : 0,
        'url': ?url,
        if (url == null && data != null) 'data': data,
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  static int clampTimeout(int sec, RunnerImage image) =>
      sec > image.maxTimeoutSec ? image.maxTimeoutSec : sec;

  static List<int> timeoutsFor(RunnerImage image) {
    final out = <int>{for (final s in timeouts) clampTimeout(s, image)}.toList()..sort();
    return out;
  }

  static int billedSec(RunnerImage image, int timeoutSec) {
    final billed = ((timeoutSec + image.setupSec) / 10).ceil() * 10;
    return billed < 10 ? 10 : billed;
  }

  static double maxCredits(RunnerImage image, int timeoutSec) {
    final billed = billedSec(image, timeoutSec);
    final milli = ((image.creditsPerMinute * 1000 + 0.5) * billed / 60 - 1e-9).ceil();
    return (milli < 1 ? 1 : milli) / 1000;
  }

  static String safeName(String name) {
    var s = name.replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1f\x7f]'), '_').trim();
    if (s.isEmpty || s == '.' || s == '..') s = 'file';
    if (s.startsWith('~')) s = '_${s.substring(1)}';
    return s.length > 120 ? s.substring(0, 120) : s;
  }

  static List<Map<String, String>> filesPayload(List<SandboxFile> files) {
    final out = <Map<String, String>>[];
    final seen = <String>{};
    var total = 0;
    for (final f in files) {
      if (out.length >= filesMax) break;
      final data = f.data ?? (f.text == null ? null : base64Encode(utf8.encode(f.text!)));
      if (data == null) continue;
      final size = data.length ~/ 4 * 3;
      if (total + size > filesMaxBytes) continue;
      var name = safeName(f.name);
      final base = name;
      for (var n = 2; seen.contains(name); n++) {
        name = '$n-$base';
      }
      seen.add(name);
      total += size;
      out.add({'path': name, 'data': data});
    }
    return out;
  }

  static ServerRunEvent? decodeLine(String line) {
    final text = line.trim();
    if (text.isEmpty) return null;
    try {
      final raw = jsonDecode(text);
      if (raw is! Map || raw['type'] is! String) return null;
      return ServerRunEvent(raw['type'] as String, raw.cast<String, dynamic>());
    } catch (_) {
      return null;
    }
  }

  static String credits(num value) => decimalFigure(value, 3);

  static double totalCost(double cost, double runCredits) =>
      runCredits > 0 ? ((cost + runCredits) * 1000).round() / 1000 : cost;

  static String minutes(int sec) => sec % 60 == 0
      ? t('{n} min', {'n': sec ~/ 60})
      : t('{n} s', {'n': sec});

  static const stagedKept = 40;
  static const stagedShown = 8;

  static Map<String, dynamic>? stagedFrom(Map p) {
    final list = p['stagedFiles'] is List ? p['stagedFiles'] as List : const [];
    final files = <Map<String, dynamic>>[];
    for (final f in list) {
      final path = f is String ? f : (f is Map ? '${f['path'] ?? ''}' : '');
      if (path.isEmpty) continue;
      if (files.length >= stagedKept) break;
      final added = f is Map && f['added'] is num ? (f['added'] as num).toInt() : 0;
      final removed = f is Map && f['removed'] is num ? (f['removed'] as num).toInt() : 0;
      files.add({
        'path': path.length > 400 ? path.substring(0, 400) : path,
        if (added > 0) 'added': added,
        if (removed > 0) 'removed': removed,
        if (f is Map && f['deleted'] == true) 'deleted': true,
      });
    }
    if (files.isEmpty) return null;
    final extra = list.length - files.length;
    final given = p['stagedMore'];
    final more = given == true
        ? (extra > 1 ? extra : 1)
        : (given is num && given > 0 ? given.toInt() : 0) + (extra > 0 ? extra : 0);
    final branch = p['stagedBranch'] is String ? p['stagedBranch'] as String : '';
    return {
      'branch': branch.length > 200 ? branch.substring(0, 200) : branch,
      'files': files,
      'more': more,
      'unreviewed': p['unreviewedStaged'] == true,
    };
  }

  static Map<String, dynamic> pendingFrom(Map p, String token) => p['check'] == true
      ? {
          'kind': 'server-run',
          'check': true,
          'id': '${p['id'] ?? ''}',
          'image': 'sitecheck',
          'url': '${p['url'] ?? p['command'] ?? ''}',
          'command': '${p['url'] ?? p['command'] ?? ''}',
          'steps': SiteChecks.stepsFrom(p['steps']),
          'timeoutSec': p['timeoutSec'] is num ? (p['timeoutSec'] as num).toInt() : 0,
          'maxCredits': p['maxCredits'] is num ? (p['maxCredits'] as num).toDouble() : 0.0,
          if (p['surcharge'] is num && (p['surcharge'] as num) > 1) 'surcharge': (p['surcharge'] as num).toDouble(),
          if (p['surcharge'] is num && (p['surcharge'] as num) > 1 && p['creditsPerMinute'] is num)
            'creditsPerMinute': (p['creditsPerMinute'] as num).toDouble(),
          'token': token,
          'state': 'waiting',
        }
      : {
        'kind': 'server-run',
        'id': '${p['id'] ?? ''}',
        'image': '${p['image'] ?? ''}',
        'command': '${p['command'] ?? ''}',
        'timeoutSec': p['timeoutSec'] is num ? (p['timeoutSec'] as num).toInt() : 0,
        'maxCredits': p['maxCredits'] is num ? (p['maxCredits'] as num).toDouble() : 0.0,
        if (p['keptMinutes'] is num && (p['keptMinutes'] as num) >= 1) 'keptMinutes': (p['keptMinutes'] as num).toInt(),
        if (p['surcharge'] is num && (p['surcharge'] as num) > 1) 'surcharge': (p['surcharge'] as num).toDouble(),
        if (p['surcharge'] is num && (p['surcharge'] as num) > 1 && p['creditsPerMinute'] is num)
          'creditsPerMinute': (p['creditsPerMinute'] as num).toDouble(),
        if (p['repo'] is String && (p['repo'] as String).isNotEmpty) 'repo': p['repo'],
        if (p['team'] == true) 'team': true,
        'staged': ?stagedFrom(p),
        'token': token,
        'state': 'waiting',
      };

  static List<Map<String, dynamic>> runsOf(Object? raw) => [
        for (final r in (raw is List ? raw : const []))
          if (r is Map)
            {
              'image': '${r['image'] ?? ''}',
              'command': '${r['command'] ?? ''}',
              'milli': r['milli'] is num ? (r['milli'] as num).toInt() : 0,
              'billedMs': r['billedMs'] is num ? (r['billedMs'] as num).toInt() : 0,
              'code': r['code'] is num ? (r['code'] as num).toInt() : null,
              'ok': r['ok'] == true,
              if (r['check'] == true) 'check': true,
              if (artifactsOf(r['artifacts'], hostedOnly: true) case final shots when shots.isNotEmpty)
                'artifacts': shots,
            },
      ].take(20).toList();
}
