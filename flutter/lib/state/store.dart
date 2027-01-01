import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/utils/cut_text.dart';
import '../services/free_tier.dart';
import '../services/media_cache.dart';
import '../services/skills.dart';
import '../services/task_transcript.dart';

import '../models/artifact.dart';
import '../models/bot.dart';
import '../models/connector.dart';
import '../models/conversation.dart';
import '../models/memory.dart';
import '../features/purchase_policy.dart';
import '../models/schedule.dart';
import '../models/workspace.dart';
import 'biometrics.dart';
import 'vault.dart';

typedef _HeldChat = ({String json, String root, bool anon, bool ephemeral});

/// Secrets go to the platform keystore; conversations and preferences to shared preferences.
class Store {
  Store(this._prefs,
      {int vaultIterations = Vault.defaultIterations, Biometrics? biometrics})
      : vault = Vault(_prefs, _secure,
            iterations: vaultIterations, biometrics: biometrics);

  static const _secure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
  );

  static const _legacySecure = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
  );

  static const installedKey = 'installed';

  static const _messageCap = 800;

  final SharedPreferences _prefs;

  final Vault vault;

  static Future<Store> open() async {
    final prefs = await SharedPreferences.getInstance();
    await settleInstall(prefs);
    return Store(prefs);
  }

  static Future<bool> settleInstall(SharedPreferences prefs) async {
    if (prefs.containsKey(installedKey)) return false;
    final fresh = prefs.getKeys().isEmpty;
    if (fresh) {
      for (final storage in const [_secure, _legacySecure]) {
        try {
          await storage.deleteAll();
        } catch (_) {}
      }
    }
    await prefs.setBool(installedKey, true);
    return fresh;
  }

  void Function()? onChanged;

  void Function(String convId)? onMessages;
  bool _muted = false;

  Future<T> quiet<T>(Future<T> Function() body) async {
    final was = _muted;
    _muted = true;
    try {
      return await body();
    } finally {
      _muted = was;
    }
  }

  void _touched({bool aside = false}) {
    if (_muted || aside) return;
    final watcher = onChanged;
    if (watcher != null) watcher();
  }

  Future<T> _watched<T>(Future<T> write) async {
    final out = await write;
    _touched();
    return out;
  }

  /// Shares the store's preferences so signing out does not clear it.
  FreeTier get freeTier => FreeTier(_prefs);

  Future<String?> secret(String key) => vault.read(key);
  Future<void> setSecret(String key, String value) => vault.write(key, value);
  Future<void> setSyncedSecret(String key, String value, {bool aside = false}) async {
    await vault.write(key, value);
    _touched(aside: aside);
  }
  Future<void> dropSecret(String key) async {
    await vault.remove(key);
    await _legacySecure.delete(key: key);
  }

  String? getString(String key) => _prefs.getString(key);
  Future<void> setString(String key, String value) => _prefs.setString(key, value);
  Future<void> setSyncedString(String key, String value) => _watched(_prefs.setString(key, value));
  bool getBool(String key, {bool fallback = false}) =>
      _prefs.getBool(key) ?? fallback;
  Future<void> setBool(String key, bool value) => _prefs.setBool(key, value);
  int getInt(String key, {int fallback = 0}) => _prefs.getInt(key) ?? fallback;
  Future<void> setInt(String key, int value) => _prefs.setInt(key, value);
  Future<void> remove(String key) => _prefs.remove(key);
  Iterable<String> keysStartingWith(String prefix) => _prefs.getKeys().where((k) => k.startsWith(prefix));

  AppSettings settings() {
    final raw = _prefs.getString('appSettings');
    if (raw == null) return AppSettings();
    try {
      return AppSettings.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return AppSettings();
    }
  }

  Future<void> saveSettings(AppSettings s) async {
    final next = s.toJson();
    await _markSettings(next);
    await _watched(_prefs.setString('appSettings', jsonEncode(next)));
  }

  static const String settingsDirtyKey = 'sync_settings_dirty';

  Map<String, dynamic> modelPick() {
    final raw = _prefs.getString('settings');
    Map<String, dynamic>? held;
    try {
      final j = raw == null ? null : jsonDecode(raw);
      if (j is Map<String, dynamic>) held = j;
    } catch (_) {}
    return {
      'proModel': held?['proModel'] is Map ? Map<String, dynamic>.from(held!['proModel'] as Map) : null,
      'mediaModel': held?['mediaModel'] is Map ? Map<String, dynamic>.from(held!['mediaModel'] as Map) : null,
    };
  }

  Future<void> saveModelPick(Map<String, dynamic>? pro, Map<String, dynamic>? media,
      {bool mark = true}) async {
    final next = {'proModel': pro, 'mediaModel': media};
    if (mark && !_muted) {
      final was = modelPick();
      final dirty = settingsDirty();
      final before = dirty.length;
      for (final key in next.keys) {
        if (jsonEncode(was[key]) != jsonEncode(next[key])) dirty.add(key);
      }
      if (dirty.length != before) await _saveSettingsDirty(dirty);
    }
    await _prefs.setString('settings', jsonEncode(next));
  }

  Set<String> settingsDirty() {
    final raw = _prefs.getString(settingsDirtyKey);
    if (raw == null) return {};
    try {
      final held = jsonDecode(raw);
      return held is List ? {for (final k in held) '$k'} : {};
    } catch (_) {
      return {};
    }
  }

  Future<void> _saveSettingsDirty(Set<String> keys) => keys.isEmpty
      ? _prefs.remove(settingsDirtyKey)
      : _prefs.setString(settingsDirtyKey, jsonEncode(keys.toList()..sort()));

  Future<void> _markSettings(Map<String, dynamic> next) async {
    if (_muted) return;
    final was = settings().toJson();
    final dirty = settingsDirty();
    final before = dirty.length;
    for (final key in {...was.keys, ...next.keys}) {
      if (jsonEncode(was[key]) != jsonEncode(next[key])) dirty.add(key);
    }
    if (dirty.length != before) await _saveSettingsDirty(dirty);
  }

  Future<void> settlePushedSettings(Map<String, dynamic> pushed) async {
    final dirty = settingsDirty();
    if (dirty.isEmpty) return;
    final now = {...settings().toJson(), ...modelPick()};
    dirty.removeWhere((k) => jsonEncode(now[k]) == jsonEncode(pushed[k]));
    await _saveSettingsDirty(dirty);
  }

  Future<List<GitRepo>> repos() async =>
      GitRepo.decodeList(await vault.read('repos'));

  Future<void> saveRepos(List<GitRepo> list) => _watched(
      vault.write('repos', GitRepo.encodeList(list.take(500).toList())));

  List<Skill> _skills = const [];

  List<Skill> skillsHeld() => _skills;

  Future<List<Skill>> skills() async {
    _skills = Skill.decodeList(await vault.read('skills'));
    return _skills;
  }

  Future<void> saveSkills(List<Skill> list) {
    _skills = list.take(Skills.maxSkills).toList();
    return _watched(vault.write('skills', Skill.encodeList(_skills)));
  }

  Future<List<McpConnector>> connectors() async =>
      McpConnector.decodeList(await vault.read('connectors'));

  Future<Map<String, dynamic>?> walletLink() async {
    final raw = await vault.read('nwc');
    if (raw == null) return null;
    try {
      final j = Map<String, dynamic>.from(jsonDecode(raw) as Map);
      final at = j['at'];
      return at is int && at > 0 ? {'uri': '${j['uri'] ?? ''}', 'name': '${j['name'] ?? ''}', 'at': at} : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> saveWalletLink(Map<String, dynamic> row) =>
      _watched(vault.write('nwc', jsonEncode(row)));

  Future<void> saveConnectors(List<McpConnector> list) => _watched(vault.write(
      'connectors', McpConnector.encodeList(list.take(200).toList())));

  Future<GitRepo?> repo(String id) async {
    for (final r in await repos()) {
      if (r.id == id) return r;
    }
    return null;
  }

  List<Persona> customPersonas() =>
      Persona.decodeList(_prefs.getString('personas'));

  List<Persona> personas() => [...Persona.builtins, ...customPersonas()];

  Persona? persona(String? id) {
    if (id == null) return null;
    for (final p in personas()) {
      if (p.id == id) return p;
    }
    return null;
  }

  Future<void> savePersonas(List<Persona> list) => _watched(
      _prefs.setString('personas', Persona.encodeList(list.take(500).toList())));

  List<Bot> bots() => Bot.decodeList(_prefs.getString('bots'));

  Bot? bot(String? id) {
    if (id == null) return null;
    for (final b in bots()) {
      if (b.id == id) return b;
    }
    return null;
  }

  Future<void> saveBots(List<Bot> list) => _watched(
      _prefs.setString('bots', Bot.encodeList(list.take(200).toList())));

  List<Schedule> schedules() =>
      Schedule.decodeList(_prefs.getString('schedules'));

  Future<void> saveSchedules(List<Schedule> list) => _watched(_prefs.setString(
      'schedules', Schedule.encodeList(list.take(200).toList())));

  List<Workspace> workspaces() =>
      Workspace.decodeList(_prefs.getString('workspaces'));

  Workspace? workspace(String? id) {
    if (id == null) return null;
    for (final w in workspaces()) {
      if (w.id == id) return w;
    }
    return null;
  }

  Future<void> saveWorkspaces(List<Workspace> list) => _watched(_prefs.setString(
      'workspaces', Workspace.encodeList(list.take(200).toList())));

  /// Newest first.
  List<Memory> memories() => Memory.decodeList(_prefs.getString('memories'));

  Future<void> saveMemories(List<Memory> list) => _watched(_prefs.setString(
      'memories', Memory.encodeList(list.take(Memory.maxKept).toList())));

  /// Adds or replaces one entry, deduplicating repeated facts.
  Future<Memory?> saveMemory(Memory entry) async {
    entry.text = entry.text.trim();
    entry.text = cutText(entry.text, Memory.textCap);
    if (entry.text.isEmpty) return null;
    entry.updatedAt = DateTime.now();
    final list = memories();
    list.removeWhere((m) =>
        m.id != entry.id &&
        m.scope == entry.scope &&
        m.text.toLowerCase() == entry.text.toLowerCase());
    final at = list.indexWhere((m) => m.id == entry.id);
    if (at == -1) {
      list.insert(0, entry);
    } else {
      list[at] = entry;
    }
    await saveMemories(list);
    return entry;
  }

  Future<void> deleteMemory(String id) async {
    final list = memories()..removeWhere((m) => m.id == id);
    await saveMemories(list);
  }

  Future<void> clearMemories() => saveMemories(const []);

  List<SavedPrompt> prompts() {
    final raw = _prefs.getString('prompts');
    if (raw == null) return [...SavedPrompt.defaults];
    return SavedPrompt.decodeList(raw);
  }

  Future<void> savePrompts(List<SavedPrompt> list) => _watched(
      _prefs.setString('prompts', SavedPrompt.encodeList(list.take(500).toList())));

  List<ChatFolder> folders() => ChatFolder.decodeList(_prefs.getString('folders'));

  Future<void> saveFolders(List<ChatFolder> list) => _watched(
      _prefs.setString('folders', ChatFolder.encodeList(list.take(500).toList())));

  static const anonChatsKey = 'nymbot_anon_chats';
  Map<String, String> _anonChats = {};

  List<Conversation> conversations() {
    final list = Conversation.decodeList(_prefs.getString('conversations'));
    for (final c in list) {
      c.anonPk ??= _anonChats[c.id];
    }
    return list;
  }

  (String, Map<String, _HeldChat>)? _heldChats;

  static List<String> _chatRows(List<Conversation> list) =>
      [for (final c in list) jsonEncode(c.toJson())];

  static Map<String, _HeldChat> _holdChats(List<Conversation> list, List<String> rows) => {
        for (final (i, c) in list.indexed)
          c.id: (json: rows[i], root: c.rootId, anon: c.anon, ephemeral: c.ephemeral)
      };

  Map<String, _HeldChat> _chats() {
    final raw = _prefs.getString('conversations') ?? '';
    final held = _heldChats;
    if (held != null && identical(held.$1, raw)) return held.$2;
    final list = conversations();
    final next = _holdChats(list, _chatRows(list));
    _heldChats = (raw, next);
    return next;
  }

  bool hasConversation(String convId) => _chats().containsKey(convId);

  String? chatOfRoot(String root) {
    for (final e in _chats().entries) {
      if (e.value.root == root) return e.key;
    }
    return null;
  }

  Future<void> loadAnonChats() async {
    if (vault.locked) return;
    _heldChats = null;
    final held = <String, String>{};
    try {
      final v = jsonDecode(await secret(anonChatsKey) ?? '{}');
      if (v is Map) {
        v.forEach((k, pk) {
          if (k is String && pk is String) held[k] = pk;
        });
      }
    } catch (_) {}
    _anonChats = held;
    _heldChats = null;
    if ((_prefs.getString('conversations') ?? '').contains('"anonPk"')) {
      await _putConversations(conversations());
    }
  }

  Future<void> _putConversations(List<Conversation> kept, [List<String>? held]) async {
    final rows = held ?? _chatRows(kept);
    if (vault.locked) {
      await _prefs.setString('conversations', Conversation.encodeList(kept));
      return;
    }
    final keys = {for (final c in kept) if (c.anonPk != null) c.id: c.anonPk!};
    if (jsonEncode(keys) != jsonEncode(_anonChats)) {
      if (keys.isEmpty) {
        await dropSecret(anonChatsKey);
      } else {
        await setSecret(anonChatsKey, jsonEncode(keys));
      }
      _anonChats = keys;
    }
    final out = [
      for (final (i, c) in kept.indexed)
        rows[i].contains('"anonPk":') ? jsonEncode(c.toJson()..remove('anonPk')) : rows[i]
    ];
    await _prefs.setString('conversations', '[${out.join(',')}]');
  }

  Future<void> saveConversations(List<Conversation> list) async {
    final kept = list.take(500).toList();
    final rows = _chatRows(kept);
    final next = _holdChats(kept, rows);
    final aside = _anonOnly(_chats(), next);
    final put = _putConversations(kept, rows);
    _heldChats = (_prefs.getString('conversations') ?? '', next);
    await put;
    _touched(aside: aside);
  }

  static bool _anonOnly(Map<String, _HeldChat> before, Map<String, _HeldChat> after) {
    var changed = false;
    for (final MapEntry(key: id, value: c) in after.entries) {
      if (before[id]?.json == c.json) continue;
      if (!c.anon) return false;
      changed = true;
    }
    for (final MapEntry(key: id, value: c) in before.entries) {
      if (after.containsKey(id)) continue;
      if (!c.anon) return false;
      changed = true;
    }
    return changed;
  }

  bool _anonChat(String convId) => _chats()[convId]?.anon ?? false;

  /// Ghost chats live only in this in-memory map.
  final Map<String, List<ChatMessage>> _ghosts = {};

  bool isGhost(String convId) {
    return _chats()[convId]?.ephemeral ?? _ghosts.containsKey(convId);
  }

  static const int _readKept = 64;
  final Map<String, (String, List<ChatMessage>)> _readMessages = {};
  final Map<String, (String, List<Artifact>)> _readArtifacts = {};

  List<ChatMessage> messages(String convId) {
    if (isGhost(convId)) return [...?_ghosts[convId]];
    final raw = _prefs.getString('msgs_$convId');
    if (raw == null || raw.isEmpty) return [];
    final held = _readMessages.remove(convId);
    if (held != null && identical(held.$1, raw)) {
      _readMessages[convId] = held;
      return [...held.$2];
    }
    final list = ChatMessage.decodeList(raw);
    _readMessages[convId] = (raw, list);
    if (_readMessages.length > _readKept) _readMessages.remove(_readMessages.keys.first);
    return [...list];
  }

  List<Artifact> _storedArtifacts(String convId) {
    final raw = _prefs.getString('artifacts_$convId');
    if (raw == null || raw.isEmpty) return [];
    final held = _readArtifacts.remove(convId);
    if (held != null && identical(held.$1, raw)) {
      _readArtifacts[convId] = held;
      return [...held.$2];
    }
    final list = Artifact.decodeList(raw);
    _readArtifacts[convId] = (raw, list);
    if (_readArtifacts.length > _readKept) _readArtifacts.remove(_readArtifacts.keys.first);
    return [...list];
  }

  final Map<String, String> _lowered = {};

  String searchText(String convId) => _lowered[convId] ??= messages(convId)
      .map((m) => m.content.toLowerCase())
      .join('\u0000');

  Future<void> saveMessages(String convId, List<ChatMessage> list) async {
    _lowered.remove(convId);
    // Capped so one conversation cannot fill the store.
    final kept = list.length > _messageCap
        ? list.sublist(list.length - _messageCap)
        : list;
    if (isGhost(convId)) {
      _ghosts[convId] = [...kept];
      await _prefs.remove('msgs_$convId');
      return;
    }
    _ghosts.remove(convId);
    await _prefs.setString('msgs_$convId', ChatMessage.encodeList(kept));
    final aside = _anonChat(convId);
    if (!aside && !_muted) onMessages?.call(convId);
    _touched(aside: aside);
  }

  /// Moves a chat's messages off disk into memory.
  Future<void> makeGhost(String convId) async {
    _lowered.remove(convId);
    _ghosts[convId] = ChatMessage.decodeList(_prefs.getString('msgs_$convId'));
    _ghostArtifacts[convId] =
        Artifact.decodeList(_prefs.getString('artifacts_$convId'));
    _ghostTx[convId] = _decodeTx(_prefs.getString('tx_$convId'));
    _txCache.remove(convId);
    await _prefs.remove('msgs_$convId');
    await _prefs.remove('artifacts_$convId');
    await _prefs.remove('tx_$convId');
  }

  /// Writes a ghost chat back to disk when the mode is turned off.
  Future<void> unmakeGhost(String convId) async {
    _lowered.remove(convId);
    final kept = _ghosts.remove(convId) ?? const <ChatMessage>[];
    final lifted = _ghostArtifacts.remove(convId) ?? const <Artifact>[];
    final tx = _ghostTx.remove(convId) ?? const <TaskTranscript>[];
    _txCache.remove(convId);
    await _prefs.setString('msgs_$convId', ChatMessage.encodeList(kept));
    await _prefs.setString('artifacts_$convId', Artifact.encodeList(lifted));
    if (tx.isNotEmpty) await _prefs.setString('tx_$convId', _encodeTx(tx));
  }

  final Map<String, List<TaskTranscript>> _ghostTx = {};

  static List<TaskTranscript> _decodeTx(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      final list = jsonDecode(raw);
      return [
        for (final item in list is List ? list : const [])
          ?TaskTranscript.fromJson(item),
      ];
    } catch (_) {
      return [];
    }
  }

  static String _encodeTx(List<TaskTranscript> list) =>
      jsonEncode([for (final x in list) x.toJson()]);

  final Map<String, List<TaskTranscript>> _txCache = {};

  List<TaskTranscript> transcripts(String convId) {
    if (isGhost(convId)) return [...?_ghostTx[convId]];
    return [...(_txCache[convId] ??= _decodeTx(_prefs.getString('tx_$convId')))];
  }

  Future<void> saveTranscripts(String convId, List<TaskTranscript> list,
      {bool quiet = false}) async {
    final kept = [for (final x in list) x.copy()..conv = convId];
    if (isGhost(convId)) {
      _ghostTx[convId] = kept;
      await _prefs.remove('tx_$convId');
      return;
    }
    _ghostTx.remove(convId);
    _txCache[convId] = kept;
    if (kept.isEmpty) {
      await _prefs.remove('tx_$convId');
    } else {
      await _prefs.setString('tx_$convId', _encodeTx(kept));
    }
    if (!quiet) _touched(aside: _anonChat(convId));
  }

  /// Wrap ids for this conversation, newest last.
  List<String> thread(String convId) =>
      _prefs.getStringList('thread_$convId') ?? const [];

  Future<void> setThread(String convId, List<String> ids) {
    final kept = ids.length > 40 ? ids.sublist(ids.length - 40) : ids;
    return _prefs.setStringList('thread_$convId', kept);
  }

  final Map<String, List<Artifact>> _ghostArtifacts = {};

  List<Artifact> artifacts(String convId) {
    if (isGhost(convId)) return [...?_ghostArtifacts[convId]];
    return _storedArtifacts(convId);
  }

  List<Artifact> keptArtifacts(String convId) => _storedArtifacts(convId);

  Future<void> saveArtifacts(String convId, List<Artifact> list) async {
    final kept = list.length > 60 ? list.sublist(list.length - 60) : list;
    // A file from a ghost chat stays in memory with it.
    if (isGhost(convId)) {
      _ghostArtifacts[convId] = [...kept];
      await _prefs.remove('artifacts_$convId');
      return;
    }
    _ghostArtifacts.remove(convId);
    await _prefs.setString('artifacts_$convId', Artifact.encodeList(kept));
    _touched(aside: _anonChat(convId));
  }

  static const draftAfter = Duration(milliseconds: 800);
  final Map<String, String> _drafts = {};
  Timer? _draftTimer;

  String draft(String convId) => _drafts[convId] ?? _prefs.getString('draft_$convId') ?? '';

  Future<void> setDraft(String convId, String text) {
    _drafts.remove(convId);
    if (_drafts.isEmpty) {
      _draftTimer?.cancel();
      _draftTimer = null;
    }
    final key = 'draft_$convId';
    if (text.isEmpty) return _prefs.containsKey(key) ? _prefs.remove(key) : Future.value();
    return _prefs.getString(key) == text ? Future.value() : _prefs.setString(key, text);
  }

  void draftSoon(String convId, String text) {
    _drafts[convId] = text;
    _draftTimer?.cancel();
    _draftTimer = Timer(draftAfter, () => unawaited(flushDrafts()));
  }

  Future<void> flushDrafts() async {
    _draftTimer?.cancel();
    _draftTimer = null;
    for (final MapEntry(:key, :value) in {..._drafts}.entries) {
      await setDraft(key, value);
    }
  }

  Future<void> dropConversation(String convId) async {
    _drafts.remove(convId);
    _lowered.remove(convId);
    _readMessages.remove(convId);
    _readArtifacts.remove(convId);
    _ghosts.remove(convId);
    _ghostArtifacts.remove(convId);
    _ghostTx.remove(convId);
    _txCache.remove(convId);
    await _prefs.remove('msgs_$convId');
    await _prefs.remove('thread_$convId');
    await _prefs.remove('draft_$convId');
    await _prefs.remove('artifacts_$convId');
    await _prefs.remove('tx_$convId');
  }

  ({int credits, int replies}) usage() => (
        credits: _prefs.getInt('usageCredits') ?? 0,
        replies: _prefs.getInt('usageReplies') ?? 0,
      );

  static const _tombstone = Duration(days: 60);

  Map<String, int> syncGraves() {
    final raw = _prefs.getString('sync_graves');
    if (raw == null || raw.isEmpty) return {};
    Map<String, int> held;
    try {
      held = (jsonDecode(raw) as Map).map((k, v) => MapEntry('$k', (v as num).toInt()));
    } catch (_) {
      return {};
    }
    final cutoff = DateTime.now().millisecondsSinceEpoch - _tombstone.inMilliseconds;
    final live = <String, int>{};
    for (final e in held.entries) {
      if (e.value > cutoff) live[e.key] = e.value;
    }
    if (live.length != held.length) _prefs.setString('sync_graves', jsonEncode(live));
    return live;
  }

  Future<void> saveSyncGraves(Map<String, int> graves) =>
      _prefs.setString('sync_graves', jsonEncode(graves));

  Future<void> bury(String id) async {
    if (id.isEmpty) return;
    final held = syncGraves();
    held[id] = DateTime.now().millisecondsSinceEpoch;
    await saveSyncGraves(held);
  }

  List<String> favouriteModels() {
    try {
      return (jsonDecode(_prefs.getString('favouriteModels') ?? '[]') as List)
          .map((e) => '$e')
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> saveFavouriteModels(List<String> keys) =>
      _watched(_prefs.setString('favouriteModels', jsonEncode(keys)));

  List<int> dismissedNotices() {
    try {
      return (jsonDecode(_prefs.getString('dismissedNotices') ?? '[]') as List)
          .whereType<num>()
          .map((e) => e.toInt())
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> saveDismissedNotices(List<int> ids) =>
      _prefs.setString('dismissedNotices', jsonEncode(ids));

  Future<void> recordUsage(double cost) async {
    final u = usage();
    await _prefs.setInt('usageCredits', (u.credits + cost).round());
    await _prefs.setInt('usageReplies', u.replies + 1);
  }

  static final _escaped = RegExp(r'["\\\x00-\x1f]');

  List<({Conversation conv, ChatMessage? message, String excerpt})> searchAll(
    String term, {
    bool includeArchived = false,
    int limit = 300,
  }) {
    final needle = term.toLowerCase().trim();
    if (needle.isEmpty) return const [];
    final asStored = !_escaped.hasMatch(needle);
    final out = <({Conversation conv, ChatMessage? message, String excerpt})>[];
    for (final conv in conversations()) {
      if (!includeArchived && conv.archived) continue;
      if (conv.title.toLowerCase().contains(needle)) {
        out.add((conv: conv, message: null, excerpt: conv.title));
      }
      if (out.length >= limit) return out;
      if (asStored && !isGhost(conv.id)) {
        final raw = _prefs.getString('msgs_${conv.id}');
        if (raw == null || !raw.toLowerCase().contains(needle)) continue;
      }
      for (final m in messages(conv.id)) {
        final text = shownContent(m);
        final at = text.toLowerCase().indexOf(needle);
        if (at == -1) continue;
        final from = cutPoint(text, at - 40);
        final to = cutPoint(text, at + needle.length + 80);
        out.add((
          conv: conv,
          message: m,
          excerpt: '${from > 0 ? '…' : ''}${text.substring(from, to).trim()}',
        ));
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  List<({Conversation conv, ChatMessage message})> pinnedMessages() {
    final out = <({Conversation conv, ChatMessage message})>[];
    for (final conv in conversations()) {
      for (final m in messages(conv.id)) {
        if (m.pinned) out.add((conv: conv, message: m));
      }
    }
    out.sort((a, b) => b.message.at.compareTo(a.message.at));
    return out;
  }

  /// Deletes everything local; there is no server account to log out of.
  Future<void> wipe() async {
    _anonChats = {};
    _heldChats = null;
    _draftTimer?.cancel();
    _draftTimer = null;
    _drafts.clear();
    _lowered.clear();
    _txCache.clear();
    _ghostTx.clear();
    _readMessages.clear();
    _readArtifacts.clear();
    vault.forget();
    await vault.biometrics.erase();
    await _prefs.clear();
    await _secure.deleteAll();
    await _legacySecure.deleteAll();
    await MediaCache.instance.clear();
  }
}
