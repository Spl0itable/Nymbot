import 'dart:convert';
import 'dart:typed_data';

import '../services/git_review.dart';

class GitRepo {
  GitRepo({
    required this.id,
    required this.repo,
    required this.token,
    this.provider = 'github',
    this.host = '',
    this.branch = '',
    this.paths = '',
    this.label = '',
    this.allowWrites = false,
    this.approve = false,
    this.enabled = true,
    this.ngit,
    this.tokenAt = 0,
    this.jobBranches = true,
    this.whenDone = '',
    this.prWatch = '',
    this.updatedAt = 0,
    List<Map<String, dynamic>>? nymBranches,
  }) : nymBranches = nymBranches ?? [];

  final String id;
  String repo;
  String token;
  int tokenAt;
  String provider;
  String host;
  String branch;
  String paths;
  String label;
  bool allowWrites;
  bool approve;
  bool enabled;
  bool jobBranches;
  String whenDone;
  String prWatch;
  int updatedAt;
  List<Map<String, dynamic>> nymBranches;

  /// NIP-34 announcement this repo was added from, if any.
  NgitOrigin? ngit;

  void touch() => updatedAt = DateTime.now().millisecondsSinceEpoch;

  String get display => label.isNotEmpty ? label : (ngit?.name.isNotEmpty == true ? ngit!.name : repo);

  String get subtitle {
    final bits = <String>[provider];
    if (host.isNotEmpty) bits.add(host);
    if (branch.isNotEmpty) bits.add(branch);
    if (paths.isNotEmpty) bits.add(paths);
    if (ngit != null) bits.add('ngit');
    return bits.join(' · ');
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'repo': repo,
        'token': token,
        'provider': provider,
        'host': host,
        'branch': branch,
        'paths': paths,
        'label': label,
        'allowWrites': allowWrites,
        if (approve) 'approve': approve,
        'enabled': enabled,
        if (ngit != null) 'ngit': ngit!.toJson(),
        if (tokenAt > 0) 'tokenAt': tokenAt,
        if (!jobBranches) 'jobBranches': false,
        if (whenDone.isNotEmpty) 'whenDone': whenDone,
        if (prWatch.isNotEmpty) 'prWatch': prWatch,
        if (nymBranches.isNotEmpty) 'nymBranches': nymBranches,
        if (updatedAt > 0) 'updatedAt': updatedAt,
      };

  Map<String, dynamic> toPayload({String defaultWhenDone = ''}) => {
        'provider': provider,
        'host': host,
        'token': token,
        'repo': repo,
        'branch': branch,
        'allowWrites': allowWrites,
        'approve': approve,
        'jobBranches': jobBranches,
        'whenDone': whenDoneFor(whenDone, defaultWhenDone),
        'paths': paths,
        'label': display,
        if (ngit != null) 'ngit': ngit!.toJson(),
      };

  static GitRepo fromJson(Map<String, dynamic> j) => GitRepo(
        id: j['id'] as String,
        repo: j['repo'] as String? ?? '',
        token: j['token'] as String? ?? '',
        provider: j['provider'] as String? ?? 'github',
        host: j['host'] as String? ?? '',
        branch: j['branch'] as String? ?? '',
        paths: j['paths'] as String? ?? '',
        label: j['label'] as String? ?? '',
        allowWrites: j['allowWrites'] == true,
        approve: j['approve'] == true,
        enabled: j['enabled'] != false,
        ngit: NgitOrigin.fromJson(j['ngit']),
        tokenAt: (j['tokenAt'] as num?)?.toInt() ?? 0,
        jobBranches: j['jobBranches'] != false,
        whenDone: whenDoneOf(j['whenDone']),
        prWatch: j['prWatch'] == 'on' || j['prWatch'] == 'off' ? j['prWatch'] as String : '',
        updatedAt: j['updatedAt'] is num ? (j['updatedAt'] as num).toInt() : 0,
        nymBranches: (j['nymBranches'] as List?)
                ?.whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList() ??
            [],
      );

  static String encodeList(List<GitRepo> list) =>
      jsonEncode(list.map((r) => r.toJson()).toList());

  static List<GitRepo> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => GitRepo.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }
}

