import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter/foundation.dart' show debugPrint;

import '../core/crypto/pq.dart' as pq;
import '../models/artifact.dart';
import '../models/bot.dart';
import '../models/conversation.dart';
import '../models/memory.dart';
import '../models/schedule.dart';
import '../models/workspace.dart';
import '../state/identity.dart';
import '../state/store.dart';
import 'anon.dart';
import 'background_jobs.dart';
import '../features/wallet/nwc.dart';
import 'connectors.dart';
import 'live_sync.dart';
import 'skills.dart';
import 'nostr/event_signer.dart';
import 'storage_sync.dart';
import 'support_thread.dart';
import 'task_transcript.dart';
import 'wire_limits.dart';

class AccountSync {
  AccountSync({
    required this._store,
    required this._identity,
    required this._storage,
    this._anon,
  });

  final Store _store;
  final Identity _identity;
  final StorageSync _storage;
  final AnonMode? _anon;
  LiveSync? live;
  late final BackgroundBook jobs = BackgroundBook(_store);
  bool _wrote = false;

  static const int maxChats = 400;

  static const int maxMessages = 400;

  static const int artifactVersions = 5;

  static const int artifactKeptVersions = 30;

  static const int artifactMaxChars = 240000;

  static const int rowMaxBytes = 240000;

  static const int rowHardBytes = 880000;
  static const int longRowBytes = 435904;

  static const int sealMaxBytes = 900000;

  static const int overlapMs = 10000;

  static const int fullEveryMs = 24 * 3600 * 1000;

  static const int partBytes = 60000;

  static const String partsPrefix = 'parts1:';

  static const List<String> libraryNames = [
    'personas',
    'prompts',
    'skills',
    'workspaces',
    'folders',
    'schedules',
    'memories',
    'bots',
    'favouriteModels',
  ];

  bool blocked = false;

  final Map<String, String> rejected = {};

  void _reject(String dTag, String why) {
    rejected[dTag] = why;
    debugPrint('Nymbot sync: the $dTag row was not saved: $why');
  }

  DateTime? lastAt;

  void Function(List<String> touched)? onChange;

  Timer? _timer;
  Future<SyncRound>? _running;
  bool _again = false;

  int _gen = 0;
  Completer<SyncRound>? _done;
  Completer<SyncRound>? _applied;
  Future<void>? _applying;

  static const Duration stepTimeout = Duration(seconds: 20);

  Duration stallLimit = const Duration(seconds: 60);

  final Stopwatch _sinceBeat = Stopwatch();

  void _beat() => _sinceBeat
    ..reset()
    ..start();

  Duration pushBudget = const Duration(seconds: 45);

  bool _live(int gen) => gen == _gen;

  final Map<String, String> _hashes = {};

  final Map<String, String> _names = {};

  final Map<String, String> _prints = {};

  String? _statePk;

  ({String pk, int cursor, int now, bool full, int at})? _pending;

  bool _lastPullFull = false;

  bool _remoteFull = false;

  bool _bare = false;

  int Function() clock = () => DateTime.now().millisecondsSinceEpoch;

  Map<String, dynamic> _remote = {};

  Map<String, dynamic> get _overlaySource => _bare ? const {} : _remote;

  bool get enabled => _identity.present && _store.settings().sync;

  static String _sha256Hex(String text) =>
      crypto.sha256.convert(utf8.encode(text)).toString();

  String categoryFor(String dTag) =>
      'nymbot-${_sha256Hex('${_identity.pubkey}|d1:$dTag').substring(0, 48)}';

  bool get _hybrid => !_identity.rootLocked && _identity.kem != null;

  static int _runeBytes(int rune) =>
      rune < 0x80 ? 1 : rune < 0x800 ? 2 : rune < 0x10000 ? 3 : 4;

  static List<String> splitParts(String text) {
    final parts = <String>[];
    final current = StringBuffer();
    var size = 0;
    for (final rune in text.runes) {
      final n = _runeBytes(rune);
      if (size + n > partBytes) {
        parts.add(current.toString());
        current.clear();
        size = 0;
      }
      current.writeCharCode(rune);
      size += n;
    }
    if (current.isNotEmpty) parts.add(current.toString());
    return parts;
  }

  static bool _isParts(String blob) => blob.startsWith(partsPrefix);

  static List<String> _partsOf(String blob) {
    final parts = jsonDecode(blob.substring(partsPrefix.length));
    if (parts is! List ||
        parts.isEmpty ||
        parts.any((p) => p is! String || p.isEmpty)) {
      throw const FormatException('bad parts');
    }
    return parts.cast<String>();
  }

  static String blobMode(String blob) {
    final first = _isParts(blob) ? _partsOf(blob).first : blob;
    return pq.isPq2Payload(first) ? 'pq' : 'c';
  }

  static const List<String> localOnly = [
    'dataUrl',
    'bytesBase64',
    'file',
    'uploading',
    'error',
  ];

  static String? hashOfUrl(Object? url) {
    if (url is! String) return null;
    final uri = Uri.tryParse(url);
    if (uri == null || uri.pathSegments.isEmpty) return null;
    final m = RegExp(r'^([0-9a-fA-F]{64})(\.[a-zA-Z0-9]+)?$')
        .firstMatch(uri.pathSegments.last);
    return m?.group(1)!.toLowerCase();
  }

  static Object? syncAttachment(Object? a) {
    if (a is! Map) return a;
    final out = <String, dynamic>{};
    a.forEach((k, v) {
      if (!localOnly.contains(k)) out['$k'] = v;
    });
    if (out['sha256'] == null) {
      final sha = hashOfUrl(out['url']);
      if (sha != null) out['sha256'] = sha;
    }
    if (out['text'] is String) _unmark(out);
    return out;
  }

  static void _unmark(Map<String, dynamic> a) {
    a.remove('omitted');
    a.remove('cut');
    a.remove('long');
  }

  static Map<String, dynamic> syncMessage(Map<String, dynamic> m) {
    final list = m['attachments'];
    if (list is! List || list.isEmpty) return m;
    return {
      ...m,
      'attachments': [for (final a in list) syncAttachment(a)],
    };
  }

  static Map<String, dynamic> _withoutText(Map<String, dynamic> m) {
    final list = m['attachments'];
    if (list is! List || !list.any((a) => a is Map && a['text'] is String)) {
      return m;
    }
    return {
      ...m,
      'attachments': [
        for (final a in list)
          if (a is Map && a['text'] is String)
            {
              for (final e in a.entries)
                if (e.key != 'text') '${e.key}': e.value,
              'omitted': true,
              'cut': utf8.encode(a['text'] as String).length,
              'long': WireLimits.split(a['text'] as String, longRowBytes).length,
            }
          else
            a,
      ],
    };
  }

  static List<Map<String, dynamic>> keepLocal(
      List<Map<String, dynamic>> merged, List<Map<String, dynamic>> mine) {
    final held = <String, Map<String, dynamic>>{
      for (final m in mine)
        if (m['id'] is String && m['attachments'] is List &&
            (m['attachments'] as List).isNotEmpty)
          m['id'] as String: m,
    };
    if (held.isEmpty) return merged;
    return [
      for (final m in merged) _restoreLocal(m, held[m['id']]),
    ];
  }

  static Map<String, dynamic> _restoreLocal(
      Map<String, dynamic> m, Map<String, dynamic>? local) {
    final list = m['attachments'];
    if (local == null || identical(local, m) || list is! List) return m;
    final byId = <Object?, Map>{
      for (final a in local['attachments'] as List)
        if (a is Map && a['id'] != null) a['id']: a,
    };
    var changed = false;
    final attachments = [
      for (final a in list)
        () {
          if (a is! Map) return a;
          final own = byId[a['id']];
          if (own == null) return a;
          final back = <String, dynamic>{
            for (final key in localOnly)
              if (own[key] != null && a[key] == null) key: own[key],
            if (a['text'] == null && own['text'] is String)
              'text': own['text'],
          };
          if (back.isEmpty) return a;
          changed = true;
          final copy = <String, dynamic>{
            for (final e in a.entries) '${e.key}': e.value,
            ...back,
          };
          if (copy['text'] is String) _unmark(copy);
          return copy;
        }(),
    ];
    return changed ? {...m, 'attachments': attachments} : m;
  }

