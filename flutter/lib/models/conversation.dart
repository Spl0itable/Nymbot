import 'dart:convert';

import '../core/utils/cut_text.dart';
import 'workspace.dart';

/// One chat; [rootId] is the `nymthread` marker the worker scopes reply context by.
class ChanSummary {
  const ChanSummary(this.text, this.upto);
  final String text;
  final int upto;

  Map<String, dynamic> toJson() => {'text': text, 'upto': upto};

  static ChanSummary? fromJson(Object? raw) {
    if (raw is! Map || raw['text'] is! String || (raw['text'] as String).isEmpty) return null;
    final upto = raw['upto'];
    return ChanSummary(raw['text'] as String, upto is num ? upto.toInt() : 0);
  }
}

class Conversation {
  Conversation({
    required this.id,
    required this.rootId,
    this.title = '',
    this.anon = false,
    this.anonPk,
    this.ephemeral = false,
    this.effort = 'normal',
    this.contextSize = 'standard',
    this.pinned = false,
    this.archived = false,
    this.folderId,
    List<String>? tags,
    List<String>? repoIds,
    List<String>? connectorIds,
    this.personaId,
    this.workspaceId,
    this.botId,
    this.systemPrompt = '',
    this.proModel,
    this.mediaModel,
    this.modelPin = false,
    this.seed,
    this.messageCount = 0,
    this.creditsSpent = 0,
    this.capSats,
    this.askAboveSats,
    this.satsSpent,
    this.serverRuns = false,
    this.archive,
    this.team,
    this.support = false,
    this.unread = 0,
    this.policy,
    this.forkOf,
    this.skillId,
    this.chanSummary,
    this.importedFrom,
    DateTime? createdAt,
    DateTime? updatedAt,
  })  : tags = tags ?? [],
        repoIds = repoIds ?? [],
        connectorIds = connectorIds ?? [],
        createdAt = createdAt ?? DateTime.now(),
        updatedAt = updatedAt ?? DateTime.now();

  final String id;
  final String? importedFrom;
  String rootId;
  String title;
  bool anon;
  String? anonPk;

  /// Ghost chat: nothing is stored on device and no archive copy is published.
  bool ephemeral;

  /// 'normal', 'careful' or 'deep'; each step is another billed model call.
  String effort;

  String contextSize;