class NgitOrigin {
  const NgitOrigin({
    this.naddr = '',
    this.repoId = '',
    this.name = '',
    this.web = '',
    this.relays = const [],
    this.maintainers = const [],
    this.euc = '',
  });

  final String naddr;
  final String repoId;
  final String name;
  final String web;
  final List<String> relays;
  final List<String> maintainers;

  /// Earliest unique commit, which distinguishes a repo from its forks and groups its mirrors.
  final String euc;

  Map<String, dynamic> toJson() => {
        'naddr': naddr,
        'repoId': repoId,
        'name': name,
        if (web.isNotEmpty) 'web': web,
        if (relays.isNotEmpty) 'relays': relays,
        if (maintainers.isNotEmpty) 'maintainers': maintainers,
        if (euc.isNotEmpty) 'euc': euc,
      };

  static NgitOrigin? fromJson(Object? raw) {
    if (raw is! Map) return null;
    return NgitOrigin(
      naddr: raw['naddr'] as String? ?? '',
      repoId: raw['repoId'] as String? ?? '',
      name: raw['name'] as String? ?? '',
      web: raw['web'] as String? ?? '',
      relays: (raw['relays'] as List?)?.map((e) => '\$e').toList() ?? const [],
      maintainers: (raw['maintainers'] as List?)?.map((e) => '\$e').toList() ?? const [],
      euc: raw['euc'] as String? ?? '',
    );
  }
}

class KnowledgeFile {
  const KnowledgeFile({
    required this.id,
    required this.name,
    this.mime = 'text/plain',
    this.body = '',
  });

  final String id;
  final String name;
  final String mime;
  final String body;

  int get size => body.length;

  Map<String, dynamic> toJson() =>
      {'id': id, 'name': name, 'mime': mime, 'body': body};

  static KnowledgeFile fromJson(Map<String, dynamic> j) => KnowledgeFile(
        id: j['id'] as String? ?? '',
        name: j['name'] as String? ?? '',
        mime: j['mime'] as String? ?? 'text/plain',
        body: j['body'] as String? ?? '',
      );
}

/// A retrievable passage of a knowledge file, labeled with its source.
class KnowledgeChunk {
  const KnowledgeChunk({
    required this.file,
    required this.at,
    required this.heading,
    required this.text,
  });

  final String file;
  final int at;
  final String heading;
  final String text;
}

/// Shared context for a run of chats, kept on device; relevant parts travel inside each message.
class Workspace {
  Workspace({
    required this.id,
    this.name = '',
    this.instructions = '',
    List<KnowledgeFile>? files,
    List<String>? repoIds,
    this.personaId,
    DateTime? createdAt,
    DateTime? updatedAt,
  })  : files = files ?? [],
        repoIds = repoIds ?? [],
        createdAt = createdAt ?? DateTime.now(),
        updatedAt = updatedAt ?? DateTime.now();

  final String id;
  String name;
  String instructions;
  List<KnowledgeFile> files;
  List<String> repoIds;
  String? personaId;
  final DateTime createdAt;
  DateTime updatedAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'instructions': instructions,
        'files': files.map((f) => f.toJson()).toList(),
        'repoIds': repoIds,
        'personaId': personaId,
        'createdAt': createdAt.millisecondsSinceEpoch,
        'updatedAt': updatedAt.millisecondsSinceEpoch,
      };

  static Workspace fromJson(Map<String, dynamic> j) => Workspace(
        id: j['id'] as String,
        name: j['name'] as String? ?? '',
        instructions: j['instructions'] as String? ?? '',
        files: (j['files'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(KnowledgeFile.fromJson)
            .toList(),
        repoIds: (j['repoIds'] as List?)?.whereType<String>().toList(),
        personaId: j['personaId'] as String?,
        createdAt: DateTime.fromMillisecondsSinceEpoch(
            (j['createdAt'] as num?)?.toInt() ?? 0),
        updatedAt: DateTime.fromMillisecondsSinceEpoch(
            (j['updatedAt'] as num?)?.toInt() ?? 0),
      );

  static String encodeList(List<Workspace> list) =>
      jsonEncode(list.map((w) => w.toJson()).toList());

  static List<Workspace> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => Workspace.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }
}