  static Map<String, dynamic> _shortened(Map<String, dynamic> m) {
    final text = m['content'] is String ? m['content'] as String : '';
    if (text.length * 3 + 2048 <= rowHardBytes ~/ 2) return m;
    if (utf8.encode(jsonEncode(m)).length <= rowHardBytes ~/ 2) return m;
    final keep = rowHardBytes ~/ 8;
    final prior = m['cut'] is num ? (m['cut'] as num).toInt() : 0;
    return {
      ...m,
      'content': WireLimits.head(text, keep),
      'cut': prior > 0 ? prior : utf8.encode(text).length,
      if (prior <= 0) 'long': WireLimits.split(text, longRowBytes).length,
    };
  }

  static const String _longPrefix = 'long-';

  static String longKey(String chatId, String msgId, int index) =>
      '$_longPrefix${jsonEncode([chatId, msgId, index])}';

  static String attachmentKey(String chatId, String msgId, String attachmentId, int index) =>
      '$_longPrefix${jsonEncode([chatId, msgId, index, attachmentId])}';

  static List<Object?>? _longKeyOf(String key) {
    if (!key.startsWith(_longPrefix)) return null;
    try {
      final v = jsonDecode(key.substring(_longPrefix.length));
      if (v is List &&
          (v.length == 3 || (v.length == 4 && v[3] is String)) &&
          v[0] is String &&
          v[1] is String &&
          v[2] is int) {
        return v;
      }
    } catch (_) {}
    return null;
  }

  static bool _holds(List<ChatMessage> msgs, List<Object?> k) =>
      msgs.any((m) => m.id == k[1] && (k.length < 4 || m.attachments.any((a) => a.id == k[3])));

  static Map<String, dynamic> _longRows(
      String chatId, List<ChatMessage> full, List<Map<String, dynamic>> sent) {
    final out = <String, dynamic>{};
    final byId = {for (final m in full) m.id: m};
    for (final m in sent) {
      final id = m['id'];
      final n = m['long'] is num ? (m['long'] as num).toInt() : 0;
      final cut = m['cut'] is num ? (m['cut'] as num).toInt() : 0;
      if (id is! String || n < 2 || cut <= 0) continue;
      final own = byId[id];
      if (own == null || own.cut > 0) continue;
      final pieces = WireLimits.split(own.content, longRowBytes);
      if (pieces.length != n) continue;
      for (var i = 0; i < pieces.length; i++) {
        out[longKey(chatId, id, i + 1)] = {
          'id': chatId,
          'x': id,
          'part': [i + 1, n],
          'of': cut,
          'text': pieces[i],
        };
      }
    }
    for (final m in sent) {
      final id = m['id'];
      final list = m['attachments'];
      final own = byId[id];
      if (id is! String || list is! List || own == null) continue;
      for (final a in list) {
        if (a is! Map || a['omitted'] != true || a['id'] is! String) continue;
        final n = a['long'] is num ? (a['long'] as num).toInt() : 0;
        final cut = a['cut'] is num ? (a['cut'] as num).toInt() : 0;
        final text = own.attachments.where((x) => x.id == a['id']).firstOrNull?.text;
        if (n < 1 || cut <= 0 || text == null) continue;
        final pieces = WireLimits.split(text, longRowBytes);
        if (pieces.length != n) continue;
        for (var i = 0; i < pieces.length; i++) {
          out[attachmentKey(chatId, id, a['id'] as String, i + 1)] = {
            'id': chatId,
            'x': id,
            'a': a['id'],
            'part': [i + 1, n],
            'of': cut,
            'text': pieces[i],
          };
        }
      }
    }
    return out;
  }

  static Map<String, _LongJoin> _longSets(Map<String, dynamic> remote) {
    final sets = <String, _LongJoin>{};
    for (final key in remote.keys) {
      final k = _longKeyOf(key);
      final row = remote[key];
      if (k == null || row is! Map || row['text'] is! String || row['part'] is! List) continue;
      final part = row['part'] as List;
      if (part.length != 2 || part[0] is! num || part[1] is! num) continue;
      final i = (part[0] as num).toInt();
      final n = (part[1] as num).toInt();
      final of = row['of'] is num ? (row['of'] as num).toInt() : -1;
      final att = k.length == 4 ? k[3] as String : null;
      if (row['id'] != k[0] || row['x'] != k[1] || i != k[2] || n < (att == null ? 2 : 1) || i < 1 || i > n) continue;
      if (att != null && row['a'] != att) continue;
      final set = sets.putIfAbsent(att == null ? '${k[0]}\n${k[1]}' : '${k[0]}\n${k[1]}\n$att',
          () => _LongJoin(k[0] as String, k[1] as String, n, of, att));
      if (set.n != n || set.of != of) {
        set.bad = true;
        continue;
      }
      set.parts[i] = row['text'] as String;
    }
    final out = <String, _LongJoin>{};
    sets.forEach((id, set) {
      if (set.bad || set.parts.length != set.n) return;
      final b = StringBuffer();
      for (var i = 1; i <= set.n; i++) {
        b.write(set.parts[i]);
      }
      final text = b.toString();
      if (utf8.encode(text).length != set.of) return;
      set.text = text;
      out[id] = set;
    });
    return out;
  }

  static List<Map<String, dynamic>> _rejoined(
      String chatId, List<Map<String, dynamic>> msgs, Map<String, _LongJoin> joined,
      {bool needLong = true}) {
    if (joined.isEmpty) return msgs;
    return [
      for (final m in msgs)
        _attachmentsBack(chatId, () {
          final cut = m['cut'] is num ? (m['cut'] as num).toInt() : 0;
          final n = m['long'] is num ? (m['long'] as num).toInt() : 0;
          final got = joined['$chatId\n${m['id']}'];
          if (cut <= 0 || got == null || got.of != cut || (needLong && got.n != n)) return m;
          final copy = {...m, 'content': got.text};
          copy.remove('cut');
          copy.remove('long');
          return copy;
        }(), joined),
    ];
  }

  static Map<String, dynamic> _attachmentsBack(
      String chatId, Map<String, dynamic> m, Map<String, _LongJoin> joined) {
    final list = m['attachments'];
    if (list is! List) return m;
    var changed = false;
    final back = [
      for (final a in list)
        () {
          if (a is! Map || a['text'] is String) return a;
          final got = joined['$chatId\n${m['id']}\n${a['id']}'];
          final cut = a['cut'] is num ? (a['cut'] as num).toInt() : 0;
          if (got == null || (cut > 0 && got.of != cut)) return a;
          changed = true;
          final copy = <String, dynamic>{for (final e in a.entries) '${e.key}': e.value, 'text': got.text};
          _unmark(copy);
          return copy;
        }(),
    ];
    return changed ? {...m, 'attachments': back} : m;
  }

  static List<Map<String, dynamic>> fitMessages(
      List<Map<String, dynamic>> msgs) {
    final list = [for (final m in msgs) _shortened(m)];
    var total = 64;
    final sizes = [
      for (final m in list) utf8.encode(jsonEncode(m)).length + 1,
    ];
    for (final n in sizes) {
      total += n;
    }
    final budget = sizes.isNotEmpty && 64 + sizes.last > rowMaxBytes
        ? rowHardBytes
        : rowMaxBytes;
    for (var i = 0; i < list.length && total > budget; i++) {
      final shed = _withoutText(list[i]);
      if (identical(shed, list[i])) continue;
      final n = utf8.encode(jsonEncode(shed)).length + 1;
      total -= sizes[i] - n;
      sizes[i] = n;
      list[i] = shed;
    }
    var start = 0;
    while (total > budget && start < list.length - 1) {
      total -= sizes[start++];
    }
    return start == 0 ? list : list.sublist(start);
  }

  Future<String?> _seal(String plaintext) async {
    final size = utf8.encode(plaintext).length;
    if (size > sealMaxBytes) return null;
    if (size <= partBytes) return _sealPart(plaintext);
    final sealed = <String>[];
    for (final part in splitParts(plaintext)) {
      await _breathe();
      final blob = await _sealPart(part);
      if (blob == null) return null;
      sealed.add(blob);
    }
    return partsPrefix + jsonEncode(sealed);
  }

