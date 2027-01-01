import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter/foundation.dart';

import '../core/crypto/keys.dart';
import '../core/crypto/nip44.dart' as nip44;
import '../core/crypto/schnorr.dart' as schnorr;
import '../core/utils/cut_text.dart';
import '../models/conversation.dart';
import '../models/nostr_event.dart';
import '../state/store.dart';
import 'account_sync.dart';
import 'relay_pool.dart';

typedef LiveTurn = ({
  String run,
  Conversation conv,
  String label,
  int startedAt,
  bool background,
  List<Map<String, dynamic>> steps,
  List<Map<String, dynamic>> plan,
  List<Map<String, dynamic>> branches,
  bool research,
  int? workers,
  String draft,
});

class LiveView {
  LiveView({
    required this.run,
    required this.thread,
    required this.label,
    required this.startedAt,
    required this.background,
    required this.steps,
    required this.plan,
    required this.branches,
    required this.research,
    required this.workers,
    required this.draft,
    this.base = 0,
    required this.at,
  });

  final String run;
  final String thread;
  final String label;
  final int startedAt;
  final bool background;
  final List<Map<String, dynamic>> steps;
  final Object? plan;
  final Object? branches;
  final bool research;
  final int? workers;
  final String draft;
  final int base;
  final int at;
  int ending = 0;
}

class _Sent {
  String state = '';
  String draft = '';
  int at = 0;
  bool full = true;
}

class LiveSync {
  LiveSync({required this._store, required this._relays, required this._sync});

  final Store _store;
  final RelayPool _relays;
  final AccountSync _sync;

  static const int kind = 21059;
  static const String keyName = 'live_key';
  static const int _steps = 30;
  static const int _draftTail = 3000;
  static const int _draftFull = 30000;
  static const int _bodyMax = 48000;
  static const int _skewMs = 120000;
  static const int _peerMs = 150000;
  static const int _beatMs = 8000;
  static const int _staleMs = 25000;
  static const int _landingMs = 15000;

  @visibleForTesting
  static Duration tickEvery = const Duration(milliseconds: 1500);
  @visibleForTesting
  static Duration endAfter = const Duration(milliseconds: 500);
  @visibleForTesting
  static Duration putAfter = const Duration(milliseconds: 200);

  static final RegExp _hex = RegExp(r'^[0-9a-f]{64}$');

  List<LiveTurn> Function() turns = () => const [];

  bool Function() quiet = () => false;
  bool Function() hidden = () => false;
  void Function() onRuns = () {};
  void Function(String run) onEnded = (_) {};
  void Function(List<String> touched) onTouched = (_) {};

  final String _me = bytesToHex(randomBytes(8));
  ({String secret, Uint8List sk, String pk, Uint8List box})? _keys;
  bool _started = false;
  void Function()? _unsub;
  int _seq = 0;
  Timer? _timer;
  Timer? _helloTimer;
  Timer? _putTimer;
  final Set<Timer> _once = {};
  int _helloAt = 0;
  bool _owedSync = false;
  final Map<String, int> _peers = {};
  final Map<String, _Sent> _sent = {};
  final Map<String, LiveView> _shown = {};
  final Map<String, (String, int)> _lastOf = {};
  final Set<String> _heard = {};
  final Set<String> _putKeys = {};
  final Map<String, Map<String, String>> _putSeen = {};

  int _now() => DateTime.now().millisecondsSinceEpoch;

  static Uint8List _digest(String text) =>
      Uint8List.fromList(crypto.sha256.convert(utf8.encode(text)).bytes);

  static Map<String, dynamic>? _valid(Object? v) {
    if (v is! Map) return null;
    final key = v['key'];
    final at = v['at'];
    if (key is! String || !_hex.hasMatch(key) || at is! num || at <= 0) return null;
    return {'key': key, 'at': at.toInt()};
  }

  static Map<String, dynamic>? _pick(Map<String, dynamic>? a, Map<String, dynamic>? b) {
    if (a == null) return b;
    if (b == null) return a;
    final x = a['at'] as int;
    final y = b['at'] as int;
    if (x != y) return x < y ? a : b;
    return (a['key'] as String).compareTo(b['key'] as String) <= 0 ? a : b;
  }