class Persona {
  const Persona({
    required this.id,
    required this.name,
    required this.instructions,
    this.icon = 'robot',
    this.builtin = false,
    this.updatedAt = 0,
  });

  final String id;
  final String name;
  final String instructions;
  final int updatedAt;

  /// A shared icon-set name, not an emoji, so both apps draw the same mark.
  final String icon;
  final bool builtin;

  Persona touched() => Persona(
        id: id,
        name: name,
        instructions: instructions,
        icon: icon,
        builtin: builtin,
        updatedAt: DateTime.now().millisecondsSinceEpoch,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'instructions': instructions,
        'icon': icon,
        if (updatedAt > 0) 'updatedAt': updatedAt,
      };

  static Persona fromJson(Map<String, dynamic> j) => Persona(
        id: j['id'] as String,
        name: j['name'] as String? ?? '',
        instructions: j['instructions'] as String? ?? '',
        icon: j['icon'] as String? ?? 'robot',
        updatedAt: j['updatedAt'] is num ? (j['updatedAt'] as num).toInt() : 0,
      );

  static String encodeList(List<Persona> list) =>
      jsonEncode(list.map((p) => p.toJson()).toList());

  static List<Persona> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => Persona.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }

  static const builtins = <Persona>[
    Persona(
      id: 'builtin-engineer',
      builtin: true,
      icon: 'tools',
      name: 'Staff engineer',
      instructions:
          'You are a meticulous staff software engineer. Prefer precise, working code over prose. '
          'Name the files and lines you mean. Call out edge cases, failure modes and the cheapest '
          'correct fix. Never invent APIs — say when you are unsure.',
    ),
    Persona(
      id: 'builtin-reviewer',
      builtin: true,
      icon: 'search',
      name: 'Code reviewer',
      instructions:
          'Review the code as a demanding reviewer would. Report only real defects and concrete '
          'simplifications, most severe first, each with the failing scenario that proves it. '
          'No praise, no summary of what the code does.',
    ),
    Persona(
      id: 'builtin-writer',
      builtin: true,
      icon: 'pen',
      name: 'Editor',
      instructions:
          'You are a ruthless editor. Cut every sentence that carries no information. Prefer plain '
          "words, active voice and concrete nouns. Preserve the author's meaning and voice exactly.",
    ),
    Persona(
      id: 'builtin-socratic',
      builtin: true,
      icon: 'graduation',
      name: 'Tutor',
      instructions:
          'Teach by building the idea up from what the reader already knows. Give one worked example '
          'before any abstraction, check understanding with a single pointed question, and never dump '
          'a wall of definitions.',
    ),
    Persona(
      id: 'builtin-analyst',
      builtin: true,
      icon: 'chart',
      name: 'Analyst',
      instructions:
          'Answer with structure: the claim, the evidence, the uncertainty. Quantify wherever a number '
          'exists. State explicitly which parts are estimates and what would change your mind.',
    ),
    Persona(
      id: 'builtin-terse',
      builtin: true,
      icon: 'terse',
      name: 'Terse',
      instructions:
          'Answer in as few words as the question allows. No preamble, no restating the question, '
          'no closing offer of further help.',
    ),
  ];
}

class SavedPrompt {
  const SavedPrompt({
    required this.id,
    required this.title,
    required this.body,
    this.updatedAt = 0,
  });

  final String id;
  final String title;
  final String body;
  final int updatedAt;

  SavedPrompt touched() => SavedPrompt(
        id: id,
        title: title,
        body: body,
        updatedAt: DateTime.now().millisecondsSinceEpoch,
      );

  List<String> get blanks {
    final out = <String>{};
    for (final m in RegExp(r'\{\{([\p{L}\p{M}\p{N}_]+)\}\}', unicode: true).allMatches(body)) {
      out.add(m.group(1)!);
    }
    return out.toList();
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'body': body,
        if (updatedAt > 0) 'updatedAt': updatedAt,
      };

  static SavedPrompt fromJson(Map<String, dynamic> j) => SavedPrompt(
        id: j['id'] as String,
        title: j['title'] as String? ?? '',
        body: j['body'] as String? ?? '',
        updatedAt: j['updatedAt'] is num ? (j['updatedAt'] as num).toInt() : 0,
      );