  Future<String?> _sealPart(String plaintext) async {
    if (!_identity.present) return null;
    final signer = _identity.signer;
    final self = signer.pubkey;
    final String inner;
    try {
      inner = await signer.nip44Encrypt(self, plaintext).timeout(stepTimeout);
    } catch (_) {
      return null;
    }
    final kemPk = _identity.kemPublicKey;
    if (_hybrid && kemPk != null) {
      try {
        return await pq.pq2Seal(inner, self, self, kemPk);
      } catch (_) {
      }
    }
    return inner;
  }

  final Map<String, String> _opened = {};

  Future<String> _open(String blob) async {
    final key = _sha256Hex(blob);
    final held = _opened[key];
    if (held != null) return held;
    final plain = await _openWith(_identity.signer, blob);
    _remember(key, plain);
    return plain;
  }

  final Map<String, String> _appliedBlobs = {};
  Map<String, String> _pulledBlobs = {};
  Map<String, Object?> _unchanged = {};

  bool _alreadyApplied(Map<String, dynamic> remote, String key) =>
      _unchanged.containsKey(key) && identical(_unchanged[key], remote[key]);

  static Future<void> _breathe() => Future<void>.delayed(Duration.zero);

  void _remember(String key, String plain) {
    if (_opened.length >= 2000) _opened.remove(_opened.keys.first);
    _opened[key] = plain;
  }

  Future<String> _openWith(EventSigner signer, String blob) async {
    if (!_isParts(blob)) return _openPart(signer, blob);
    final plain = StringBuffer();
    for (final part in _partsOf(blob)) {
      await _breathe();
      plain.write(await _openPart(signer, part));
    }
    return plain.toString();
  }

  Future<String> _openPart(EventSigner signer, String blob) async {
    final self = signer.pubkey;
    if (pq.isPq2Payload(blob)) {
      final kems = _identity.kemCandidates();
      if (kems.isEmpty) throw StateError('needs the post-quantum root');
      Object? lastErr;
      for (final k in kems) {
        String inner;
        try {
          inner = await pq.pq2Open(blob, self, self, k.kemSk, k.kemPk);
        } catch (e) {
          lastErr = e;
          continue;
        }
        return signer.nip44Decrypt(self, inner).timeout(stepTimeout);
      }
      throw lastErr ?? StateError('the post-quantum layer did not open');
    }
    return signer.nip44Decrypt(self, blob).timeout(stepTimeout);
  }

  static int _stamp(Object? record) {
    if (record is! Map) return 0;
    for (final key in const ['updatedAt', 'at', 'createdAt', 'ts']) {
      final v = record[key];
      if (v is num && v != 0) return v.toInt();
    }
    return 0;
  }

  static List<Map<String, dynamic>> _mergeById(
    List<Map<String, dynamic>> mine,
    List<Map<String, dynamic>> theirs,
    Map<String, int> graves,
  ) {
    final out = <String, Map<String, dynamic>>{};
    for (final record in [...theirs, ...mine]) {
      final id = record['id'];
      if (id is! String || id.isEmpty) continue;
      if (graves.containsKey(id)) continue;
      final held = out[id];
      if (held == null || (_stamp(record) >= _stamp(held) && !(record['cut'] != null && held['cut'] == null))) out[id] = record;
    }
    return out.values.toList();
  }

  static List<Map<String, dynamic>> mergeSchedules(
    List<Map<String, dynamic>> mine,
    List<Map<String, dynamic>> theirs,
    Map<String, int> graves,
  ) {
    final sides = <Object?, List<Map<String, dynamic>>>{};
    for (final record in [...theirs, ...mine]) {
      (sides[record['id']] ??= []).add(record);
    }
    return [
      for (final kept in _mergeById(mine, theirs, graves))
        () {
          var ran = kept;
          for (final r in sides[kept['id']] ?? const <Map<String, dynamic>>[]) {
            if (_num(r['lastRunAt']) > _num(ran['lastRunAt'])) ran = r;
          }
          final ranAt = _num(ran['lastRunAt']);
          if (identical(ran, kept) || ranAt <= _num(kept['lastRunAt'])) {
            return kept;
          }
          final out = {...kept, 'lastRunAt': ranAt};
          final runs = _num(ran['runs']);
          out['runs'] = _num(kept['runs']) > runs ? _num(kept['runs']) : runs;
          if (_num(kept['nextAt']) <= ranAt) {
            out['nextAt'] = ran['nextAt'];
            out['enabled'] = ran['enabled'];
          }
          return out;
        }()
    ];
  }

  static int _num(Object? v) => v is num ? v.toInt() : 0;

  static List<Map<String, dynamic>> _lastVersions(Object? versions, int n) {
    final list = _maps(versions);
    return list.length > n ? list.sublist(list.length - n) : list;
  }

  static List<TaskTranscript> fitTranscripts(
      Map<String, dynamic> entry, List<TaskTranscript> list) {
    if (list.isEmpty) return const [];
    final room = ((sealMaxBytes - utf8.encode(jsonEncode(entry)).length - 4096) / 3).floor();
    final budget = room < TaskTranscript.syncMaxChars ? room : TaskTranscript.syncMaxChars;
    if (budget <= 0) return const [];
    final fitted = TaskTranscript.fit(list, budget);
    return jsonEncode([for (final x in fitted) x.toJson()]).length > budget ? const [] : fitted;
  }

  static List<Map<String, dynamic>> fitArtifacts(
      String convId, List<Map<String, dynamic>> list) {
    var arts = [
      for (final a in list) {...a, 'versions': _lastVersions(a['versions'], artifactVersions)}
    ];
    int size() => jsonEncode({'id': convId, 'artifacts': arts}).length;
    if (size() > artifactMaxChars) {
      arts = [
        for (final a in arts) {...a, 'versions': _lastVersions(a['versions'], 1)}
      ];
    }
    arts.sort((a, b) => _num(a['createdAt']).compareTo(_num(b['createdAt'])));
    while (arts.isNotEmpty && size() > artifactMaxChars) {
      arts.removeAt(0);
    }
    return arts;
  }

  static List<Map<String, dynamic>> _mergeVersions(Object? a, Object? b) {
    final seen = <String, Map<String, dynamic>>{};
    for (final v in [..._maps(a), ..._maps(b)]) {
      if (v['body'] is! String) continue;
      seen.putIfAbsent('${_num(v['at'])}|${v['body']}', () => v);
    }
    final out = seen.values.toList()
      ..sort((x, y) => _num(x['at']).compareTo(_num(y['at'])));
    return out.length > artifactKeptVersions
        ? out.sublist(out.length - artifactKeptVersions)
        : out;
  }

  static List<Map<String, dynamic>> mergeArtifacts(
    List<Map<String, dynamic>> mine,
    List<Map<String, dynamic>> theirs,
    Map<String, int> graves,
  ) {
    final byId = <String, Map<String, dynamic>>{};
    for (final a in mine) {
      final id = a['id'];
      if (id is String && id.isNotEmpty && !graves.containsKey(id)) byId[id] = a;
    }
    for (final t in theirs) {
      final id = t['id'];
      if (id is! String || id.isEmpty || graves.containsKey(id)) continue;
      final m = byId[id];
      if (m == null) {
        byId[id] = {...t, 'versions': _mergeVersions(const [], t['versions'])};
        continue;
      }
      final newer = _num(t['updatedAt']) > _num(m['updatedAt']) ? t : m;
      byId[id] = {...newer, 'versions': _mergeVersions(m['versions'], t['versions'])};
    }
    return byId.values.toList()
      ..sort((a, b) => _num(a['createdAt']).compareTo(_num(b['createdAt'])));
  }

  static List<Artifact> _artifactsFrom(List<Map<String, dynamic>> list) {
    final out = <Artifact>[];
    for (final j in list) {
      try {
        out.add(Artifact.fromJson(j));
      } catch (_) {}
    }
    return out;
  }