  Map<String, dynamic>? copy() {
    final raw = _store.getString(keyName);
    if (raw == null) return null;
    try {
      return _valid(jsonDecode(raw));
    } catch (_) {
      return null;
    }
  }

  Future<void> merge(Object? theirs) async {
    final mine = copy();
    final best = _pick(mine, _valid(theirs));
    if (best == null || best['key'] == mine?['key']) return;
    await _store.setString(keyName, jsonEncode(best));
    _open();
  }

  Future<void> ensure() async {
    if (copy() != null) return;
    await _store.setString(keyName, jsonEncode({'key': bytesToHex(randomBytes(32)), 'at': _now()}));
    _open();
  }

  void start() {
    if (_started) return;
    _started = true;
    _open();
  }

  void _open() {
    if (!_started) return;
    final secret = copy()?['key'] as String?;
    if (secret == null || _keys?.secret == secret) return;
    _unsub?.call();
    final sk = _digest('nymbot-live-sign|$secret');
    final pk = getPublicKeyHex(sk);
    _keys = (secret: secret, sk: sk, pk: pk, box: _digest('nymbot-live-box|$secret'));
    _unsub = _relays.subscribe({
      'kinds': [kind],
      'authors': [pk],
      '#p': [pk],
      'since': _now() ~/ 1000 - 60,
    }, _receive);
    _hello(true);
  }

  void stop() {
    _started = false;
    _unsub?.call();
    _unsub = null;
    _keys = null;
    _timer?.cancel();
    _timer = null;
    _helloTimer?.cancel();
    _putTimer?.cancel();
    _putTimer = null;
    for (final t in _once) {
      t.cancel();
    }
    _once.clear();
    _peers.clear();
    _sent.clear();
    _shown.clear();
    _putKeys.clear();
    _putSeen.clear();
  }

  void _later(Duration wait, void Function() body) {
    late final Timer t;
    t = Timer(wait, () {
      _once.remove(t);
      if (_started) body();
    });
    _once.add(t);
  }

  bool _company() {
    final now = _now();
    _peers.removeWhere((_, at) => now - at > _peerMs);
    return _peers.isNotEmpty;
  }

  bool get together => _keys != null && _company();

  static bool shareable(Conversation? conv) =>
      conv != null && !conv.anon && !conv.support && !conv.ephemeral && _hex.hasMatch(conv.rootId);

  bool _send(Map<String, dynamic> body) {
    final keys = _keys;
    if (keys == null || quiet()) return false;
    final text = jsonEncode({'v': 1, 'd': _me, 'n': ++_seq, 't': _now(), ...body});
    if (utf8.encode(text).length > _bodyMax) return false;
    try {
      return _relays.cast(schnorr.finalizeEvent(
        UnsignedEvent(
          pubkey: keys.pk,
          createdAt: _now() ~/ 1000,
          kind: kind,
          tags: [
            ['p', keys.pk],
          ],
          content: nip44.encrypt(text, keys.box),
        ),
        keys.sk,
      ));
    } catch (_) {
      return false;
    }
  }

  void _hello(bool ask) {
    if (_keys == null || hidden()) return;
    _helloAt = _now();
    final out = _send({'k': 'hi', 'ask': ask ? 1 : 0});
    _helloTimer?.cancel();
    _helloTimer = Timer(
        !out && !quiet()
            ? const Duration(seconds: 3)
            : _company()
                ? const Duration(minutes: 1)
                : const Duration(minutes: 5),
        () => _hello(!_company()));
  }

  void woke() {
    if (_keys == null || quiet()) return;
    if (_owedSync) _takeSync();
    if (_now() - _helloAt > 3000) _hello(true);
  }

  void slept() {
    _helloTimer?.cancel();
    if (_company()) _send({'k': 'bye'});
    _helloAt = 0;
  }

  void _met(String id) {
    final fresh = !_company() || !_peers.containsKey(id);
    _peers[id] = _now();
    if (fresh) _resend();
    _timer ??= Timer.periodic(tickEvery, (_) => _tick());
  }

  void _resend() {
    for (final s in _sent.values) {
      s.full = true;
    }
  }