  static String encodeList(List<SavedPrompt> list) =>
      jsonEncode(list.map((p) => p.toJson()).toList());

  static List<SavedPrompt> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => SavedPrompt.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }

  static const defaults = <SavedPrompt>[
    SavedPrompt(
      id: 'p-explain',
      title: 'Explain this code',
      body: 'Explain what this code does, then name the three things most likely to break it:\n\n'
          '```\n{{code}}\n```',
    ),
    SavedPrompt(
      id: 'p-review',
      title: 'Review a diff',
      body: 'Review this diff for correctness bugs and simplifications. Most severe first, each with '
          'a concrete failing case.\n\n```diff\n{{diff}}\n```',
    ),
    SavedPrompt(
      id: 'p-tests',
      title: 'Write tests',
      body: 'Write thorough tests for the following, covering the boundary and failure cases as well '
          'as the happy path:\n\n```\n{{code}}\n```',
    ),
    SavedPrompt(
      id: 'p-refactor',
      title: 'Refactor',
      body: 'Refactor this for clarity without changing behavior. Show the diff and say what each '
          'change buys.\n\n```\n{{code}}\n```',
    ),
    SavedPrompt(
      id: 'p-commit',
      title: 'Commit message',
      body: 'Write a commit message for this diff: a subject under 60 characters in the imperative, '
          'then a body explaining why rather than what.\n\n```diff\n{{diff}}\n```',
    ),
    SavedPrompt(
      id: 'p-summarise',
      title: 'Summarize',
      body: 'Summarize the following in {{count}} bullet points, keeping every number and name '
          'intact:\n\n{{text}}',
    ),
    SavedPrompt(
      id: 'p-translate',
      title: 'Translate',
      body: 'Translate the following into {{language}}, preserving tone and formatting:\n\n{{text}}',
    ),
    SavedPrompt(
      id: 'p-brainstorm',
      title: 'Brainstorm',
      body: 'Give me {{count}} genuinely different approaches to {{goal}}. For each: the idea in one '
          'line, why it might win, and what would sink it.',
    ),
  ];
}

class ChatFolder {
  const ChatFolder({required this.id, required this.name, this.updatedAt = 0});

  final String id;
  final String name;
  final int updatedAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        if (updatedAt > 0) 'updatedAt': updatedAt,
      };

  static ChatFolder fromJson(Map<String, dynamic> j) => ChatFolder(
        id: j['id'] as String,
        name: j['name'] as String? ?? '',
        updatedAt: j['updatedAt'] is num ? (j['updatedAt'] as num).toInt() : 0,
      );

  static String encodeList(List<ChatFolder> list) =>
      jsonEncode(list.map((f) => f.toJson()).toList());

  static List<ChatFolder> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => ChatFolder.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }
}

enum AttachmentKind { image, text, video, archive }

class Attachment {
  Attachment({
    required this.id,
    required this.kind,
    required this.name,
    this.mime = '',
    this.size = 0,
    this.lang = '',
    this.text,
    this.bytesBase64,
    this.bytes,
    this.lines = 0,
    this.url,
    this.uploadError,
    this.uploading = false,
    this.searched = false,
    this.label,
  });

  final String id;
  final AttachmentKind kind;
  final bool searched;
  final String? label;
  final String name;
  final String mime;
  final int size;
  final String lang;
  final String? text;
  final String? bytesBase64;

  Uint8List? bytes;

  String? url;

  String? uploadError;

  bool uploading;

  /// Line count, set for pasted text rather than files.
  final int lines;

  String get measure => label ?? (lines > 0 ? '$lines lines' : humanSize);

  bool get uploads =>
      kind == AttachmentKind.image || kind == AttachmentKind.video;

  String get humanSize {
    if (size < 1024) return '$size B';
    if (size < 1024 * 1024) return '${(size / 1024).round()} KB';
    return '${(size / (1024 * 1024)).toStringAsFixed(1)} MB';
  }

  static final _fenceLine = RegExp(r'^\s*(`{3,})', multiLine: true);

  static String fenceFor(String text) {
    var longest = 0;
    for (final m in _fenceLine.allMatches(text)) {
      final n = m.group(1)!.length;
      if (n > longest) longest = n;
    }
    return '`' * (longest == 0 ? 3 : longest + 1);
  }