  static bool _messagesChanged(List<ChatMessage> mine, List<ChatMessage> merged) {
    if (merged.length != mine.length) return true;
    final held = {for (final m in mine) m.id: jsonEncode(m.toJson())};
    for (final m in merged) {
      if (held[m.id] != jsonEncode(m.toJson())) return true;
    }
    return false;
  }

  static bool _carriesSecret(Map<String, dynamic>? row, List<String> marks) =>
      row != null && marks.any((f) => row[f] is String);

  static Map<String, dynamic> _secretOf(
      Map<String, dynamic>? row, List<String> fields, String at, String from) {
    final out = <String, dynamic>{'from': from};
    for (final f in fields) {
      final v = row == null ? null : row[f];
      out[f] = v is String ? v : '';
    }
    final stamp = row == null ? null : row[at];
    out[at] = stamp is num ? stamp.toInt() : 0;
    return out;
  }

  static Map<String, dynamic> pickSecret(
    Map<String, dynamic>? mine,
    Map<String, dynamic>? theirs,
    List<String> fields,
    String at, [
    List<String>? marks,
  ]) {
    final held = _secretOf(mine, fields, at, 'mine');
    if (!_carriesSecret(theirs, marks ?? fields)) return held;
    final came = _secretOf(theirs, fields, at, 'theirs');
    final heldAt = held[at] as int;
    final cameAt = came[at] as int;
    if (cameAt > heldAt) return came;
    if (fields.any((f) => (held[f] as String).isNotEmpty)) return held;
    if (cameAt == 0 || cameAt == heldAt) {
      return fields.any((f) => (came[f] as String).isNotEmpty) ? came : held;
    }
    return held;
  }

  static List<Map<String, dynamic>> mergeRepos(
    List<Map<String, dynamic>> mine,
    List<Map<String, dynamic>> theirs,
    Map<String, int> graves,
  ) {
    final byId = {for (final r in mine) r['id']: r};
    final theirsById = {
      for (final r in theirs)
        if (r['id'] is String) r['id']: r
    };
    return [
      for (final r in _mergeById(mine, theirs, graves))
        () {
          final kept = pickSecret(
              byId[r['id']], theirsById[r['id']], const ['token'], 'tokenAt');
          final copy = {...r}
            ..remove('token')
            ..remove('tokenAt');
          final token = kept['token'] as String;
          if (token.isNotEmpty) {
            copy['token'] = token;
            copy.remove('tokenElsewhere');
          }
          final at = kept['tokenAt'] as int;
          if (at > 0) copy['tokenAt'] = at;
          return copy;
        }()
    ];
  }

  Future<bool> _mergeWallet(Object? got) async {
    if (got is! Map) return false;
    final at = got['at'];
    final uri = '${got['uri'] ?? ''}';
    if (at is! int ||
        at <= 0 ||
        at > DateTime.now().add(const Duration(days: 1)).millisecondsSinceEpoch ||
        (uri.isNotEmpty && NwcLink.parse(uri) == null)) {
      return false;
    }
    final mine = await _store.walletLink();
    if (mine == null ? uri.isEmpty : (mine['at'] as int) >= at) return false;
    final name = String.fromCharCodes('${got['name'] ?? ''}'.runes.take(40));
    await _store.saveWalletLink({'uri': uri, 'name': name, 'at': at});
    return true;
  }

  static Map<String, dynamic> _overlay(Object? raw, Map<String, dynamic> mine) {
    if (raw is! Map) return mine;
    final out = <String, dynamic>{};
    raw.forEach((k, v) => out['$k'] = v);
    mine.forEach((k, v) {
      final was = out[k];
      if (v is Map<String, dynamic> && was is Map) {
        out[k] = _overlay(was, v);
      } else if (v is List && was is List && v.length == was.length) {
        out[k] = [
          for (var i = 0; i < v.length; i++)
            v[i] is Map<String, dynamic>
                ? _overlay(was[i], v[i] as Map<String, dynamic>)
                : v[i]
        ];
      } else {
        out[k] = v;
      }
    });
    return out;
  }

  static List<Map<String, dynamic>> _maps(Object? value) => value is List
      ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList()
      : const [];

  Map<String, dynamic>? _remoteRecord(String path, String id) {
    Object? held = _overlaySource;
    for (final step in path.split('.')) {
      if (held is! Map) return null;
      held = held[step];
    }
    final list = held is Map ? held['messages'] : held;
    for (final record in _maps(list)) {
      if (record['id'] == id) return record;
    }
    return null;
  }

  static Map<String, dynamic> _convToWire(Conversation conv, Map<String, dynamic>? raw) {
    final mine = conv.toJson();
    mine.remove('satsSpent');
    mine['stats'] = {
      'messages': conv.messageCount,
      'credits': conv.creditsSpent,
      if (conv.satsSpent != null) 'sats': conv.satsSpent,
    };
    final out = _overlay(raw, mine);
    if (!mine.containsKey('contextSize')) out.remove('contextSize');
    return out;
  }

  static Conversation _convFromWire(Map<String, dynamic> j) {
    final stats = j['stats'];
    if (stats is Map) {
      j = {...j};
      j['messageCount'] ??= stats['messages'];
      j['creditsSpent'] ??= stats['credits'];
      if (stats['sats'] is num) j['satsSpent'] = stats['sats'];
    }
    return Conversation.fromJson(j);
  }

  static Map<String, dynamic> _msgToWire(ChatMessage msg, Map<String, dynamic>? raw) {
    final mine = msg.toJson();
    mine['ts'] = msg.at.millisecondsSinceEpoch;
    final out = _overlay(raw, mine);
    if (msg.resume == null) out.remove('resume');
    return out;
  }

  static ChatMessage _msgFromWire(Map<String, dynamic> j) {
    if (j['at'] == null && j['ts'] != null) {
      j = {...j};
      j['at'] = j['ts'];
    }
    return ChatMessage.fromJson(j);
  }

  static Map<String, dynamic> _settingsToWire(AppSettings s, Object? raw) {
    final mine = s.toJson();
    mine['sidebarGrouping'] = s.grouping.name;
    mine['defaultPersona'] = s.defaultPersonaId;
    mine['defaultRepos'] = s.defaultRepoIds;
    mine['showTokenEstimate'] = s.showCostEstimate;
    return _overlay(raw, mine);
  }

  static const Map<String, String> _settingsAliases = {
    'sidebarGrouping': 'grouping',
    'defaultPersona': 'defaultPersonaId',
    'defaultRepos': 'defaultRepoIds',
    'showTokenEstimate': 'showCostEstimate',
  };

  static AppSettings _settingsFromWire(Map<String, dynamic> j) {
    j = {...j};
    j['grouping'] ??= j['sidebarGrouping'];
    j['defaultPersonaId'] ??= j['defaultPersona'];
    j['defaultRepoIds'] ??= j['defaultRepos'];
    j['showCostEstimate'] ??= j['showTokenEstimate'];
    return AppSettings.fromJson(j);
  }

  static Map<String, dynamic> chatToWire(Conversation conv) =>
      _convToWire(conv, null);

  static Conversation chatFromWire(Map<String, dynamic> j) => _convFromWire(j);

  static Map<String, dynamic> messageToWire(ChatMessage msg) =>
      _msgToWire(msg, null);

  static ChatMessage messageFromWire(Map<String, dynamic> j) =>
      _msgFromWire(j);

  static Map<String, dynamic> settingsToWire(AppSettings s) =>
      _settingsToWire(s, null);

  Future<Map<String, dynamic>> snapshot({bool bare = false}) async {
    _bare = bare;
    try {
      return await _snapshot();
    } finally {
      _bare = false;
    }
  }

  List<Map<String, dynamic>> _supportWire() =>
      [for (final m in _store.messages(kSupportChatId)) _msgToWire(m, null)];

  Future<Map<String, int>> _liveGraves() async {
    final graves = _store.syncGraves();
    if (graves.containsKey(kSupportChatId) &&
        supportOutlivesGrave(graves, [_supportWire()]) > 0) {
      graves.remove(kSupportChatId);
      await _store.saveSyncGraves(graves);
    }
    return graves;
  }