  bool pinned;
  bool archived;
  String? folderId;
  List<String> tags;
  List<String> repoIds;
  List<String> connectorIds;
  String? personaId;
  String? workspaceId;
  String? botId;
  String systemPrompt;
  Map<String, dynamic>? proModel;
  Map<String, dynamic>? mediaModel;
  bool modelPin;
  String? seed;
  int messageCount;
  double creditsSpent;
  int? capSats;
  int? askAboveSats;
  double? satsSpent;
  bool serverRuns;
  Map<String, String>? archive;
  Map<String, dynamic>? team;
  final bool support;
  int unread;
  Map<String, String>? policy;
  Map<String, String>? forkOf;
  String? skillId;
  ChanSummary? chanSummary;
  DateTime createdAt;
  DateTime updatedAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'rootId': rootId,
        'title': title,
        'anon': anon,
        if (anonPk != null) 'anonPk': anonPk,
        if (chanSummary != null) 'chanSummary': chanSummary!.toJson(),
        'ephemeral': ephemeral,
        'effort': effort,
        if (contextSize == 'short' || contextSize == 'long') 'contextSize': contextSize,
        'pinned': pinned,
        'archived': archived,
        'folderId': folderId,
        'tags': tags,
        'repoIds': repoIds,
        if (connectorIds.isNotEmpty) 'connectorIds': connectorIds,
        'personaId': personaId,
        'workspaceId': workspaceId,
        'botId': botId,
        'systemPrompt': systemPrompt,
        'proModel': proModel,
        'mediaModel': mediaModel,
        if (modelPin) 'modelPin': true,
        'seed': seed,
        'messageCount': messageCount,
        'creditsSpent': creditsSpent,
        'capSats': capSats,
        'askAboveSats': askAboveSats,
        if (satsSpent != null) 'satsSpent': satsSpent,
        if (serverRuns) 'serverRuns': true,
        if (archive != null) 'archive': archive,
        'team': team,
        if (support) 'support': true,
        if (unread > 0) 'unread': unread,
        if (policy != null && policy!.isNotEmpty) 'policy': policy,
        if (forkOf != null) 'forkOf': forkOf,
        if (skillId != null) 'skillId': skillId,
        if (importedFrom != null) 'importedFrom': importedFrom,
        'createdAt': createdAt.millisecondsSinceEpoch,
        'updatedAt': updatedAt.millisecondsSinceEpoch,
      };

  static Conversation fromJson(Map<String, dynamic> j) => Conversation(
        id: j['id'] as String,
        rootId: j['rootId'] as String? ?? '',
        title: j['title'] as String? ?? '',
        anon: j['anon'] as bool? ?? false,
        anonPk: j['anonPk'] is String ? j['anonPk'] as String : null,
        chanSummary: ChanSummary.fromJson(j['chanSummary']),
        ephemeral: j['ephemeral'] as bool? ?? false,
        effort: j['effort'] as String? ?? 'normal',
        contextSize: contextSizeOf(j['contextSize']),
        pinned: j['pinned'] as bool? ?? false,
        archived: j['archived'] as bool? ?? false,
        folderId: j['folderId'] as String?,
        tags: (j['tags'] as List?)?.map((e) => '$e').toList(),
        repoIds: (j['repoIds'] as List?)?.map((e) => '$e').toList(),
        connectorIds: (j['connectorIds'] as List?)?.map((e) => '$e').toList(),
        personaId: j['personaId'] as String?,
        workspaceId: j['workspaceId'] as String?,
        botId: j['botId'] as String?,
        systemPrompt: j['systemPrompt'] as String? ?? '',
        proModel: j['proModel'] as Map<String, dynamic>?,
        mediaModel: j['mediaModel'] as Map<String, dynamic>?,
        modelPin: j['modelPin'] == true,
        seed: j['seed'] as String?,
        messageCount: (j['messageCount'] as num?)?.toInt() ?? 0,
        creditsSpent: (j['creditsSpent'] as num?)?.toDouble() ?? 0,
        capSats: _sats(j['capSats']),
        askAboveSats: _sats(j['askAboveSats']),
        satsSpent: (j['satsSpent'] as num?)?.toDouble(),
        serverRuns: j['serverRuns'] == true,
        archive: archiveOf(j['archive']),
        team: j['team'] is Map ? (j['team'] as Map).cast<String, dynamic>() : null,
        support: j['support'] == true,
        unread: j['unread'] is num && (j['unread'] as num) > 0
            ? (j['unread'] as num).toInt()
            : 0,
        policy: policyOf(j['policy']),
        forkOf: j['forkOf'] is Map &&
                (j['forkOf'] as Map)['thread'] is String &&
                (j['forkOf'] as Map)['before'] is String
            ? {
                'thread': (j['forkOf'] as Map)['thread'] as String,
                'before': (j['forkOf'] as Map)['before'] as String,
              }
            : null,
        skillId: j['skillId'] is String && (j['skillId'] as String).isNotEmpty ? j['skillId'] as String : null,
        importedFrom: j['importedFrom'] is String ? j['importedFrom'] as String : null,
        createdAt: DateTime.fromMillisecondsSinceEpoch(
            (j['createdAt'] as num?)?.toInt() ?? 0),
        updatedAt: DateTime.fromMillisecondsSinceEpoch(
            (j['updatedAt'] as num?)?.toInt() ?? 0),
      );

  static const _setup = {
    'anon', 'anonPk', 'ephemeral', 'folderId', 'tags', 'repoIds', 'connectorIds', 'personaId', 'workspaceId', 'botId',
    'systemPrompt', 'proModel', 'mediaModel', 'modelPin', 'effort', 'contextSize', 'capSats', 'askAboveSats', 'serverRuns',
    'archive', 'team', 'policy', 'skillId',
  };

  Conversation fresh({required String id, required String rootId, required String title, String? seed}) {
    final now = DateTime.now().millisecondsSinceEpoch;
    final setup = jsonDecode(jsonEncode(toJson())) as Map<String, dynamic>;
    setup.removeWhere((key, _) => !_setup.contains(key));
    return fromJson({
      ...setup,
      'id': id,
      'rootId': rootId,
      'title': title,
      'seed': seed,
      'createdAt': now,
      'updatedAt': now,
    });
  }

  static String contextSizeOf(Object? v) => v == 'short' || v == 'long' ? v as String : 'standard';

  static Map<String, String>? archiveOf(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    if (id is! String || !RegExp(r'^[0-9a-f]{24}$').hasMatch(id)) return null;
    final name = raw['name'];
    return {'id': id, 'name': name is String && name.isNotEmpty ? name : 'archive.zip'};
  }

  static int? _sats(Object? v) =>
      v is num && v > 0 ? v.floor() : null;

  static Map<String, String>? policyOf(Object? raw) {
    if (raw is! Map) return null;
    final out = <String, String>{
      for (final key in const ['readOnlyTools', 'serverRuns'])
        if (raw[key] == 'allow' || raw[key] == 'ask') key: raw[key] as String,
      if (const ['always', 'changing', 'never'].contains(raw['planFirst'])) 'planFirst': raw['planFirst'] as String,
    };
    return out.isEmpty ? null : out;
  }

  static String encodeList(List<Conversation> list) =>
      jsonEncode(list.map((c) => c.toJson()).toList());

  static List<Conversation> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => Conversation.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }
}