  static String textBlock(String name, String lang, String text, {String? fence}) {
    fence ??= fenceFor(text);
    return '--- attached file: $name ---\n$fence$lang\n$text\n$fence';
  }

  bool get viewable => kind == AttachmentKind.text && !searched && text != null;

  String get wireBlock {
    if (searched || kind == AttachmentKind.archive) return '';
    if (kind == AttachmentKind.text) {
      return '\n\n${textBlock(name, lang, text ?? '')}';
    }
    final at = url;
    if (kind == AttachmentKind.video) {
      if (at != null && at.isNotEmpty) {
        return '\n\n--- attached video: $name ---\n$at';
      }
      return '\n\n--- attached video: $name '
          '(${(size / (1024 * 1024)).toStringAsFixed(1)} MB, '
          'could not be uploaded — you cannot see this one) ---';
    }
    if (at != null && at.isNotEmpty) {
      return '\n\n--- attached image: $name ---\n$at';
    }
    // Not uploaded, so say so rather than implying the model can see it.
    return '\n\n--- attached image: $name (${(size / 1024).round()} KB, '
        'could not be uploaded — you cannot see this one) ---';
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind.name,
        'name': name,
        'mime': mime,
        'size': size,
        'lang': lang,
        if (lines > 0) 'lines': lines,
        if (text != null) 'text': text,
        if (bytesBase64 != null && kind != AttachmentKind.video)
          'bytesBase64': bytesBase64,
        if (url != null) 'url': url,
        if (searched) 'searched': true,
      };

  Map<String, dynamic> toPayload() => {
        'kind': kind.name,
        'name': name,
        'mime': mime,
        'size': size,
        if (kind == AttachmentKind.image && url != null) 'url': url,
        if (kind == AttachmentKind.image && bytesBase64 != null)
          'dataUrl': 'data:$mime;base64,$bytesBase64',
      };

  static Attachment fromJson(Map<String, dynamic> j) => Attachment(
        id: j['id'] as String? ?? '',
        kind: switch (j['kind']) {
          'image' => AttachmentKind.image,
          'video' => AttachmentKind.video,
          _ => AttachmentKind.text,
        },
        name: j['name'] as String? ?? '',
        mime: j['mime'] as String? ?? '',
        size: (j['size'] as num?)?.toInt() ?? 0,
        lang: j['lang'] as String? ?? '',
        text: j['text'] as String?,
        bytesBase64:
            j['kind'] == 'video' ? null : j['bytesBase64'] as String?,
        lines: (j['lines'] as num?)?.toInt() ?? 0,
        url: j['url'] as String?,
        searched: j['searched'] == true,
      );
}

enum ChatTheme { system, dark, light, terminal, midnight }

enum ChatDensity { compact, comfortable, roomy }

enum SidebarGrouping { date, folder, flat }

class NotifyPrefs {
  NotifyPrefs({
    this.done = true,
    this.failed = true,
    this.waiting = true,
    this.paused = true,
    this.schedule = true,
    this.minSeconds = 0,
    Map<String, bool>? extra,
  }) : extra = extra ?? {};

  static const minChoices = [0, 30, 120];
  static const known = ['done', 'failed', 'waiting', 'paused', 'schedule'];
  static const pushStates = [
    'done',
    'failed',
    'stopped',
    'approval',
    'question',
    'expired',
    'paused',
    'pr',
    'disabled',
    'ci-failed',
    'review',
  ];
  static const statePrefs = <String, List<String>>{
    'done': ['done'],
    'failed': ['failed'],
    'stopped': ['failed'],
    'disabled': ['failed'],
    'approval': ['waiting'],
    'question': ['waiting', 'question'],
    'expired': ['failed'],
    'paused': ['paused'],
    'pr': ['pr'],
    'ci-failed': ['pr'],
    'review': ['pr'],
  };

  bool done;
  bool failed;
  bool waiting;
  bool paused;
  bool schedule;
  int minSeconds;
  final Map<String, bool> extra;

  bool get pr => extra['pr'] != false;
  set pr(bool v) => extra['pr'] = v;