  Future<Map<String, dynamic>> _snapshot() async {
    final graves = await _liveGraves();
    final out = <String, dynamic>{};

    out['settings'] = {
      ..._settingsToWire(_store.settings(), _overlaySource['settings']),
      ..._store.modelPick(),
    };

    final library = <String, dynamic>{
      'personas': [
        for (final p in _store.customPersonas())
          _overlay(_remoteRecord('library.personas', p.id), p.toJson())
      ],
      if (_store.getString('prompts') != null)
        'prompts': [
          for (final p in _store.prompts())
            _overlay(_remoteRecord('library.prompts', p.id), p.toJson())
        ],
      'workspaces': [
        for (final w in _store.workspaces())
          _overlay(_remoteRecord('library.workspaces', w.id), w.toJson())
      ],
      'folders': [
        for (final f in _store.folders())
          _overlay(_remoteRecord('library.folders', f.id), f.toJson())
      ],
      'schedules': [
        for (final s in _store.schedules())
          _overlay(_remoteRecord('library.schedules', s.id), s.toJson())
      ],
      'memories': [
        for (final m in _store.memories())
          _overlay(_remoteRecord('library.memories', m.id), m.toJson())
      ],
      'bots': [
        for (final b in _store.bots())
          _overlay(_remoteRecord('library.bots', b.id), b.toJson())
      ],
      'favouriteModels': _store.favouriteModels(),
    };
    library['repos'] = [
      for (final r in await _store.repos())
        _overlay(_remoteRecord('library.repos', r.id), {
          ...r.toJson(),
          'token': r.token,
          'tokenAt': r.tokenAt,
          'tokenElsewhere': r.token.isNotEmpty,
        })
    ];
    library['skills'] = [
      for (final k in await _store.skills()) _overlay(_remoteRecord('library.skills', k.id), k.toJson())
    ];
    library['connectors'] = [
      for (final c in await _store.connectors())
        _overlay(_remoteRecord('library.connectors', c.id), c.toSyncJson())
    ];
    final nwc = await _store.walletLink();
    if (nwc != null) library['nwc'] = nwc;
    out['library'] = library;

    final chats = _store
        .conversations()
        .where((c) =>
            c.id.isNotEmpty &&
            !c.ephemeral &&
            !_store.isGhost(c.id) &&
            !graves.containsKey(c.id))
        .take(maxChats)
        .toList();
    out['chats'] = [
      for (final c in chats) _convToWire(c, _remoteRecord('chats', c.id))
    ];
    for (final conv in chats) {
      await _breathe();
      final msgs = _store.messages(conv.id);
      if (msgs.isEmpty) continue;
      final kept = msgs.length > maxMessages
          ? msgs.sublist(msgs.length - maxMessages)
          : msgs;
      final entry = <String, dynamic>{
        'id': conv.id,
        'messages': fitMessages([
          for (final m in kept)
            syncMessage(_msgToWire(m, _remoteRecord('chat-${conv.id}', m.id)))
        ]),
      };
      final tx = fitTranscripts(entry, _store.transcripts(conv.id));
      if (tx.isNotEmpty) entry['transcripts'] = [for (final x in tx) x.toJson()];
      out['chat-${conv.id}'] = entry;
      out.addAll(_longRows(
          conv.id, kept, (entry['messages'] as List).cast<Map<String, dynamic>>()));
    }
    final knownRows = {..._names.values, ..._remote.keys};
    for (final conv in chats) {
      await _breathe();
      final arts = [
        for (final a in _store.artifacts(conv.id))
          if (a.id.isNotEmpty && !graves.containsKey(a.id)) a.toJson()
      ];
      if (arts.isEmpty && !knownRows.contains('arts-${conv.id}')) continue;
      out['arts-${conv.id}'] = {
        'id': conv.id,
        'artifacts': fitArtifacts(conv.id, arts),
      };
    }
    final anonKeys = _anon?.syncValue();
    if (anonKeys != null) out['anonKeys'] = anonKeys;
    final supportTokens = SupportTokens.entries(_store);
    if (supportTokens.isNotEmpty) out['supportTokens'] = supportTokens;
    final liveKey = live?.copy();
    if (liveKey != null) out['live'] = liveKey;
    final held = jobs.all();
    if (held.isNotEmpty) out['jobs'] = held;
    out['graves'] = graves;
    return out;
  }

  Future<List<String>> apply(Map<String, dynamic> remote) =>
      _store.quiet(() => _apply(remote));

  Future<List<String>> applyLive(Map<String, dynamic> remote) async =>
      enabled && !blocked ? await _applyAlone(remote, _gen) ?? const [] : const [];