enum ChatRole { self, bot, note, error }

class ChatMessage {
  ChatMessage({
    required this.id,
    required this.role,
    required this.content,
    this.thinking,
    this.cost = 0,
    this.model,
    this.modelKey,
    this.modelMaker,
    this.modelMakerName,
    this.pro,
    this.calls = 1,
    this.jobCalls = 0,
    this.task,
    this.checkpoint,
    this.pendingTool,
    this.staged,
    this.rating = 0,
    this.pinned = false,
    this.edited = false,
    this.retry,
    this.quote,
    this.cut = 0,
    this.chanSummary,
    this.seed,
    List<Attachment>? attachments,
    List<String>? repos,
    List<Map<String, dynamic>>? sources,
    List<String>? followUps,
    this.serverRunCredits = 0,
    List<Map<String, dynamic>>? serverRuns,
    List<Map<String, dynamic>>? actions,
    this.team,
    this.tasks,
    this.updatedAt,
    this.support = false,
    this.wire,
    this.replyTo,
    this.pending,
    this.retryEvent,
    this.runCap,
    this.sched,
    this.steerOffer,
    this.ask,
    this.proposal,
    this.prWatch,
    this.pick,
    this.credit,
    this.resume,
    DateTime? at,
  })  : attachments = attachments ?? const [],
        serverRuns = serverRuns ?? const [],
        actions = actions ?? const [],
        repos = repos ?? const [],
        sources = sources ?? const [],
        followUps = followUps ?? const [],
        at = at ?? DateTime.now();

  final String id;
  final ChatRole role;
  final String content;
  final String? thinking;
  final double cost;
  final String? model;
  final String? modelKey;
  final String? modelMaker;
  final String? modelMakerName;

  final bool? pro;

  /// What the worker reported for the charge, for the cost breakdown.
  final int calls;
  final int jobCalls;
  final String? task;