  static Map<String, dynamic> _draftOf(String text, _Sent was) {
    final head = cutText(was.draft, 64);
    if (was.full || was.draft.isEmpty || !text.startsWith(head)) {
      final from = cutPoint(text, text.length - _draftFull);
      return {'at': from, 'text': text.substring(from)};
    }
    final from = cutPoint(text, min(was.draft.length, text.length) - _draftTail);
    return {'at': from, 'text': text.substring(from, cutPoint(text, from + _draftFull))};
  }

  void _tick() {
    if (!_company()) {
      _timer?.cancel();
      _timer = null;
      _sent.clear();
      return;
    }
    if (quiet()) return;
    final now = _now();
    for (final turn in turns()) {
      if (!_hex.hasMatch(turn.run) || !shareable(turn.conv) || _store.isGhost(turn.conv.id)) continue;
      final was = _sent[turn.run] ?? _Sent();
      var steps = turn.steps.length > _steps ? turn.steps.sublist(turn.steps.length - _steps) : turn.steps;
      final state = <String, dynamic>{
        'run': turn.run,
        'thread': turn.conv.rootId,
        'label': cutText(turn.label, 300),
        'startedAt': turn.startedAt,
        'background': turn.background ? 1 : 0,
        'steps': steps,
        'plan': turn.plan.isEmpty ? null : turn.plan,
        'branches': turn.branches,
        'research': turn.research ? 1 : 0,
        'team': turn.workers == null ? null : {'workers': turn.workers},
      };
      final plain = jsonEncode(state);
      if (!was.full && plain == was.state && turn.draft == was.draft && now - was.at < _beatMs) continue;
      final body = {'k': 'run', 's': state, 'draft': turn.draft.isEmpty ? null : _draftOf(turn.draft, was)};
      while (steps.isNotEmpty && utf8.encode(jsonEncode(body)).length > _bodyMax - 200) {
        steps = steps.sublist((steps.length / 2).ceil());
        state['steps'] = steps;
      }
      if (_send(body)) {
        _sent[turn.run] = was
          ..state = plain
          ..draft = turn.draft
          ..at = now
          ..full = false;
      }
    }
  }

  void ended(String run) {
    if (_sent.remove(run) == null) return;
    _later(endAfter, () {
      if (_sent.containsKey(run)) return;
      _flushPut();
      _send({'k': 'end', 'run': run});
    });
  }

  void changed(String convId) {
    if (!_company()) return;
    _putKeys.add(convId);
    _putTimer ??= Timer(putAfter, _flushPut);
  }

  void _flushPut() {
    _putTimer?.cancel();
    _putTimer = null;
    final ids = _putKeys.toList();
    _putKeys.clear();
    if (ids.isEmpty) return;
    final convs = _store.conversations();
    for (final id in ids) {
      final conv = convs.where((c) => c.id == id).firstOrNull;
      if (conv == null || !shareable(conv) || _store.isGhost(id)) continue;
      final seen = _putSeen.putIfAbsent(id, () => {});
      final list = _store.messages(id);
      for (final m in list.length > 12 ? list.sublist(list.length - 12) : list) {
        final wire = AccountSync.syncMessage(AccountSync.messageToWire(m));
        final plain = jsonEncode(wire);
        if (seen[m.id] == plain) continue;
        final old = !seen.containsKey(m.id) && _now() - m.at.millisecondsSinceEpoch > _skewMs;
        seen[m.id] = plain;
        if (!old) _send({'k': 'put', 'conv': AccountSync.chatToWire(conv), 'msg': wire});
      }
      while (seen.length > 40) {
        seen.remove(seen.keys.first);
      }
    }
  }

  void nudge() {
    if (_company()) _send({'k': 'sync'});
  }

  void _receive(NostrEvent event) {
    final keys = _keys;
    if (keys == null || !_sync.enabled || event.kind != kind || event.pubkey != keys.pk) return;
    if (!_heard.add(event.id)) return;
    if (_heard.length > 300) _heard.remove(_heard.first);
    Object? body;
    try {
      body = jsonDecode(nip44.decrypt(event.content, keys.box));
    } catch (_) {
      return;
    }
    if (body is! Map || body['v'] != 1) return;
    final from = body['d'];
    final at = body['t'];
    final n = body['n'];
    if (from is! String || from == _me || n is! num || at is! num || (_now() - at).abs() > _skewMs) return;
    switch (body['k']) {
      case 'bye':
        _peers.remove(from);
      case 'hi':
        _met(from);
        if (body['ask'] == 1) {
          _resend();
          _send({'k': 'hi', 'ask': 0});
          _tick();
        }
      case 'run':
        _takeRun(body, from, n.toInt());
      case 'end':
        _takeEnd('${body['run']}', from, n.toInt());
      case 'put':
        unawaited(_takePut(body).catchError((_) {}));
      case 'sync':
        _takeSync();
    }
  }