  bool flag(String key) => switch (key) {
        'done' => done,
        'failed' => failed,
        'waiting' => waiting,
        'paused' => paused,
        'schedule' => schedule,
        _ => extra[key] != false,
      };

  bool wants(String? state, String kind) {
    final st = state == null || state.isEmpty ? 'done' : state;
    if (kind == 'schedule' && st == 'due') return true;
    if (kind == 'schedule' && !schedule) return false;
    if (kind == 'prwatch' && !pr) return false;
    final keys = statePrefs[st];
    if (keys == null) return true;
    return keys.every(flag);
  }

  List<String> wantList(String kind) => [
        for (final s in pushStates)
          if (wants(s, kind)) s,
        if (kind == 'schedule') 'due',
        if (kind == 'schedule' && wants('capped', kind)) 'capped',
      ];

  bool quick(DateTime? started, {DateTime? now}) {
    if (minSeconds <= 0 || started == null) return false;
    return (now ?? DateTime.now()).difference(started).inMilliseconds <
        minSeconds * 1000;
  }

  NotifyPrefs copy() => NotifyPrefs.fromJson(toJson());

  Map<String, dynamic> toJson() => {
        ...extra,
        'done': done,
        'failed': failed,
        'waiting': waiting,
        'paused': paused,
        'schedule': schedule,
        'minSeconds': minSeconds,
      };

  static NotifyPrefs fromJson(Object? raw) {
    final j = raw is Map ? raw : const {};
    final min = j['minSeconds'];
    return NotifyPrefs(
      done: j['done'] != false,
      failed: j['failed'] != false,
      waiting: j['waiting'] != false,
      paused: j['paused'] != false,
      schedule: j['schedule'] != false,
      minSeconds: min is num && minChoices.contains(min.toInt()) ? min.toInt() : 0,
      extra: {
        for (final e in j.entries)
          if (e.key is String &&
              !known.contains(e.key) &&
              e.key != 'minSeconds' &&
              e.value is bool)
            e.key as String: e.value as bool,
      },
    );
  }
}

class AppSettings {
  AppSettings({
    this.theme = ChatTheme.system,
    this.density = ChatDensity.comfortable,
    this.fontScale = 1,
    this.bubbles = true,
    this.avatars = true,
    this.timestamps = true,
    this.typewriter = true,
    this.sendOnEnter = false,
    this.soundOnReply = false,
    this.hapticOnReply = true,
    this.autoSpeak = false,
    this.speechRate = 1,
    this.voiceUri,
    this.showReasoningByDefault = false,
    this.monospaceReplies = false,
    this.lineNumbers = false,
    this.codeWrap = false,
    this.reduceMotion = false,
    this.webSearch = false,
    this.showCostEstimate = true,
    this.anonAutoTop = true,
    this.anonAutoTopFloor = 10,
    this.anonAutoTopAmount = 25,
    this.anonAutoTopTier = 'both',
    this.autoDeleteDays = 0,
    this.memoryCapture = true,
    this.autoContinue = -1,
    this.showProgress = true,
    this.sync = true,
    this.tutorialSeen = false,
    this.notices = true,
    this.replyNotify = true,
    NotifyPrefs? notify,
    this.grouping = SidebarGrouping.date,
    this.defaultPersonaId,
    this.defaultRepoIds = const [],
    this.nickname = '',
    this.nicknameAt = 0,
    this.maxRuns = 0,
    this.readOnlyTools = 'ask',
    this.serverRunPolicy = 'ask',
    this.planFirst = 'changing',
    this.whenDone = '',
    this.prWatch = true,
    this.prFix = 'ask',
    this.prFixCap = 20,
    this.backgroundJobs,
    this.serverSchedules = false,
    this.scheduleDailyCap = 50,
  }) : notify = notify ?? NotifyPrefs();

  ChatTheme theme;
  ChatDensity density;
  double fontScale;
  bool bubbles;
  bool avatars;
  bool timestamps;
  bool typewriter;
  bool sendOnEnter;
  bool soundOnReply;
  bool hapticOnReply;
  bool autoSpeak;
  double speechRate;
  String? voiceUri;
  bool showReasoningByDefault;
  bool monospaceReplies;
  bool lineNumbers;
  bool codeWrap;
  bool reduceMotion;
  bool webSearch;
  bool showCostEstimate;
  bool anonAutoTop;
  int anonAutoTopFloor;
  int anonAutoTopAmount;
  String anonAutoTopTier;