  /// Repo changes and the prior branch head, so the run can be reverted.
  final Map<String, dynamic>? checkpoint;
  final Map<String, dynamic>? pendingTool;
  final Map<String, dynamic>? staged;
  int rating;
  bool pinned;
  final bool edited;
  final String? retry;
  final String? quote;
  final int cut;
  final ChanSummary? chanSummary;
  final String? seed;
  final List<Attachment> attachments;
  final List<String> repos;
  final List<Map<String, dynamic>> sources;
  final List<String> followUps;
  final double serverRunCredits;
  final List<Map<String, dynamic>> serverRuns;
  final List<Map<String, dynamic>> actions;
  final Map<String, dynamic>? team;
  final Map<String, dynamic>? tasks;
  final DateTime? updatedAt;
  final bool support;
  final String? wire;
  final String? replyTo;
  final String? pending;
  final String? retryEvent;
  final Map<String, dynamic>? runCap;
  final String? sched;
  final String? steerOffer;
  final Map<String, dynamic>? ask;
  final Map<String, dynamic>? proposal;
  final Map<String, dynamic>? prWatch;
  final Map<String, dynamic>? pick;
  final Map<String, dynamic>? credit;
  final Map<String, dynamic>? resume;
  final DateTime at;

  static const carryFresh = Duration(minutes: 27);

  String? get resumeToken {
    final r = resume;
    final token = r == null ? null : r['token'];
    return token is String && token.isNotEmpty ? token : null;
  }

  bool get resumeFresh {
    final at = resume?['at'];
    return resumeToken != null &&
        DateTime.now().millisecondsSinceEpoch - (at is num ? at.toInt() : 0) <=
            carryFresh.inMilliseconds;
  }

  ChatMessage copyWith(
          {ChanSummary? chanSummary,
          String? seed,
          int? rating,
          bool? pinned,
          Map<String, dynamic>? checkpoint,
          Map<String, dynamic>? pendingTool,
          Map<String, dynamic>? staged,
          Map<String, dynamic>? tasks,
          Map<String, dynamic>? ask,
          Map<String, dynamic>? proposal,
          Map<String, dynamic>? prWatch,
          DateTime? updatedAt,
          String? wire,
          Map<String, dynamic>? resume,
          bool sent = false,
          bool clearSteerOffer = false,
          bool clearResume = false}) =>
      ChatMessage(
        id: id,
        role: role,
        content: content,
        thinking: thinking,
        cost: cost,
        model: model,
        modelKey: modelKey,
        modelMaker: modelMaker,
        modelMakerName: modelMakerName,
        pro: pro,
        calls: calls,
        jobCalls: jobCalls,
        task: task,
        checkpoint: checkpoint ?? this.checkpoint,
        pendingTool: pendingTool ?? this.pendingTool,
        staged: staged ?? this.staged,
        rating: rating ?? this.rating,
        pinned: pinned ?? this.pinned,
        edited: edited,
        retry: retry,
        quote: quote,
        cut: cut,
        chanSummary: chanSummary ?? this.chanSummary,
        seed: seed ?? this.seed,
        attachments: attachments,
        repos: repos,
        sources: sources,
        followUps: followUps,
        serverRunCredits: serverRunCredits,
        serverRuns: serverRuns,
        actions: actions,
        team: team,
        tasks: tasks ?? this.tasks,
        updatedAt: updatedAt ?? DateTime.now(),
        support: support,
        wire: wire ?? this.wire,
        replyTo: replyTo,
        pending: sent ? null : pending,
        retryEvent: retryEvent,
        runCap: runCap,
        sched: sched,
        steerOffer: clearSteerOffer ? null : steerOffer,
        ask: ask ?? this.ask,
        proposal: proposal ?? this.proposal,
        prWatch: prWatch ?? this.prWatch,
        pick: pick,
        credit: credit,
        resume: clearResume ? null : (resume ?? this.resume),
        at: at,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'role': role.name,
        'content': content,
        'thinking': thinking,
        'cost': cost,
        'model': model,
        if (modelKey != null) 'modelKey': modelKey,
        if (modelMaker != null) 'modelMaker': modelMaker,
        if (modelMakerName != null) 'modelMakerName': modelMakerName,
        if (pro != null) 'pro': pro,
        'calls': calls,
        if (jobCalls > 0) 'jobCalls': jobCalls,
        if (checkpoint != null) 'checkpoint': checkpoint,
        if (pendingTool != null) 'pendingTool': pendingTool,
        if (staged != null) 'staged': staged,
        'task': task,
        'rating': rating,
        'pinned': pinned,
        'edited': edited,
        'retry': retry,
        'quote': quote,
        if (cut > 0) 'cut': cut,
        if (chanSummary != null) 'chanSummary': chanSummary!.toJson(),
        if (seed != null) 'seed': seed,
        'attachments': attachments.map((a) => a.toJson()).toList(),
        'repos': repos,
        'sources': sources,
        if (followUps.isNotEmpty) 'followUps': followUps,
        if (serverRunCredits > 0) 'serverRunCredits': serverRunCredits,
        if (serverRuns.isNotEmpty) 'serverRuns': serverRuns,
        if (actions.isNotEmpty) 'actions': actions,
        if (team != null) 'team': team,
        if (tasks != null) 'tasks': tasks,
        if (updatedAt != null) 'updatedAt': updatedAt!.millisecondsSinceEpoch,
        if (support) 'support': true,
        if (wire != null) 'wire': wire,
        if (replyTo != null) 'replyTo': replyTo,
        if (pending != null) 'pending': pending,
        if (retryEvent != null) 'retryEvent': retryEvent,
        if (runCap != null) 'runCap': runCap,
        if (sched != null) 'sched': sched,
        if (steerOffer != null) 'steerOffer': steerOffer,
        if (ask != null) 'ask': ask,
        if (proposal != null) 'proposal': proposal,
        if (pick != null) 'pick': pick,
        if (prWatch != null) 'prWatch': prWatch,
        if (credit != null) 'credit': credit,
        if (resume != null) 'resume': resume,
        'at': at.millisecondsSinceEpoch,
      };

