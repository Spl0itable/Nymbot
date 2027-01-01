import 'dart:convert';

import '../core/crypto/keys.dart';
import '../models/bot.dart';
import '../models/conversation.dart';
import '../models/memory.dart';
import '../models/schedule.dart';
import '../models/workspace.dart';
import '../state/store.dart';
import 'account_sync.dart';
import 'skills.dart';
import 'task_transcript.dart';

class Backup {
  const Backup._();

  static const _pretty = JsonEncoder.withIndent('  ');

  static Map<String, dynamic> _chat(Conversation conv, List<ChatMessage> messages,
          [List<TaskTranscript> transcripts = const []]) =>
      {
        'conversation': AccountSync.chatToWire(conv),
        'messages': [for (final m in messages) AccountSync.messageToWire(m)],
        if (transcripts.isNotEmpty) 'transcripts': [for (final x in transcripts) x.toJson()],
      };

  static String chat(Conversation conv, List<ChatMessage> messages,
          {List<TaskTranscript> transcripts = const []}) =>
      _pretty.convert({
        'version': 2,
        'exportedAt': DateTime.now().millisecondsSinceEpoch,
        'conversations': [_chat(conv, messages, transcripts)],
      });

  static String everything(Store store) => _pretty.convert({
        'version': 2,
        'exportedAt': DateTime.now().millisecondsSinceEpoch,
        'settings': AccountSync.settingsToWire(store.settings()),
        'folders': [for (final f in store.folders()) f.toJson()],
        'personas': [for (final p in store.customPersonas()) p.toJson()],
        'prompts': [for (final p in store.prompts()) p.toJson()],
        'skills': [for (final k in store.skillsHeld()) k.toJson()],
        'workspaces': [for (final w in store.workspaces()) w.toJson()],
        'memories': [for (final m in store.memories()) m.toJson()],
        'schedules': [for (final s in store.schedules()) s.toJson()],
        'bots': [for (final b in store.bots()) b.toJson()],
        'conversations': [
          for (final c in store.conversations())
            if (!c.ephemeral && !c.support) _chat(c, store.messages(c.id), store.transcripts(c.id)),
        ],
      });

  static String fileName(String title, String extension) {
    final slug = title
        .toLowerCase()
        .replaceAll(RegExp(r'[^\p{L}\p{M}\p{N}_\s-]', unicode: true), '')
        .trim()
        .replaceAll(RegExp(r'\s+'), '-');
    final base = slug.isEmpty
        ? 'chat'
        : (slug.length > 48 ? slug.substring(0, 48) : slug);
    return '$base.$extension';
  }

  static List<Map<String, dynamic>> _mergeById(
      List<Map<String, dynamic>> held, List<Map<String, dynamic>> incoming) {
    final out = [...held];
    final at = <String, int>{};
    String keyOf(Map<String, dynamic> item) =>
        item['id'] != null ? 'id:${item['id']}' : 'raw:${jsonEncode(item)}';
    for (var i = 0; i < out.length; i++) {
      at[keyOf(out[i])] = i;
    }
    for (final item in incoming) {
      final key = keyOf(item);
      final where = at[key];
      if (where != null) {
        out[where] = item;
      } else {
        at[key] = out.length;
        out.add(item);
      }
    }
    return out;
  }

  static List<Map<String, dynamic>> _maps(Object? value) => value is List
      ? value.whereType<Map>().map((e) => e.cast<String, dynamic>()).toList()
      : const [];

  static const _library = [
    'folders', 'personas', 'prompts', 'skills', 'workspaces', 'memories',
    'schedules', 'bots',
  ];

  static String? _original(Map raw) {
    for (final v in [raw['importedFrom'], raw['id']]) {
      if (v is String && v.isNotEmpty) return v;
    }
    return null;
  }