  Future<List<String>> _apply(Map<String, dynamic> remote) async {
    final touched = <String>[];
    if (remote['jobs'] != null && await jobs.merge(remote['jobs'])) touched.add('jobs');
    if (remote['live'] != null) await live?.merge(remote['live']);
    final mineGraves = await _liveGraves();
    final graves = {...mineGraves};
    final theirGraves = remote['graves'];
    if (theirGraves is Map) {
      theirGraves.forEach((k, v) {
        if (v is num) graves['$k'] = v.toInt();
      });
    }
    final heldGrave = mineGraves[kSupportChatId] ?? 0;
    if ((graves[kSupportChatId] ?? 0) < heldGrave) {
      graves[kSupportChatId] = heldGrave;
    }
    final supportEntry = remote['chat-$kSupportChatId'];
    final supportCut = supportOutlivesGrave(graves, [
      _supportWire(),
      if (supportEntry is Map) supportEntry['messages'],
    ]);
    if (supportCut > 0) {
      graves.remove(kSupportChatId);
      final held = _store.messages(kSupportChatId);
      final kept = [
        for (final m in held)
          if (m.at.millisecondsSinceEpoch > supportCut) m
      ];
      if (kept.length != held.length) {
        await _store.saveMessages(kSupportChatId, kept);
        touched.add('chat-$kSupportChatId');
      }
    }
    await _store.saveSyncGraves(graves);

    final settings = remote['settings'];
    if (settings is Map) {
      final raw = settings.cast<String, dynamic>();
      final theirs = _settingsFromWire(raw).toJson();
      final carried = {
        ...raw.keys,
        for (final e in _settingsAliases.entries)
          if (raw.containsKey(e.key)) e.value,
      };
      if (!AppSettings.movedCarryDefault(raw) && raw['autoContinue'] == 25) {
        carried.remove('autoContinue');
      }
      final dirty = _store.settingsDirty();
      final mine = _store.settings().toJson();
      final merged = {
        ...mine,
        for (final e in theirs.entries)
          if (carried.contains(e.key) && !dirty.contains(e.key))
            e.key: e.value,
      };
      final theirAt = settings['nicknameAt'];
      if (theirAt is num && theirAt.toInt() > (mine['nicknameAt'] as int? ?? 0)) {
        merged['nickname'] =
            settings['nickname'] is String ? settings['nickname'] : '';
        merged['nicknameAt'] = theirAt.toInt();
      } else {
        merged['nickname'] = mine['nickname'];
        merged['nicknameAt'] = mine['nicknameAt'];
      }
      await _store.saveSettings(AppSettings.fromJson(merged));
      final pick = _store.modelPick();
      var picked = false;
      for (final k in const ['proModel', 'mediaModel']) {
        if (!raw.containsKey(k) || dirty.contains(k)) continue;
        final v = raw[k];
        pick[k] = v is Map ? Map<String, dynamic>.from(v) : null;
        picked = true;
      }
      if (picked) {
        await _store.saveModelPick(pick['proModel'], pick['mediaModel'], mark: false);
      }
      touched.add('settings');
    }

    final library = remote['library'];
    if (library is Map) {
      Future<void> foldList(
        String name,
        List<Map<String, dynamic>> mine,
        Future<void> Function(List<Map<String, dynamic>>) save,
      ) async {
        final theirs = library[name];
        if (theirs is! List) return;
        await save(name == 'schedules'
            ? mergeSchedules(mine, _maps(theirs), graves)
            : _mergeById(mine, _maps(theirs), graves));
        touched.add(name);
      }

      await foldList(
        'personas',
        [for (final p in _store.customPersonas()) p.toJson()],
        (merged) => _store
            .savePersonas([for (final j in merged) Persona.fromJson(j)]),
      );
      await foldList(
        'prompts',
        [for (final p in _store.prompts()) p.toJson()],
        (merged) => _store
            .savePrompts([for (final j in merged) SavedPrompt.fromJson(j)]),
      );
      await foldList(
        'workspaces',
        [for (final w in _store.workspaces()) w.toJson()],
        (merged) => _store
            .saveWorkspaces([for (final j in merged) Workspace.fromJson(j)]),
      );
      await foldList(
        'folders',
        [for (final f in _store.folders()) f.toJson()],
        (merged) => _store
            .saveFolders([for (final j in merged) ChatFolder.fromJson(j)]),
      );
      await foldList(
        'schedules',
        [for (final s in _store.schedules()) s.toJson()],
        (merged) => _store
            .saveSchedules([for (final j in merged) Schedule.fromJson(j)]),
      );
      await foldList(
        'memories',
        [for (final m in _store.memories()) m.toJson()],
        (merged) =>
            _store.saveMemories([for (final j in merged) Memory.fromJson(j)]),
      );
      await foldList(
        'bots',
        [for (final b in _store.bots()) b.toJson()],
        (merged) => _store.saveBots([for (final j in merged) Bot.fromJson(j)]),
      );

      final favourites = library['favouriteModels'];
      if (favourites is List) {
        final merged = <String>{
          ..._store.favouriteModels(),
          ...favourites.map((e) => '$e'),
        };
        await _store.saveFavouriteModels(merged.toList());
        touched.add('favouriteModels');
      }

      final repos = library['repos'];
      if (repos is List) {
        final mine = await _store.repos();
        final merged = mergeRepos(
            [for (final r in mine) r.toJson()], _maps(repos), graves);
        await _store.saveRepos([for (final j in merged) GitRepo.fromJson(j)]);
        touched.add('repos');
      }

      final skills = library['skills'];
      if (skills is List) {
        final mine = await _store.skills();
        final merged = _mergeById([for (final k in mine) k.toJson()], _maps(skills), graves);
        await _store.saveSkills([
          for (final j in merged)
            if (Skill.fromJson(j) != null) Skill.fromJson(j)!
        ]);
        touched.add('skills');
      }

      final connectors = library['connectors'];
      if (connectors is List) {
        final mine = await _store.connectors();
        final merged = _mergeById(
            [for (final c in mine) c.toJson()], _maps(connectors), graves);
        await _store.saveConnectors(
            Connectors.keepSecrets(mine, merged, _maps(connectors)));
        touched.add('connectors');
      }

      if (await _mergeWallet(library['nwc'])) touched.add('nwc');
    }

    final chats = remote['chats'];
    if (chats is List) {
      final mine = _store.conversations();
      final ghosts = {
        for (final c in mine)
          if (_store.isGhost(c.id)) c.id
      };
      final incoming = [
        for (final j in _maps(chats))
          if (j['id'] is String && !ghosts.contains(j['id'])) j
      ];
      final merged =
          _mergeById([for (final c in mine) _convToWire(c, null)], incoming, graves)
              .map(_convFromWire)
              .toList()
            ..sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
      await _store.saveConversations(merged);
      touched.add('chats');
    }

    final anon = _anon;
    if (anon != null &&
        remote['anonKeys'] != null &&
        !_alreadyApplied(remote, 'anonKeys') &&
        await anon.mergeSync(remote['anonKeys'])) {
      touched.add('anonKeys');
    }

    if (remote['supportTokens'] != null &&
        !_alreadyApplied(remote, 'supportTokens') &&
        await SupportTokens.absorb(_store, remote['supportTokens'])) {
      touched.add('supportTokens');
    }

    final joined = _longSets(remote);
    final joinedChats = <String>{};
    for (final key in remote.keys) {
      if (!key.startsWith('chat-') || _alreadyApplied(remote, key)) continue;
      await _breathe();
      final entry = remote[key];
      if (entry is! Map) continue;
      final id = entry['id'];
      if (id is! String || id.isEmpty) continue;
      if (graves.containsKey(id) || _store.isGhost(id)) continue;
      joinedChats.add(id);
      final mine = _store.messages(id);
      final theirs = _rejoined(id, _maps(entry['messages']), joined);
      final mineWire = _rejoined(id, [for (final m in mine) _msgToWire(m, null)], joined,
          needLong: false);
      final merged = keepLocal(
              _mergeById(
                mineWire,
                supportCut > 0 && id == kSupportChatId
                    ? [
                        for (final m in theirs)
                          if (supportMessageAt(m) > supportCut) m
                      ]
                    : theirs,
                graves,
              ),
              mineWire)
          .map(_msgFromWire)
          .toList()
        ..sort((a, b) => a.at.compareTo(b.at));
      if (_messagesChanged(mine, merged)) {
        await _store.saveMessages(id, merged);
        touched.add(key);
      }
      final txs = entry['transcripts'];
      if (txs is List && txs.isNotEmpty) {
        final held = _store.transcripts(id);
        final both = TaskTranscript.mergeList(held, txs);
        String sum(List<TaskTranscript> l) => jsonEncode([for (final x in l) x.toJson()]);
        if (sum(both) != sum(TaskTranscript.mergeList(held, const []))) {
          await _store.saveTranscripts(id, both);
          if (!touched.contains(key)) touched.add(key);
        }
      }
    }

    for (final set in joined.values) {
      if (joinedChats.contains(set.chat) || graves.containsKey(set.chat) || _store.isGhost(set.chat)) {
        continue;
      }
      final mine = _store.messages(set.chat);
      final wants = set.a == null
          ? mine.any((m) => m.id == set.x && m.cut > 0)
          : mine.any((m) => m.id == set.x && m.attachments.any((x) => x.id == set.a && x.text == null));
      if (!wants) continue;
      await _store.saveMessages(set.chat, [
        for (final m in _rejoined(set.chat, [for (final m in mine) _msgToWire(m, null)], joined,
            needLong: false))
          _msgFromWire(m)
      ]);
      touched.add('chat-${set.chat}');
    }

    for (final key in remote.keys) {
      if (!key.startsWith('arts-') || _alreadyApplied(remote, key)) continue;
      await _breathe();
      final entry = remote[key];
      if (entry is! Map || entry['artifacts'] is! List) continue;
      final id = entry['id'];
      if (id is! String || id.isEmpty) continue;
      if (graves.containsKey(id) || _store.isGhost(id)) continue;
      final mine = [for (final a in _store.artifacts(id)) a.toJson()];
      final merged = _artifactsFrom(
          mergeArtifacts(mine, _maps(entry['artifacts']), graves));
      if (jsonEncode(mine) != Artifact.encodeList(merged)) {
        await _store.saveArtifacts(id, merged);
        touched.add(key);
      }
    }
    return touched;
  }

  void _load() {
    final pk = _identity.present ? _identity.pubkey : null;
    if (_statePk == pk) return;
    _statePk = pk;
    _pending = null;
    _hashes.clear();
    _names.clear();
    _prints.clear();
    if (pk == null) return;
    final raw = _store.getString('sync_hashes');
    if (raw == null) return;
    try {
      final held = jsonDecode(raw);
      if (held is! Map || held['pk'] != pk) return;
      void fill(Map<String, String> into, Object? from) {
        if (from is! Map) return;
        from.forEach((k, v) {
          if (v is String) into['$k'] = v;
        });
      }

      fill(_hashes, held['hashes']);
      fill(_names, held['names']);
      fill(_prints, held['prints']);
    } catch (_) {}
  }

  Future<void> _saveHashes() async {
    final pk = _statePk;
    if (pk == null || !_identity.present || pk != _identity.pubkey) return;
    await _store.setString(
        'sync_hashes',
        jsonEncode({
          'pk': pk,
          'hashes': _hashes,
          'names': _names,
          'prints': _prints,
        }));
  }