  static ChatMessage fromJson(Map<String, dynamic> j) => ChatMessage(
        id: j['id'] as String,
        role: ChatRole.values.firstWhere(
          (r) => r.name == j['role'],
          orElse: () => ChatRole.note,
        ),
        content: j['content'] as String? ?? '',
        thinking: j['thinking'] as String?,
        cost: (j['cost'] as num?)?.toDouble() ?? 0,
        model: j['model'] as String?,
        modelKey: j['modelKey'] as String?,
        modelMaker: j['modelMaker'] as String?,
        modelMakerName: j['modelMakerName'] as String?,
        pro: j['pro'] as bool?,
        calls: (j['calls'] as num?)?.toInt() ?? 1,
        jobCalls: (j['jobCalls'] as num?)?.toInt() ?? 0,
        checkpoint: j['checkpoint'] as Map<String, dynamic>?,
        pendingTool: j['pendingTool'] as Map<String, dynamic>?,
        staged: j['staged'] as Map<String, dynamic>?,
        task: j['task'] as String?,
        rating: (j['rating'] as num?)?.toInt() ?? 0,
        pinned: j['pinned'] == true,
        edited: j['edited'] == true,
        retry: j['retry'] as String?,
        quote: j['quote'] as String?,
        cut: j['cut'] is num ? (j['cut'] as num).toInt() : 0,
        chanSummary: ChanSummary.fromJson(j['chanSummary']),
        seed: j['seed'] is String ? j['seed'] as String : null,
        attachments: (j['attachments'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(Attachment.fromJson)
            .toList(),
        repos: (j['repos'] as List?)?.map((e) => '$e').toList(),
        sources: (j['sources'] as List?)?.whereType<Map<String, dynamic>>().toList(),
        followUps: followUpsOf(j['followUps']),
        serverRunCredits: (j['serverRunCredits'] as num?)?.toDouble() ?? 0,
        serverRuns: (j['serverRuns'] as List?)?.whereType<Map<String, dynamic>>().toList(),
        actions: actionsOf(j['actions']),
        team: j['team'] is Map ? (j['team'] as Map).cast<String, dynamic>() : null,
        tasks: j['tasks'] is Map ? (j['tasks'] as Map).cast<String, dynamic>() : null,
        updatedAt: j['updatedAt'] is num
            ? DateTime.fromMillisecondsSinceEpoch((j['updatedAt'] as num).toInt())
            : null,
        support: j['support'] == true,
        wire: j['wire'] is String ? j['wire'] as String : null,
        replyTo: j['replyTo'] is String ? j['replyTo'] as String : null,
        pending: j['pending'] is String ? j['pending'] as String : null,
        retryEvent: j['retryEvent'] is String ? j['retryEvent'] as String : null,
        runCap: j['runCap'] is Map ? (j['runCap'] as Map).cast<String, dynamic>() : null,
        sched: j['sched'] is String ? j['sched'] as String : null,
        steerOffer: j['steerOffer'] is String && (j['steerOffer'] as String).trim().isNotEmpty
            ? j['steerOffer'] as String
            : null,
        ask: j['ask'] is Map ? (j['ask'] as Map).cast<String, dynamic>() : null,
        proposal: j['proposal'] is Map ? (j['proposal'] as Map).cast<String, dynamic>() : null,
        pick: j['pick'] is Map ? (j['pick'] as Map).cast<String, dynamic>() : null,
        prWatch: j['prWatch'] is Map ? (j['prWatch'] as Map).cast<String, dynamic>() : null,
        credit: j['credit'] is Map ? (j['credit'] as Map).cast<String, dynamic>() : null,
        resume: j['resume'] is Map ? (j['resume'] as Map).cast<String, dynamic>() : null,
        at: DateTime.fromMillisecondsSinceEpoch((j['at'] as num?)?.toInt() ?? 0),
      );

  static List<Map<String, dynamic>> actionsOf(Object? raw) {
    if (raw is! List) return const [];
    final out = <Map<String, dynamic>>[];
    for (final a in raw.take(40)) {
      if (a is! Map) continue;
      final tool = a['tool'];
      if (tool is! String || tool.isEmpty) continue;
      String cut(Object? v, int n) {
        final s = v is String ? v : '';
        return cutText(s, n);
      }
      final at = a['at'];
      out.add({
        'connector': cut(a['connector'], 80),
        'tool': cut(tool, 128),
        'args': cut(a['args'], 200),
        'at': at is num && at > 0 ? at.toInt() : DateTime.now().millisecondsSinceEpoch,
        if (a['error'] == true) 'error': true,
      });
    }
    return out;
  }

  static String? steerOfferOf(Object? raw) {
    if (raw is! Map) return null;
    final text = raw['text'];
    if (text is! String || text.trim().isEmpty) return null;
    return text.trim();
  }

  static List<String> followUpsOf(Object? raw) {
    if (raw is! List) return const [];
    final out = <String>[];
    final seen = <String>{};
    for (final item in raw) {
      if (item is! String) continue;
      final text = item.replaceAll(RegExp(r'\s+'), ' ').trim();
      if (text.length < 2 || text.length > 80) continue;
      if (RegExp(r'^[?!/@]').hasMatch(text)) continue;
      if (RegExp(r'[<>\x00-\x1f\x7f]|https?://', caseSensitive: false).hasMatch(text)) continue;
      if (!seen.add(text.toLowerCase())) continue;
      out.add(text);
      if (out.length == 3) break;
    }
    return out;
  }

  static String encodeList(List<ChatMessage> list) =>
      jsonEncode(list.map((m) => m.toJson()).toList());

  static List<ChatMessage> decodeList(String? raw) {
    if (raw == null || raw.isEmpty) return [];
    try {
      return (jsonDecode(raw) as List)
          .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      return [];
    }
  }
}

int followUpsAt(List<ChatMessage> messages) {
  for (var i = messages.length - 1; i >= 0; i--) {
    final role = messages[i].role;
    if (role == ChatRole.self) return -1;
    if (role == ChatRole.bot) return messages[i].followUps.isEmpty ? -1 : i;
  }
  return -1;
}

int latestFollowUps(List<ChatMessage> messages) {
  for (var i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role == ChatRole.bot) {
      return messages[i].followUps.isEmpty ? -1 : i;
    }
  }
  return -1;
}