  static Future<int> restore(Store store, Object? payload,
      {required bool merge}) async {
    if (payload is! Map || payload['conversations'] is! List) {
      throw const FormatException('unreadable');
    }
    final graves = store.syncGraves();
    final ids = <String, String>{};
    String fresh() => bytesToHex(randomBytes(8));
    String half(String text) {
      var h = 0x811c9dc5;
      for (final c in text.codeUnits) {
        h = ((h ^ c) * 0x01000193) & 0xffffffff;
      }
      return h.toRadixString(16).padLeft(8, '0');
    }

    String nextId(String id) {
      for (var n = 1;; n++) {
        final made = half('$id~$n') + half('$n~$id');
        if (!graves.containsKey(made)) return made;
      }
    }

    for (final name in _library) {
      for (final item in _maps(payload[name])) {
        final id = item['id'];
        if (id is String && graves.containsKey(id)) ids[id] = nextId(id);
      }
    }
    final held = store.conversations();
    final have = <String, String>{
      for (final c in merge ? held : held.where((c) => c.support)) ...{
        c.id: c.id,
        if (c.importedFrom != null) c.importedFrom!: c.id,
      },
    };
    if (!merge) {
      for (final c in held) {
        if (c.support) continue;
        if (!c.ephemeral) await store.bury(c.id);
        await store.dropConversation(c.id);
      }
      await store.saveConversations([for (final c in held) if (c.support) c]);
    }
    final chats = _maps(payload['conversations']);
    for (final entry in chats) {
      final raw = entry['conversation'];
      if (raw is! Map || raw['support'] == true || raw['id'] is! String) continue;
      ids[raw['id'] as String] = have[_original(raw)] ?? fresh();
    }
    Object? moved(Object? v) => switch (v) {
          String() => ids[v] ?? v,
          List() => [for (final x in v) moved(x)],
          Map() => <String, dynamic>{for (final e in v.entries) '${e.key}': moved(e.value)},
          _ => v,
        };

    Future<void> library<T>(
      String name,
      List<Map<String, dynamic>> Function() held,
      List<T> Function(String raw) decode,
      Future<void> Function(List<T> list) save,
    ) async {
      if (payload[name] is! List) return;
      final incoming = _maps(moved(payload[name]));
      if (!merge) {
        final kept = {for (final item in incoming) item['id']};
        for (final item in held()) {
          final id = item['id'];
          if (id is String && !kept.contains(id)) await store.bury(id);
        }
      }
      await save(decode(jsonEncode(merge ? _mergeById(held(), incoming) : incoming)));
    }

    await library<ChatFolder>('folders',
        () => [for (final f in store.folders()) f.toJson()],
        ChatFolder.decodeList, store.saveFolders);
    await library<Persona>('personas',
        () => [for (final p in store.customPersonas()) p.toJson()],
        Persona.decodeList, store.savePersonas);
    await library<SavedPrompt>('prompts',
        () => [for (final p in store.prompts()) p.toJson()],
        SavedPrompt.decodeList, store.savePrompts);
    await library<Skill>('skills',
        () => [for (final k in store.skillsHeld()) k.toJson()],
        Skill.decodeList, store.saveSkills);
    await library<Workspace>('workspaces',
        () => [for (final w in store.workspaces()) w.toJson()],
        Workspace.decodeList, store.saveWorkspaces);
    await library<Memory>('memories',
        () => [for (final m in store.memories()) m.toJson()],
        Memory.decodeList, store.saveMemories);
    await library<Schedule>('schedules',
        () => [for (final s in store.schedules()) s.toJson()],
        Schedule.decodeList, store.saveSchedules);
    await library<Bot>('bots', () => [for (final b in store.bots()) b.toJson()],
        Bot.decodeList, store.saveBots);

    final list = store.conversations();
    var count = 0;
    for (final entry in chats) {
      final raw = entry['conversation'];
      if (raw is! Map || raw['support'] == true) continue;
      final original = _original(raw);
      if (original != null && have.containsKey(original)) continue;
      final Conversation conv;
      try {
        conv = AccountSync.chatFromWire({
          ..._maps([moved(raw)]).first,
          'id': ids[raw['id']] ?? fresh(),
          'importedFrom': original,
        });
      } catch (_) {
        continue;
      }
      final messages = <ChatMessage>[];
      for (final m in _maps(entry['messages'])) {
        try {
          messages.add(AccountSync.messageFromWire(m));
        } catch (_) {}
      }
      if (original != null) have[original] = conv.id;
      list.insert(0, conv);
      await store.saveMessages(conv.id, messages);
      final tx = entry['transcripts'];
      if (tx is List && tx.isNotEmpty) {
        await store.saveTranscripts(conv.id, TaskTranscript.mergeList(const [], tx));
      }
      count++;
    }
    await store.saveConversations(list);
    return count;
  }
}