  ({int cursor, int now, int fullAt})? cursor() {
    if (!_identity.present) return null;
    final raw = _store.getString('sync_cursor');
    if (raw == null) return null;
    try {
      final held = jsonDecode(raw);
      if (held is! Map || held['pk'] != _identity.pubkey) return null;
      final c = held['cursor'];
      final n = held['now'];
      final f = held['fullAt'];
      if (c is! num || n is! num) return null;
      return (cursor: c.toInt(), now: n.toInt(), fullAt: f is num ? f.toInt() : 0);
    } catch (_) {
      return null;
    }
  }

  int? since() {
    if (blocked) return null;
    final held = cursor();
    if (held == null) return null;
    final age = clock() - held.fullAt;
    if (age < 0 || age >= fullEveryMs) return null;
    return math.max(0, math.min(held.cursor, held.now - overlapMs));
  }

  Future<void> _commit() async {
    final p = _pending;
    _pending = null;
    if (p == null || !_identity.present || p.pk != _identity.pubkey) return;
    final held = cursor();
    await _store.setString(
        'sync_cursor',
        jsonEncode({
          'pk': p.pk,
          'cursor': p.cursor,
          'now': p.now,
          'fullAt': p.full ? p.at : (held?.fullAt ?? 0),
        }));
  }

  Future<
      ({
        Map<String, dynamic> out,
        Map<String, String> pulled,
        Map<String, String> hashes,
        Map<String, String> names,
        int unreadable
      })> _decode(Map categories) async {
    final out = <String, dynamic>{};
    final pulled = <String, String>{};
    final hashes = <String, String>{};
    final names = <String, String>{};
    var unreadable = 0;
    for (final row in categories.entries) {
      final entry = row.value;
      if (entry is! Map) continue;
      final blob = entry['blob'];
      if (blob is! String || blob.isEmpty) continue;
      await _breathe();
      Object? payload;
      try {
        payload = jsonDecode(await _open(blob));
        _beat();
      } on TimeoutException {
        rethrow;
      } catch (_) {
        unreadable++;
        continue;
      }
      if (payload is! Map) continue;
      final name = payload['__cat'];
      if (name is! String || name.isEmpty) continue;
      if (name == StorageSync.pqRootDTag) continue;
      out[name] = payload.containsKey('v') ? payload['v'] : payload;
      pulled[name] = _sha256Hex(blob);
      if (row.key == categoryFor(name)) {
        final plain = jsonEncode({'__cat': name, 'v': out[name]});
        hashes[row.key as String] = _sha256Hex(
            '${_identity.pubkey}|${blobMode(blob)}|$plain');
        names[row.key as String] = name;
      }
    }
    return (
      out: out,
      pulled: pulled,
      hashes: hashes,
      names: names,
      unreadable: unreadable
    );
  }

  Future<Map<String, dynamic>?> pull({bool full = false}) => _pull(full: full);

  Future<Map<String, dynamic>?> _pull({bool full = false, int? gen}) async {
    bool stale() => gen != null && !_live(gen);
    _load();
    final data = await _storage.settingsRead(_identity.signer,
        since: full ? null : since(), onPage: _beat, stop: stale);
    if (stale()) return null;
    _beat();
    final categories = data == null ? null : data['categories'];
    if (categories is! Map) return null;
    final isFull = data!['full'] != false;
    final ({
      Map<String, dynamic> out,
      Map<String, String> pulled,
      Map<String, String> hashes,
      Map<String, String> names,
      int unreadable
    }) read;
    try {
      read = await _decode(categories);
    } on TimeoutException {
      return null;
    }
    if (stale()) return null;
    _hashes.addAll(read.hashes);
    _names.addAll(read.names);
    if (isFull) blocked = read.unreadable > 0 && read.out.isEmpty;
    _lastPullFull = isFull;
    _pulledBlobs = read.pulled;
    _unchanged = {
      for (final e in read.pulled.entries)
        if (_appliedBlobs[e.key] == e.value) e.key: read.out[e.key]
    };
    final c = data['cursor'];
    final n = data['now'];
    _pending = c is num && n is num
        ? (
            pk: _identity.pubkey,
            cursor: c.toInt(),
            now: n.toInt(),
            full: isFull,
            at: clock(),
          )
        : null;
    await _saveHashes();
    return read.out;
  }

  Future<bool> _fetch(List<String> categories, int gen) async {
    for (var i = 0; i < categories.length; i += 10) {
      final data = await _storage.settingsGet(_identity.signer,
          only: categories.sublist(i, math.min(i + 10, categories.length)));
      if (!_live(gen)) return false;
      _beat();
      final rows = data == null ? null : data['categories'];
      if (rows is! Map) return false;
      final read = await _decode(rows);
      if (!_live(gen)) return false;
      _hashes.addAll(read.hashes);
      _names.addAll(read.names);
      _remote.addAll(read.out);
    }
    return true;
  }

  static String _print(Object? value) => _sha256Hex(jsonEncode(value));

  static bool _tooLong(String dTag, Object? value) =>
      utf8.encode(jsonEncode({'__cat': dTag, 'v': value})).length > sealMaxBytes;

  Future<bool> push(String dTag, Object? value) => _push(dTag, value);

  static const int casRetries = 3;

  Future<bool> _push(String dTag, Object? value, {int? gen}) async {
    bool stale() => gen != null && !_live(gen);
    if (blocked) return false;
    _load();
    final category = categoryFor(dTag);
    var current = value;
    String? base;
    for (var attempt = 0; attempt <= casRetries; attempt++) {
      final plain = jsonEncode({'__cat': dTag, 'v': current});
      final hash =
          _sha256Hex('${_identity.pubkey}|${_hybrid ? 'pq' : 'c'}|$plain');
      if (_hashes[category] == hash) {
        if (dTag == 'settings' && current is Map) {
          await _store.settlePushedSettings(
              _settingsFromWire(current.cast<String, dynamic>()).toJson());
        }
        return true;
      }
      final blob = await _seal(plain);
      if (blob == null) {
        if (!stale()) _reject(dTag, 'too large to seal');
        return false;
      }
      if (stale()) return false;
      final put = await _storage.settingsPut(_identity.signer,
          category: category,
          blob: blob,
          contentHash: hash,
          baseHash: base ?? _hashes[category] ?? '');
      if (stale()) return false;
      if (put.conflict) {
        base = put.current ?? '';
        if (value == null) continue;
        final merged = await _mergeFor(dTag, category, gen);
        if (merged == null || stale()) return false;
        current = merged.value;
        continue;
      }
      if (!put.ok) {
        final error = put.error;
        if (error != null) _reject(dTag, error);
        return false;
      }
      rejected.remove(dTag);
      _wrote = true;
      if (dTag == 'settings' && current is Map) {
        await _store.settlePushedSettings(
            _settingsFromWire(current.cast<String, dynamic>()).toJson());
      }
      _hashes[category] = hash;
      _names[category] = dTag;
      _remember(_sha256Hex(blob), plain);
      _appliedBlobs[dTag] = _sha256Hex(blob);
      return true;
    }
    return false;
  }

  Future<bool> _drop(String dTag, {int? gen}) async {
    if (blocked) return false;
    _load();
    final category = categoryFor(dTag);
    final ok = await _storage.settingsDelete(_identity.signer, category: category);
    if (!ok || (gen != null && !_live(gen))) return false;
    _hashes.remove(category);
    _names.remove(category);
    _prints.remove(category);
    _remote.remove(dTag);
    rejected.remove(dTag);
    _wrote = true;
    return true;
  }

  Future<({Object? value})?> _mergeFor(
      String dTag, String category, int? gen) async {
    final at = gen ?? _gen;
    if (!await _fetch([category], at)) return null;
    final theirs = _remote[dTag];
    if (theirs != null) {
      final applied = await _applyAlone({dTag: theirs}, at);
      if (applied == null) return null;
    }
    final local = await snapshot();
    return (value: local[dTag]);
  }

  Future<bool> Function()? beforeRun;

  Future<bool> _gateOpen() async {
    final gate = beforeRun;
    if (gate == null) return true;
    try {
      return await gate();
    } catch (_) {
      return true;
    }
  }