  /// Chats untouched this many days are deleted on launch; 0 (default) means never.
  int autoDeleteDays;

  /// Whether facts mentioned in passing are offered to memory; explicit saves always work.
  bool memoryCapture;

  /// Spend allowed for a capped repo run to continue: 0 never, -1 whatever the balance holds.
  int autoContinue;
  bool showProgress;

  bool sync;

  bool tutorialSeen;
  bool notices;
  bool replyNotify;
  NotifyPrefs notify;

  SidebarGrouping grouping;
  String? defaultPersonaId;
  List<String> defaultRepoIds;
  String nickname;
  int nicknameAt;

  int maxRuns;
  String readOnlyTools;
  String serverRunPolicy;
  String planFirst;
  String whenDone;
  bool prWatch;
  String prFix;
  int prFixCap;
  bool? backgroundJobs;
  bool serverSchedules;
  int scheduleDailyCap;

  Map<String, dynamic> toJson() => {
        'theme': theme.name,
        'density': density.name,
        'fontScale': fontScale,
        'bubbles': bubbles,
        'avatars': avatars,
        'timestamps': timestamps,
        'typewriter': typewriter,
        'sendOnEnter': sendOnEnter,
        'soundOnReply': soundOnReply,
        'hapticOnReply': hapticOnReply,
        'autoSpeak': autoSpeak,
        'speechRate': speechRate,
        'voiceUri': voiceUri,
        'showReasoningByDefault': showReasoningByDefault,
        'monospaceReplies': monospaceReplies,
        'lineNumbers': lineNumbers,
        'codeWrap': codeWrap,
        'reduceMotion': reduceMotion,
        'webSearch': webSearch,
        'showCostEstimate': showCostEstimate,
        'anonAutoTop': anonAutoTop,
        'anonAutoTopFloor': anonAutoTopFloor,
        'anonAutoTopAmount': anonAutoTopAmount,
        'anonAutoTopTier': anonAutoTopTier,
        'autoDeleteDays': autoDeleteDays,
        'memoryCapture': memoryCapture,
        'autoContinue': autoContinue,
        'autoContinueV': autoContinueVersion,
        'autoContinueDefault': -1,
        'showProgress': showProgress,
        'sync': sync,
        'tutorialSeen': tutorialSeen,
        'notices': notices,
        'replyNotify': replyNotify,
        'notify': notify.toJson(),
        'grouping': grouping.name,
        'defaultPersonaId': defaultPersonaId,
        'defaultRepoIds': defaultRepoIds,
        'nickname': nickname,
        'nicknameAt': nicknameAt,
        'maxRuns': maxRuns,
        'policy': {'readOnlyTools': readOnlyTools, 'serverRuns': serverRunPolicy, 'planFirst': planFirst},
        if (whenDone.isNotEmpty) 'whenDone': whenDone,
        'prWatch': prWatch,
        'prFix': prFix,
        'prFixCap': prFixCap,
        if (backgroundJobs != null) 'backgroundJobs': backgroundJobs,
        'serverSchedules': serverSchedules,
        'scheduleDailyCap': scheduleDailyCap,
      };

  static const int autoContinueVersion = 2;

  static int autoContinueOf(Map<String, dynamic> j) {
    final raw = j['autoContinue'];
    if (raw is! num) return -1;
    final v = raw.toInt();
    return v == 25 && !movedCarryDefault(j) ? -1 : v;
  }

  static bool movedCarryDefault(Map j) =>
      ((j['autoContinueV'] as num?)?.toInt() ?? 0) >= autoContinueVersion || j['autoContinueDefault'] == -1;

  static T _enumOf<T>(List<T> values, Object? name, T fallback) {
    for (final v in values) {
      if ((v as Enum).name == name) return v;
    }
    return fallback;
  }