  bool _newer(String id, String from, int n) {
    final was = _lastOf[id];
    if (was != null && was.$1 == from && was.$2 >= n) return false;
    _lastOf.remove(id);
    _lastOf[id] = (from, n);
    if (_lastOf.length > 60) _lastOf.remove(_lastOf.keys.first);
    return true;
  }

  void _takeRun(Map body, String from, int n) {
    final s = body['s'];
    if (s is! Map) return;
    final run = s['run'];
    final thread = s['thread'];
    if (run is! String || !_hex.hasMatch(run) || thread is! String || !_hex.hasMatch(thread)) return;
    if (!_newer(run, from, n) || turns().any((t) => t.run == run)) return;
    final d = body['draft'];
    var draft = '';
    var base = 0;
    if (d is Map && d['text'] is String) {
      final text = d['text'] as String;
      final at = (d['at'] as num?)?.toInt() ?? 0;
      final was = _shown[run];
      final had = was?.draft ?? '';
      final from = was?.base ?? 0;
      final joins = had.isNotEmpty && at >= from && at <= from + had.length;
      base = joins ? from : at;
      draft = joins ? had.substring(0, at - from) + text : text;
    }
    final steps = [
      for (final x in s['steps'] is List ? s['steps'] as List : const [])
        if (x is Map) x.cast<String, dynamic>()
    ];
    final team = s['team'];
    _shown[run] = LiveView(
      run: run,
      thread: thread,
      label: s['label'] is String ? s['label'] as String : '',
      startedAt: (s['startedAt'] as num?)?.toInt() ?? 0,
      background: s['background'] == 1 || s['background'] == true,
      steps: steps.length > _steps ? steps.sublist(steps.length - _steps) : steps,
      plan: s['plan'],
      branches: s['branches'],
      research: s['research'] == 1 || s['research'] == true,
      workers: team is Map ? (team['workers'] as num?)?.toInt() ?? 0 : null,
      draft: draft,
      base: base,
      at: _now(),
    );
    onRuns();
    _later(const Duration(milliseconds: _staleMs + 100), onRuns);
  }

  void _takeEnd(String run, String from, int n) {
    if (!_newer(run, from, n)) return;
    final v = _shown[run];
    if (v != null) {
      v.ending = _now();
      _later(const Duration(milliseconds: _landingMs + 100), onRuns);
    }
    onEnded(run);
    onRuns();
    _takeSync();
  }

  Future<void> _takePut(Map body) async {
    final conv = body['conv'];
    final msg = body['msg'];
    if (conv is! Map || msg is! Map || msg['id'] is! String) return;
    final wire = conv.cast<String, dynamic>();
    final chat = AccountSync.chatFromWire(wire);
    if (chat.id.isEmpty || !shareable(chat)) return;
    final touched = await _sync.applyLive({
      'chats': [wire],
      'chat-${chat.id}': {
        'id': chat.id,
        'messages': [msg.cast<String, dynamic>()],
      },
    });
    if (_started && touched.isNotEmpty) onTouched(touched);
  }

  void _takeSync() {
    if (quiet() || hidden()) {
      _owedSync = true;
      return;
    }
    _owedSync = false;
    _sync.touch(const Duration(milliseconds: 300));
  }

  bool _landed(LiveView v) {
    final conv = _store.chatOfRoot(v.thread);
    return conv != null && _store.messages(conv).any((m) => m.role == ChatRole.bot && m.replyTo == v.run);
  }

  List<LiveView> runs() {
    if (_shown.isEmpty) return const [];
    final now = _now();
    _shown.removeWhere((_, v) =>
        v.ending > 0 ? _landed(v) || now - v.ending > _landingMs : now - v.at > _staleMs);
    return _shown.values.toList();
  }
}