  Future<SyncRound> run() async {
    if (!enabled) return const SyncRound.skipped();
    if (!await _gateOpen()) return const SyncRound.skipped();
    final going = _running;
    if (going != null) {
      _again = true;
      return going;
    }
    return _start().done;
  }

  Future<SyncRound> kick() async {
    if (!enabled) return const SyncRound.skipped();
    if (!await _gateOpen()) return const SyncRound.skipped();
    return _restart().done;
  }

  Future<SyncRound> refresh() {
    if (!enabled) return Future.value(const SyncRound.skipped());
    return _restart().applied;
  }

  ({Future<SyncRound> done, Future<SyncRound> applied}) _restart() {
    _timer?.cancel();
    _timer = null;
    final done = _done;
    final applied = _applied;
    _abandon();
    final next = _start();
    if (done != null && !done.isCompleted) done.complete(next.done);
    if (applied != null && !applied.isCompleted) applied.complete(next.applied);
    return next;
  }

  void _abandon() {
    _gen++;
    _running = null;
    _again = false;
    _done = null;
    _applied = null;
  }

  ({Future<SyncRound> done, Future<SyncRound> applied}) _start() {
    final gen = ++_gen;
    final done = Completer<SyncRound>();
    final applied = Completer<SyncRound>();
    _done = done;
    _applied = applied;
    _running = done.future;
    void finish(SyncRound round) {
      if (!applied.isCompleted) applied.complete(round);
      if (!done.isCompleted) done.complete(round);
    }

    _beat();
    final every = stallLimit ~/ 4;
    final watchdog = Timer.periodic(every, (timer) {
      if (!_live(gen)) {
        timer.cancel();
        return;
      }
      if (_sinceBeat.elapsed <= stallLimit) return;
      timer.cancel();
      final again = _again;
      _abandon();
      finish(const SyncRound.failed());
      if (again) touch(const Duration(milliseconds: 600));
    });
    unawaited(_round(gen, applied).then(finish,
        onError: (_, _) => finish(const SyncRound.failed())).whenComplete(watchdog.cancel));
    return (done: done.future, applied: applied.future);
  }

  Future<List<String>?> _applyAlone(Map<String, dynamic> remote, int gen) async {
    while (_applying != null) {
      await _applying;
    }
    if (!_live(gen)) return null;
    final gate = Completer<void>();
    _applying = gate.future;
    try {
      return await apply(remote);
    } finally {
      _applying = null;
      gate.complete();
    }
  }

  Future<SyncRound> _round(int gen, Completer<SyncRound> applied) async {
    const stale = SyncRound.stale();
    var touched = <String>[];
    final clockStarted = Stopwatch()..start();
    try {
      final remote = await _pull(gen: gen);
      if (!_live(gen)) return stale;
      if (remote == null) return const SyncRound.offline();
      if (_lastPullFull) {
        _remote = remote;
        _remoteFull = true;
      } else {
        _remote = {..._remote, ...remote};
      }
      final merged = await _applyAlone(remote, gen);
      if (merged == null || !_live(gen)) return stale;
      touched = merged;
      _beat();
      _appliedBlobs.addAll(_pulledBlobs);
      _unchanged = {};
      if (blocked) return const SyncRound.blocked();
      await _commit();
      if (!_live(gen)) return stale;
      if (touched.isNotEmpty) {
        final watcher = onChange;
        if (watcher != null) watcher(touched);
      }
      if (!applied.isCompleted) applied.complete(SyncRound.ok(touched));
      await live?.ensure();
      if (!_live(gen)) return stale;
      _wrote = false;

      final known = {...remote.keys, ..._names.values};
      final drop = <String>{};
      final buried = _store.syncGraves();
      void emptied(Map<String, dynamic> into) {
        for (final key in known) {
          if (key.startsWith('chat-') &&
              !into.containsKey(key) &&
              buried.containsKey(key.substring(5))) {
            into[key] = {'id': '', 'messages': const []};
          }
          final lk = _longKeyOf(key);
          if (lk != null &&
              !into.containsKey(key) &&
              !_holds(_store.messages(lk[0] as String), lk)) {
            drop.add(key);
          }
        }
      }

      var local = await snapshot();
      final bare = await snapshot(bare: true);
      if (!_live(gen)) return stale;
      emptied(local);
      emptied(bare);
      final skip = <String>{};
      if (!_remoteFull) {
        final wanted = <String>[];
        for (final key in local.keys) {
          if (remote.containsKey(key)) continue;
          await _breathe();
          final category = categoryFor(key);
          if (_prints[category] == _print(bare[key])) {
            skip.add(key);
          } else if (_hashes.containsKey(category)) {
            wanted.add(category);
          }
        }
        if (wanted.isNotEmpty) {
          if (await _fetch(wanted, gen)) {
            local = await snapshot();
            emptied(local);
          } else {
            for (final key in local.keys) {
              if (wanted.contains(categoryFor(key))) skip.add(key);
            }
          }
          if (!_live(gen)) return stale;
        }
      }
      try {
        for (final entry in local.entries) {
          if (skip.contains(entry.key)) continue;
          await _breathe();
          if (!_live(gen)) return stale;
          if (clockStarted.elapsed > pushBudget) {
            _again = true;
            break;
          }
          final sent = await _push(entry.key, entry.value, gen: gen);
          if (!_live(gen)) return stale;
          _beat();
          if (sent || _tooLong(entry.key, entry.value)) {
            _prints[categoryFor(entry.key)] = _print(bare[entry.key]);
          }
        }
        for (final key in drop) {
          if (!_live(gen)) return stale;
          if (clockStarted.elapsed > pushBudget) {
            _again = true;
            break;
          }
          await _drop(key, gen: gen);
        }
      } finally {
        if (_live(gen)) await _saveHashes();
        if (_wrote) live?.nudge();
      }
      lastAt = DateTime.now();
    } catch (_) {
      return _live(gen) ? const SyncRound.failed() : stale;
    } finally {
      if (_live(gen)) {
        _running = null;
        _done = null;
        _applied = null;
        if (_again) {
          _again = false;
          touch(const Duration(milliseconds: 600));
        }
      }
    }
    return SyncRound.ok(touched);
  }

  void follow() => _store.onChanged = touch;

  void touch([Duration? delay]) {
    if (!enabled) return;
    _timer?.cancel();
    _timer = Timer(delay ?? Duration(seconds: live?.together ?? false ? 1 : 4), () {
      _timer = null;
      unawaited(run());
    });
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
    if (_store.onChanged == touch) _store.onChanged = null;
  }

  Future<bool> wipeRemote() async {
    final remote = await pull(full: true);
    if (remote == null) return false;
    forget();
    _load();
    for (final dTag in remote.keys) {
      await push(dTag, null);
    }
    await _saveHashes();
    return true;
  }

  void forget() {
    final done = _done;
    final applied = _applied;
    _abandon();
    const stale = SyncRound.stale();
    if (applied != null && !applied.isCompleted) applied.complete(stale);
    if (done != null && !done.isCompleted) done.complete(stale);
    _hashes.clear();
    _names.clear();
    _prints.clear();
    _opened.clear();
    _appliedBlobs.clear();
    _pulledBlobs = {};
    _unchanged = {};
    _remote = {};
    _remoteFull = false;
    _pending = null;
    _statePk = _identity.present ? _identity.pubkey : null;
    blocked = false;
    unawaited(_store.remove('sync_cursor'));
    unawaited(_store.remove('sync_hashes'));
  }
}

class SyncRound {
  const SyncRound._(this.state, [this.touched = const []]);

  const SyncRound.skipped() : this._('skipped');
  const SyncRound.offline() : this._('offline');
  const SyncRound.blocked() : this._('blocked');
  const SyncRound.failed() : this._('failed');
  const SyncRound.stale() : this._('stale');
  const SyncRound.ok(List<String> touched) : this._('ok', touched);

  final String state;
  final List<String> touched;

  bool get isOk => state == 'ok';
}

class _LongJoin {
  _LongJoin(this.chat, this.x, this.n, this.of, [this.a]);
  final String chat;
  final String x;
  final int n;
  final int of;
  final String? a;
  final Map<int, String> parts = {};
  bool bad = false;
  String text = '';
}