  static AppSettings fromJson(Map<String, dynamic> j) => AppSettings(
        theme: _enumOf(ChatTheme.values, j['theme'], ChatTheme.system),
        density: _enumOf(ChatDensity.values, j['density'], ChatDensity.comfortable),
        fontScale: (j['fontScale'] as num?)?.toDouble() ?? 1,
        bubbles: j['bubbles'] != false,
        avatars: j['avatars'] != false,
        timestamps: j['timestamps'] != false,
        typewriter: j['typewriter'] != false,
        sendOnEnter: j['sendOnEnter'] == true,
        soundOnReply: j['soundOnReply'] == true,
        hapticOnReply: j['hapticOnReply'] != false,
        autoSpeak: j['autoSpeak'] == true,
        speechRate: (j['speechRate'] as num?)?.toDouble() ?? 1,
        voiceUri: j['voiceUri'] is String && (j['voiceUri'] as String).isNotEmpty
            ? j['voiceUri'] as String
            : null,
        showReasoningByDefault: j['showReasoningByDefault'] == true,
        monospaceReplies: j['monospaceReplies'] == true,
        lineNumbers: j['lineNumbers'] == true,
        codeWrap: j['codeWrap'] == true,
        reduceMotion: j['reduceMotion'] == true,
        webSearch: j['webSearch'] == true,
        showCostEstimate: j['showCostEstimate'] != false,
        anonAutoTop: j['anonAutoTop'] != false,
        anonAutoTopFloor: (j['anonAutoTopFloor'] as num?)?.toInt() ?? 10,
        anonAutoTopAmount: (j['anonAutoTopAmount'] as num?)?.toInt() ?? 25,
        anonAutoTopTier: j['anonAutoTopTier'] as String? ?? 'both',
        autoDeleteDays: (j['autoDeleteDays'] as num?)?.toInt() ?? 0,
        memoryCapture: j['memoryCapture'] as bool? ?? true,
        autoContinue: autoContinueOf(j),
        showProgress: j['showProgress'] as bool? ?? true,
        sync: j['sync'] as bool? ?? true,
        tutorialSeen: j['tutorialSeen'] == true,
        notices: j['notices'] != false,
        replyNotify: j['replyNotify'] != false,
        notify: NotifyPrefs.fromJson(j['notify']),
        grouping: _enumOf(SidebarGrouping.values, j['grouping'], SidebarGrouping.date),
        defaultPersonaId: j['defaultPersonaId'] as String?,
        defaultRepoIds:
            (j['defaultRepoIds'] as List?)?.map((e) => '$e').toList() ?? const [],
        nickname: j['nickname'] is String ? j['nickname'] as String : '',
        nicknameAt: (j['nicknameAt'] as num?)?.toInt() ?? 0,
        maxRuns: j['maxRuns'] is num
            ? ((j['maxRuns'] as num).toInt() == -1 ? -1 : (j['maxRuns'] as num).toInt().clamp(0, 10))
            : 0,
        readOnlyTools:
            j['policy'] is Map && (j['policy'] as Map)['readOnlyTools'] == 'allow'
                ? 'allow'
                : 'ask',
        serverRunPolicy:
            j['policy'] is Map && (j['policy'] as Map)['serverRuns'] == 'allow'
                ? 'allow'
                : 'ask',
        planFirst: j['policy'] is Map && const ['always', 'never'].contains((j['policy'] as Map)['planFirst'])
            ? (j['policy'] as Map)['planFirst'] as String
            : 'changing',
        whenDone: whenDoneOf(j['whenDone']),
        prWatch: j['prWatch'] != false,
        prFix: const ['off', 'ask', 'auto'].contains(j['prFix']) ? j['prFix'] as String : 'ask',
        prFixCap: j['prFixCap'] is num && const [5, 10, 20, 50, 100, -1].contains((j['prFixCap'] as num).toInt())
            ? (j['prFixCap'] as num).toInt()
            : 20,
        backgroundJobs:
            j['backgroundJobs'] is bool ? j['backgroundJobs'] as bool : null,
        serverSchedules: j['serverSchedules'] == true,
        scheduleDailyCap: j['scheduleDailyCap'] is num && (j['scheduleDailyCap'] as num) == -1
            ? -1
            : j['scheduleDailyCap'] is num && (j['scheduleDailyCap'] as num) >= 1
                ? (j['scheduleDailyCap'] as num).toInt().clamp(1, 10000)
                : 50,
      );
}
