import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show visibleForTesting;

import '../config.dart';
import '../core/crypto/channel.dart';
import '../core/crypto/gift_wrap.dart' as giftwrap;
import '../core/crypto/keys.dart';
import '../core/crypto/schnorr.dart' as schnorr;
import '../core/utils/cut_text.dart';
import '../models/bot.dart';
import '../models/connector.dart';
import '../models/conversation.dart';
import '../models/memory.dart';
import '../models/nostr_event.dart';
import '../models/workspace.dart';
import '../state/identity.dart';
import 'anon.dart';
import 'ask.dart';
import 'plan.dart';
import 'background_jobs.dart';
import 'connectors.dart';
import 'doc_library.dart';
import 'doc_search.dart';
import 'memory_keeper.dart';
import 'nostr/event_signer.dart';
import 'nymbot_api.dart';
import 'nymbot_channel.dart';
import 'pq_announce.dart';
import 'free_tier.dart';
import 'git_review.dart';
import 'relay_pool.dart';
import 'research.dart';
import 'server_runs.dart';
import 'skills.dart';
import 'team.dart';
import 'wire_limits.dart';
import '../features/ai_consent.dart';
import '../features/i18n/i18n.dart';

class ChatFailure implements Exception {
  ChatFailure(this.message,
      {this.noCredits = false,
      this.pro = false,
      this.balance = 0,
      this.cancelled = false,
      this.resumeToken,
      this.free,
      this.capExceeded = false,
      this.required = 0,
      this.team = false,
      this.retryable = false,
      this.pending = false,
      this.lost = false,
      this.offline = false,
      this.runCap,
      this.checkpoint,
      this.resumeExpired = false,
      this.pendingInvalid,
      this.busy = false});

  final String message;
  final bool noCredits;
  final bool pro;
  final double balance;
  final bool cancelled;

  final String? resumeToken;

  /// Set when the daily free allowance, not a balance, ran out.
  final FreeAllowance? free;

  final bool capExceeded;
  final double required;
  final bool team;
  final bool retryable;
  final bool pending;
  final bool lost;
  final bool offline;
  final Map<String, dynamic>? runCap;
  final Map<String, dynamic>? checkpoint;
  final bool resumeExpired;
  final String? pendingInvalid;
  final bool busy;

  @override
  String toString() => message;
}

typedef TurnResult = ({
  String reply,
  String? thinking,
  double cost,
  double? balance,
  bool pro,
  int modelCalls,
  int jobCalls,
  bool lowBalance,
  List<String> repos,
  List<Map<String, dynamic>> sources,
  List<String> followUps,
  /// Remaining free allowance when this reply was paid from it.
  FreeAllowance? free,
  // Set when the run hit its tool-call cap with work left; the token buys one more leg.
  bool truncated,
  bool capStopped,
  bool failed,
  String? resumeToken,
  int nextReserve,
  /// Repo changes and the prior branch head, so the run can be reverted.
  Map<String, dynamic>? checkpoint,
  Map<String, dynamic>? pendingTool,
  Map<String, dynamic>? staged,
  bool stalled,
  int retryAfterMs,
  String eventId,
  double serverRunCredits,
  List<Map<String, dynamic>> serverRuns,
  List<Map<String, dynamic>> actions,
  Map<String, dynamic>? team,
  Map<String, dynamic>? ask,
  Map<String, dynamic>? proposal,
  String? wireId,
  String? modelLabel,
  String? modelKey,
  bool research,
});

typedef TurnStep = ({
  int n,
  String kind,
  String text,
  String tool,
  int call,
  int of,
  /// Currently: whether a picture rerouted the message.
  bool flag,
  int at,
});

typedef CostEstimate = ({
  String tier,
  double low,
  double high,
  double max,
  double firm,
  bool metered,
  bool unpriced
});

typedef EstTurnText = ({bool bot, String text});

typedef ContextUse = ({
  Map<String, int> parts,
  int used,
  int limit,
  int percent,
  int kept,
  int outside,
});

typedef CompactPlan = ({
  List<Map<String, dynamic>> fold,
  String? summary,
  int foldable,
  int minRows,
});

typedef CompactResult = ({ChanSummary summary, double? balance, double cost, bool pro});

typedef ApprovalCost = ({double low, double max, bool pro, bool metered, double? have});

class PreparedTurn {
  PreparedTurn({
    required this.conv,
    required this.signer,
    required this.extra,
    required this.wrap,
    this.partWraps = const [],
    required this.msgId,
    this.anonPk,
    this.ghost = false,
    this.fresh = false,
    this.repos = const [],
  });

  final Conversation conv;
  final EventSigner signer;
  final Map<String, dynamic> extra;
  final NostrEvent wrap;
  final List<NostrEvent> partWraps;
  final String msgId;
  final String? anonPk;
  final bool ghost;
  final bool fresh;
  final List<String> repos;

  String? replyTo;
  String? askedId;
  bool stopped = false;
  List<String> steerMissed = const [];
  String? steerOffer;
  ({String runId, int until})? background;
  bool handedOff = false;
  bool handBack = false;
  List<Map<String, dynamic>> plan = const [];
  ChanSpec? chan;

  String get eventId => wrap.id;

  String get runId => replyTo ?? msgId;
}

class TurnControl {
  TurnControl({this.onStatus});

  void Function(String? status)? onStatus;
  bool cancelled = false;

  final Completer<void> _abort = Completer<void>();

  Future<void> get abort => _abort.future;

  void cancel() {
    cancelled = true;
    if (!_abort.isCompleted) _abort.complete();
  }

  void say(String? status) => onStatus?.call(status);
}

typedef RepoJob = ({int at, int calls, int repos, double cost, double pred, double size});
typedef RepoSize = ({String repo, String host, int files});

/// One turn end to end: seal, publish, ask the worker, open the reply.
class ChatEngine {
  ChatEngine({
    required this.identity,
    required this.relays,
    required this.pq,
    required this.api,
    required this.anon,
    this.botPubkey = NymbotConfig.botPubkey,
  });

  final String botPubkey;
  final Identity identity;

  List<Skill> Function() skillsOf = () => const [];

  ({String text, List<String> blocks, Skill? skill}) skillWire(Conversation conv, String text) {
    final all = Skills.catalog(skillsOf());
    Skill? attached;
    for (final s in all) {
      if (s.id == conv.skillId) attached = s;
    }
    return Skills.wire(text, all, attached);
  }
  final RelayPool relays;
  final PqAnnounce pq;
  final NymbotApi api;
  final AnonMode anon;
  String defaultWhenDone = '';

  NymbotChannels? channels;
  bool? chanOffered;
  bool chanSeen = false;
  void Function()? onChanSeen;
  List<ChatMessage> Function(String convId) messagesOf = (_) => const [];
  void Function(String convId, String run, ChanSummary summary)? onChanSummary;
  void Function(String run, String ctl)? onChanCtl;
  void Function(Conversation conv, List<RepoSize> sizes, RepoJob? job, String id)? onRepoWork;
  Map<String, dynamic>? Function()? pricingNow;
  Future<void> Function(String convId)? freshen;
  Future<void> Function(Conversation conv, String? exclude)? recover;
  int Function(Map<String, dynamic>? model, int sent) historyRoomOf =
      (_, sent) => WireLimits.historyRoom(sent, WireLimits.standardContext, WireLimits.standardOut);
  final Map<String, ChanRunView> _chanViews = {};
  final Map<String, ChanRunView> _chanRuns = {};
  final Map<String, ({String owner, String ctl})> _runCtls = {};
  static const _peersMax = 16;
  static final RegExp _ctlRe = RegExp(r'^[0-9a-f]{64}$');

  void _holdCtl(String run, String owner, String? ctl) {
    _runCtls.removeWhere((k, _) => k == run);
    if (ctl == null || !_ctlRe.hasMatch(ctl)) return;
    _runCtls[run] = (owner: owner, ctl: ctl);
    if (_runCtls.length > 50) {
      final first = _runCtls.keys.first;
      _runCtls.removeWhere((k, _) => k == first);
    }
  }

  List<Map<String, String>> peersFor(String owner, String run) => [
        for (final e in _runCtls.entries.toList().reversed)
          if (e.key != run && e.value.owner == owner) {'run': e.key, 'c': e.value.ctl}
      ].take(_peersMax).toList();
  int lastTurnBytes = 0;
  int joins = 0;

  ChanRunView? chanView(String eventId) => _chanViews[eventId];

  ChanRunView? chanRun(String run) => _chanRuns[run];

  static const Duration pullCap = Duration(milliseconds: 300);

  Future<bool> chanReady(EventSigner signer) async {
    if (chanOffered == true && chanSeen) return true;
    final ch = channels;
    if (ch == null || chanOffered == false) return false;
    try {
      final l = await _chanLink(signer);
      if (l == null) return false;
      ch.give(signer, l);
      return true;
    } catch (_) {
      return false;
    }
  }

  void prewarm(EventSigner signer) {
    final ch = channels;
    if (ch == null || chanOffered == false) return;
    ch.prewarm(signer);
  }

  Future<void> progressIdle(String eventId, Duration wait) =>
      _chanViews[eventId]?.idle(wait) ?? Future<void>.delayed(wait);

  static String chanFailText(String code) => switch (code) {
        'credits' => t('You are out of credits.'),
        'rate' || 'busy' => t('Slow down — too many requests. Try again in a minute.'),
        'no-run' => t('Could not pass that on. Try again in a moment.'),
        _ => t('Could not reach Nymbot. Check your connection and try again.'),
      };

  Future<ChanLink?> _chanLink(EventSigner signer) async {
    final ch = channels;
    if (ch == null || chanOffered == false) return null;
    try {
      final l = await ch.take(signer);
      chanOffered = true;
      if (!chanSeen) {
        chanSeen = true;
        onChanSeen?.call();
      }
      return l;
    } on ChanFailure catch (e) {
      if (!chanSeen && (e.code == 'timeout' || e.code == 'dropped' || e.unsupported)) {
        chanOffered = false;
        return null;
      }
      throw ChatFailure(chanFailText(e.code), retryable: true);
    }
  }

  static (int, Map<String, dynamic>)? chanAnswerFrame(String run, String text, Map<String, dynamic>? pendingAnswer,
      {String? runApprove, String? runDecline, String? mcpApprove, String? mcpDecline}) {
    if (pendingAnswer != null && pendingAnswer['decision'] != null) {
      return (ChannelType.approve, {
        'run': run,
        'kind': 'plan',
        'id': '${pendingAnswer['id'] ?? ''}',
        'ok': pendingAnswer['decision'] == 'approve',
        'decision': '${pendingAnswer['decision']}',
        'edits': pendingAnswer['edits'],
      });
    }
    if (pendingAnswer != null) {
      return (ChannelType.answer, {
        'run': run,
        'q': '${pendingAnswer['id'] ?? ''}',
        'answer': pendingAnswer['skipped'] == true ? null : pendingAnswer['answers'],
        'text': text,
      });
    }
    final tool = runApprove ?? runDecline;
    if (tool != null && tool.isNotEmpty) {
      return (ChannelType.approve, {'run': run, 'kind': 'tool', 'id': tool, 'ok': runApprove != null && runApprove.isNotEmpty});
    }
    final mcp = mcpApprove ?? mcpDecline;
    if (mcp != null && mcp.isNotEmpty) {
      return (ChannelType.approve, {'run': run, 'kind': 'connector', 'id': mcp, 'ok': mcpApprove != null && mcpApprove.isNotEmpty});
    }
    return null;
  }

  static const _chanDropped = {
    'eventId', 'wrap', 'history', 'parts', 'wraps', 'resume', 'pendingAnswer', 'pqAnnouncement', 'pqClassical',
    'mcpApprove', 'mcpDecline', 'runApprove', 'runDecline',
  };

  static Duration acceptWait = const Duration(seconds: 25);
  static int acceptTries = 4;
  static Duration quietWait = const Duration(seconds: 70);

  Future<ChanEvent> _chanDrive(ChanLink link, ChanRunView view, PreparedTurn p, List<(int, Map<String, dynamic>)> msgs, TurnControl turn) async {
    final end = Completer<ChanEvent>();
    view.link = link;
    var heard = DateTime.now();
    var seen = false;
    final sub = link.events.listen((ev) async {
      final run = ev.body['run'];
      if (run != null && run != view.run) return;
      heard = DateTime.now();
      if (run != null) seen = true;
      if (ev.type == ChannelType.accept && (ev.body['answered'] is String || ev.body['steered'] is String)) return;
      if (ev.type == ChannelType.error && ev.body['refused'] is String) return;
      if (ev.type == ChannelType.accept) {
        view.accepted = true;
        final w = ev.body['wrap'];
        if (w is Map) {
          try {
            final r = await readRunWrap(NostrEvent.fromJson(w.cast<String, dynamic>()), p.signer, anonPk: p.anonPk);
            if (r.ctl != null) {
              view.ctl = r.ctl;
              _holdCtl(view.run, p.signer.pubkey, r.ctl);
              onChanCtl?.call(view.run, r.ctl!);
            }
          } catch (_) {}
        }
        view.bump();
      } else if (ev.type == ChannelType.draft || ev.type == ChannelType.plan || ev.type == ChannelType.step) {
        view.take(ev);
      } else if (ev.type == ChannelType.reply || ev.type == ChannelType.park || ev.type == ChannelType.error || ev.type == ChannelType.abort) {
        if (ev.type != ChannelType.error && ev.type != ChannelType.abort) view.arrived();
        if (!end.isCompleted) end.complete(ev);
      }
    });
    unawaited(turn.abort.then((_) {
      if (!link.dead) link.send(ChannelType.cancel, {'run': view.run}).then((_) {}, onError: (_) {});
      if (!end.isCompleted) end.complete(ChanEvent(ChannelType.abort, const {'code': 'cancelled'}));
    }));
    Timer? idle;
    var waits = 0;
    void watch() {
      idle?.cancel();
      if (end.isCompleted) return;
      final quiet = DateTime.now().difference(heard);
      if (!seen) {
        if (quiet < acceptWait) {
          idle = Timer(acceptWait - quiet, watch);
          return;
        }
        if (++waits > acceptTries) {
          end.complete(ChanEvent(ChannelType.abort, const {'code': 'timeout'}));
          return;
        }
        link.probe().whenComplete(() {
          heard = DateTime.now();
          if (!end.isCompleted) idle = Timer(acceptWait, watch);
        });
        return;
      }
      if (quiet >= quietWait) {
        end.complete(ChanEvent(ChannelType.abort, const {'code': 'timeout'}));
        return;
      }
      idle = Timer(quietWait - quiet, watch);
    }
    try {
      for (final (type, body) in msgs) {
        final n = await link.send(type, body);
        if (type == ChannelType.turn) lastTurnBytes = n;
      }
      heard = DateTime.now();
      watch();
      return await end.future;
    } on ChanFailure catch (e) {
      return ChanEvent(ChannelType.abort, {'code': e.code});
    } finally {
      idle?.cancel();
      await sub.cancel();
    }
  }

  Future<TurnResult?> _resumeSeen(PreparedTurn p, ChanRunView view, String k, void Function(List<String> ids) onThreadIds) async {
    ApiResult res;
    try {
      res = await api.call('pm-claim', p.signer, extra: {'run': view.run}, timeout: const Duration(seconds: 20));
    } catch (_) {
      return null;
    }
    final wraps = res.data['wraps'];
    if (res.status != 200 || wraps is! List) return null;
    final last = storedEnd(res.data['phase'], wraps);
    if (last != null) {
      try {
        final w = await readRunWrap(NostrEvent.fromJson(last), p.signer, anonPk: p.anonPk);
        if (w.run != view.run || (w.phase == 'park' && w.resume == k)) return null;
      } catch (_) {
        return null;
      }
      return finish(p, 200, {'event': last}, onThreadIds: onThreadIds);
    }
    if (res.data['phase'] != 'live') return null;
    for (final w in wraps.reversed) {
      if (w is! Map || w['phase'] != 'live' || w['wrap'] is! Map) continue;
      try {
        final r = await readRunWrap(NostrEvent.fromJson((w['wrap'] as Map).cast<String, dynamic>()), p.signer, anonPk: p.anonPk);
        if (r.run == view.run && r.ctl != null) {
          view.ctl = r.ctl;
          _holdCtl(view.run, p.signer.pubkey, r.ctl);
          onChanCtl?.call(view.run, r.ctl!);
        }
      } catch (_) {}
      break;
    }
    return null;
  }

  Future<TurnResult> _deliverChan(PreparedTurn p, TurnControl turn, void Function(List<String> ids) onThreadIds) async {
    final spec = p.chan!;
    final view = _chanViews.putIfAbsent(p.eventId, () => ChanRunView(spec.runId));
    _chanRuns[spec.runId] = view;
    var link = spec.link;
    spec.link = null;
    if (link == null || !link.usable) {
      link?.close();
      try {
        link = await channels!.take(p.signer);
      } on ChanFailure catch (e) {
        throw ChatFailure(chanFailText(e.code), retryable: true);
      }
    }
    final r = spec.resume;
    Future<List<(int, Map<String, dynamic>)>> framesFor(ChanLink on) async {
      final msgs = <(int, Map<String, dynamic>)>[];
      if (r != null) {
        view.accepted = false;
        final answer = spec.answer;
        msgs.add((ChannelType.resume, {'run': r.run, 'k': r.k, 'opts': spec.opts, 'pq': spec.pq, if (answer == null) 'go': true}));
        if (answer != null) msgs.add(answer);
        return msgs;
      }
      final Object seal = spec.rumors.length > 1
          ? [for (final r in spec.rumors) (await chanSealTurn(r, p.signer, on.cert)).toJson()]
          : (await chanSealTurn(spec.rumor, p.signer, on.cert)).toJson();
      final peers = peersFor(p.signer.pubkey, spec.runId);
      msgs.add((ChannelType.turn, {
        'seal': seal,
        if (peers.isNotEmpty) 'peers': peers,
        ...spec.context,
        'attachments': const <Object>[],
        'pq': spec.pq,
        'opts': spec.opts,
      }));
      return msgs;
    }
    var end = await _chanDrive(link, view, p, await framesFor(link), turn);
    var resent = 0;
    while (!view.accepted && !turn.cancelled && end.type == ChannelType.abort && end.body['code'] != 'cancelled' && resent < 2) {
      if (r != null) {
        final seen = await _resumeSeen(p, view, r.k, onThreadIds);
        if (seen != null) {
          view.link?.close();
          return seen;
        }
        if (view.ctl != null) break;
      } else if (view.link?.refused != true) {
        break;
      }
      resent++;
      ChanLink again;
      try {
        again = await channels!.take(p.signer);
      } on ChanFailure {
        break;
      }
      end = await _chanDrive(again, view, p, await framesFor(again), turn);
    }
    if (r != null && !view.accepted && end.type == ChannelType.error && end.body['code'] == 'no-run') {
      final seen = await _resumeSeen(p, view, r.k, onThreadIds);
      if (seen != null) {
        view.link?.close();
        return seen;
      }
      if (view.ctl == null) {
        view.link?.close();
        return finish(p, 410, {
          'error': t('That continuation has expired or was already used. Ask again and Nymbot will start it fresh.'),
          'resumeExpired': true,
        }, onThreadIds: onThreadIds);
      }
      end = ChanEvent(ChannelType.abort, const {'code': 'no-run'});
    }
    var tries = 0;
    while (end.type == ChannelType.abort && !turn.cancelled && view.ctl != null && tries++ < 3) {
      ChanLink again;
      try {
        again = await channels!.take(p.signer);
      } on ChanFailure {
        break;
      }
      joins++;
      end = await _chanDrive(again, view, p, [(ChannelType.join, {'run': view.run, 'c': view.ctl})], turn);
      if (end.type == ChannelType.error && end.body['code'] == 'no-run') {
        end = ChanEvent(ChannelType.abort, const {'code': 'no-run'});
        break;
      }
    }
    view.link?.close();
    if (turn.cancelled) throw ChatFailure(t('Stopped.'), cancelled: true);
    if (end.type == ChannelType.abort) {
      if (r != null && !view.accepted) {
        final seen = await _resumeSeen(p, view, r.k, onThreadIds);
        if (seen != null) return seen;
        throw ChatFailure(chanFailText('${end.body['code'] ?? 'dropped'}'), retryable: true);
      }
      final got = await claimChan(p.conv, view.run, p.signer, anonPk: p.anonPk, prepared: p, onThreadIds: onThreadIds);
      if (got != null) return got;
      throw ChatFailure(t('Still working on that one…'), lost: true, offline: false);
    }
    final info = end.body['info'] is Map ? (end.body['info'] as Map).cast<String, dynamic>() : <String, dynamic>{};
    if (end.type == ChannelType.error) {
      final code = '${end.body['code']}';
      return finish(p, code == 'credits' ? 402 : (code == 'rate' ? 429 : 400),
          {...info, 'error': info['message'] is String ? info['message'] : chanFailText(code)},
          onThreadIds: onThreadIds);
    }
    final w = end.body['wrap'];
    return finish(p, 200, {...info, 'event': w}, onThreadIds: onThreadIds);
  }

  Future<TurnResult?> claimChan(Conversation conv, String run, EventSigner signer,
      {String? anonPk,
      PreparedTurn? prepared,
      void Function(List<String> ids)? onThreadIds,
      void Function(String? ctl)? onRunning,
      void Function(PreparedTurn prepared)? onPrepared}) async {
    final res = await api.call('pm-claim', signer, extra: {'run': run}, timeout: const Duration(seconds: 20));
    final wraps = res.data['wraps'];
    if (res.status != 200 || wraps is! List) return null;
    final last = storedEnd(res.data['phase'], wraps);
    Map<String, dynamic>? live;
    for (final w in wraps) {
      if (w is Map && w['phase'] == 'live' && w['wrap'] is Map) live = (w['wrap'] as Map).cast<String, dynamic>();
    }
    if (last == null) {
      final phase = res.data['phase'];
      if (onRunning == null || (phase != 'live' && phase != 'bg')) return null;
      String? ctl;
      if (phase == 'live' && live != null) {
        try {
          final r = await readRunWrap(NostrEvent.fromJson(live), signer, anonPk: anonPk);
          if (r.run == run) ctl = r.ctl;
        } catch (_) {}
      }
      onRunning(ctl);
      return null;
    }
    final p = prepared ?? _ghost(conv, run, signer, anonPk);
    if (onPrepared != null) onPrepared(p);
    return finish(p, 200, {'event': last}, onThreadIds: onThreadIds ?? (_) {});
  }

  PreparedTurn _ghost(Conversation conv, String run, EventSigner signer, String? anonPk) =>
      PreparedTurn(
          conv: conv,
          signer: signer,
          extra: const {},
          wrap: NostrEvent(id: run, pubkey: signer.pubkey, createdAt: 0, kind: 1059),
          msgId: run,
          anonPk: anonPk,
          ghost: true,
        )..chan = ChanSpec(rumor: const {}, run: run, opts: const {}, context: const {});

  Future<TurnResult?> joinChan(Conversation conv, String run, String ctl, EventSigner signer,
      {String? anonPk,
      required TurnControl control,
      void Function(List<String> ids)? onThreadIds,
      void Function(PreparedTurn prepared)? onPrepared}) async {
    final ch = channels;
    if (ch == null || chanOffered == false) return null;
    final p = _ghost(conv, run, signer, anonPk);
    if (onPrepared != null) onPrepared(p);
    final view = _chanViews.putIfAbsent(p.eventId, () => ChanRunView(run));
    _chanRuns[run] = view;
    view.ctl = ctl;
    _holdCtl(run, signer.pubkey, ctl);
    ChanLink link;
    try {
      link = await ch.take(signer);
    } on ChanFailure {
      return null;
    }
    joins++;
    final end = await _chanDrive(link, view, p, [(ChannelType.join, {'run': run, 'c': ctl})], control);
    view.link?.close();
    link.close();
    if (control.cancelled) return null;
    if (end.type == ChannelType.abort || end.type == ChannelType.error) {
      return claimChan(conv, run, signer, anonPk: anonPk, prepared: p, onThreadIds: onThreadIds);
    }
    final info = end.body['info'] is Map ? (end.body['info'] as Map).cast<String, dynamic>() : <String, dynamic>{};
    return finish(p, 200, {...info, 'event': end.body['wrap']}, onThreadIds: onThreadIds ?? (_) {});
  }

  Future<({NostrEvent seal, Map<String, dynamic> rumor})?> _open(NostrEvent wrap, EventSigner signer, {String? anonPk}) async {
    final opened = anonPk != null
        ? await anon.open(wrap, pk: anonPk)
        : await giftwrap.unwrapWith(wrap, signer, identity.kemCandidates());
    if (opened == null) return null;
    return (seal: opened.seal, rumor: opened.rumor);
  }

  static bool _carriesCert(Map<String, dynamic> rumor) {
    final tags = rumor['tags'];
    return tags is List && tags.any((t) => t is List && t.isNotEmpty && t[0] == 'nymbot-cert');
  }

  Future<ChannelRun> readRunWrap(NostrEvent wrap, EventSigner signer, {String? anonPk}) async {
    final opened = await _open(wrap, signer, anonPk: anonPk);
    if (opened == null) throw ChannelError('malformed');
    return channelReadRunRumor(opened.rumor, botPk: botPubkey, userPk: signer.pubkey, seal: opened.seal);
  }

  Future<String?> readReply(NostrEvent wrap, EventSigner signer, {String? anonPk}) async {
    final opened = await _open(wrap, signer, anonPk: anonPk);
    if (opened == null) return null;
    if (_carriesCert(opened.rumor)) {
      try {
        final run = channelReadRunRumor(opened.rumor, botPk: botPubkey, userPk: signer.pubkey, seal: opened.seal);
        return run.phase == 'park' ? '${run.ask?.body['text'] ?? ''}' : run.text;
      } on ChannelError {
        return null;
      }
    }
    return fromBot(opened.seal, opened.rumor, bot: botPubkey) ? opened.rumor['content'] as String? : null;
  }

  Map<String, dynamic> _chanData(Map<String, dynamic> data, Map<String, dynamic> rumor, ChannelRun run, String convId) {
    final out = {...data};
    for (final tg in rumor['tags'] as List) {
      if (tg is! List || tg.length < 2) continue;
      if (tg[0] == 'nymbot-meta' && tg[1] is String) {
        try {
          final meta = jsonDecode(tg[1] as String);
          if (meta is Map) {
            for (final e in meta.entries) {
              out.putIfAbsent('${e.key}', () => e.value);
            }
          }
        } catch (_) {}
      } else if (tg[0] == 'nymbot-summary' && tg[1] is String && (tg[1] as String).isNotEmpty) {
        final upto = tg.length > 2 ? int.tryParse('${tg[2]}') ?? 0 : 0;
        onChanSummary?.call(convId, run.run, ChanSummary(tg[1] as String, upto));
      }
    }
    if (run.resume != null) {
      out['resumeToken'] = chanToken(run.run, run.resume!);
      out['resumable'] = true;
    }
    if (run.phase == 'park' && run.ask != null && run.ask!.body['pending'] is Map) {
      out['pendingTool'] ??= run.ask!.body['pending'];
    }
    return out;
  }

  void joinWatch(PreparedTurn p, String ctl) {
    final spec = p.chan;
    final ch = channels;
    if (spec == null || ch == null) return;
    final view = _chanViews.putIfAbsent(p.eventId, () => ChanRunView(spec.runId));
    _chanRuns[spec.runId] = view;
    view.ctl = ctl;
    _holdCtl(spec.runId, p.signer.pubkey, ctl);
    () async {
      final link = await ch.take(p.signer);
      joins++;
      await _chanDrive(link, view, p, [(ChannelType.join, {'run': view.run, 'c': ctl})], TurnControl());
      link.close();
    }()
        .catchError((_) {});
  }

  static Duration steerWait = const Duration(seconds: 8);

  Future<String> steerChan(String run, String text, EventSigner signer, {String? anonPk, bool sealed = false}) async {
    final view = _chanRuns[run];
    if (view == null || view.ctl == null) return _steerFrom(run, text, signer, anonPk, sealed: sealed);
    var link = view.link;
    try {
      if (link == null || !link.usable) {
        link = await channels!.take(signer);
        view.link = link;
        await link.send(ChannelType.join, {'run': run, 'c': view.ctl});
      }
      return await _steerOn(link, run, text);
    } on ChanFailure {
      return 'lost';
    }
  }

  static String _steerRefusal(Object? code) => switch (code) {
        'final' => 'final',
        'finished' || 'no-run' => 'finished',
        'long' => 'long',
        _ => 'failed',
      };

  Future<String> _steerOn(ChanLink link, String run, String text) async {
    final acked = link.events
        .firstWhere((ev) =>
            ev.body['run'] == run &&
            ((ev.type == ChannelType.accept && ev.body['steered'] is String) ||
                (ev.type == ChannelType.error && ev.body['refused'] == 'steer')))
        .timeout(steerWait)
        .then((ev) => ev.type == ChannelType.accept ? 'ok' : _steerRefusal(ev.body['code']),
            onError: (Object e) => e is TimeoutException ? 'ok' : 'lost');
    await link.send(ChannelType.steer, {'run': run, 'text': text});
    return acked;
  }

  static Duration decideWait = const Duration(seconds: 8);

  Future<bool> decideChan(String run, Map<String, dynamic> body, EventSigner signer, {bool approve = true}) async {
    final view = _chanRuns[run];
    final ch = channels;
    if (view == null || view.ctl == null || ch == null) return false;
    var link = view.link;
    try {
      if (link == null || !link.usable) {
        link = await ch.take(signer);
        view.link = link;
      }
      final answered = link.events
          .firstWhere((ev) =>
              ev.body['run'] == run &&
              ((ev.type == ChannelType.accept && ev.body['answered'] is String) ||
                  (ev.type == ChannelType.error && ev.body['refused'] is String && ev.body['refused'] != 'steer')))
          .timeout(decideWait)
          .then((ev) => ev.type == ChannelType.accept, onError: (Object _) => false);
      await link.send(approve ? ChannelType.approve : ChannelType.answer, {...body, 'run': run, 'c': view.ctl});
      return await answered;
    } on ChanFailure {
      return false;
    }
  }

  static Map<String, dynamic>? storedEnd(Object? phase, List wraps) {
    if (phase == 'live') return null;
    final ws = [for (final w in wraps) if (w is Map && w['phase'] is String) w];
    final from = ws.lastIndexWhere((w) => w['phase'] == 'live') + 1;
    for (var i = ws.length - 1; i >= from; i--) {
      final w = ws[i];
      if ((w['phase'] == 'done' || w['phase'] == 'park') && w['wrap'] is Map) return (w['wrap'] as Map).cast<String, dynamic>();
    }
    return null;
  }

  static List<Map<String, dynamic>> chanLegs(List wraps) {
    final ws = [
      for (final w in wraps)
        if (w is Map && w['phase'] is String && w['wrap'] is Map && (w['wrap'] as Map)['id'] is String) w
    ];
    final tail = ws.sublist(ws.lastIndexWhere((w) => w['phase'] == 'live') + 1);
    final handed = tail.indexWhere((w) => w['phase'] == 'done' || w['phase'] == 'park');
    if (handed < 0) return const [];
    final legs = tail.skip(handed + 1).where((w) => w['phase'] == 'done' || w['phase'] == 'park').toList();
    return [
      for (final w in legs)
        if (w['phase'] == 'done' || identical(w, legs.last)) (w['wrap'] as Map).cast<String, dynamic>()
    ];
  }

  static bool claimEnded(Object? phase, List wraps) {
    if (phase is String) return phase != 'live' && phase != 'bg';
    final last = wraps.lastWhere((w) => w is Map && w['phase'] is String, orElse: () => null);
    return last is Map && (last['phase'] == 'done' || last['phase'] == 'park');
  }

  Future<({bool ended, String? ctl})> _claimCtl(String run, EventSigner signer, String? anonPk) async {
    String? ctl;
    try {
      final res = await api.claimChanRun(signer, run);
      final wraps = res.data['wraps'];
      if (wraps is! List) return (ended: false, ctl: null);
      if (claimEnded(res.data['phase'], wraps)) return (ended: true, ctl: null);
      for (final w in wraps.reversed) {
        if (w is! Map || w['phase'] != 'live' || w['wrap'] is! Map) continue;
        final r = await readRunWrap(NostrEvent.fromJson((w['wrap'] as Map).cast<String, dynamic>()), signer, anonPk: anonPk);
        if (r.run == run) ctl = r.ctl;
        break;
      }
    } catch (_) {
      return (ended: false, ctl: null);
    }
    return (ended: false, ctl: ctl);
  }

  final Map<String, Future<({bool ended, String? ctl})>> _sealedCtl = {};

  Future<({bool ended, String label, String progress, List<Map<String, dynamic>>? plan, bool last})?> openSealedRun(
      String run, Map sealed, EventSigner signer, {String? anonPk}) async {
    final label = sealed['label'];
    final progress = sealed['progress'];
    if (label is! String || progress is! String) return null;
    String? ctl = _chanRuns[run]?.ctl;
    if (ctl == null) {
      final key = '${signer.pubkey}:$run';
      var pending = _sealedCtl[key];
      if (pending == null) {
        pending = _claimCtl(run, signer, anonPk);
        _sealedCtl[key] = pending;
      }
      if (_sealedCtl.length > 50) {
        final first = _sealedCtl.keys.first;
        _sealedCtl.removeWhere((k, _) => k == first);
      }
      final got = await pending;
      if (got.ended || got.ctl == null) _sealedCtl.removeWhere((k, _) => k == key);
      _holdCtl(run, signer.pubkey, got.ended ? null : got.ctl);
      if (got.ended) return (ended: true, label: '', progress: '', plan: null, last: false);
      ctl = got.ctl;
    }
    if (ctl == null || !RegExp(r'^[0-9a-f]{64}$').hasMatch(ctl)) return null;
    final c = hexToBytes(ctl);
    Future<String> open(String blob) async {
      if (blob.isEmpty) return '';
      for (final dir in const ['s2c', 'c2s']) {
        try {
          return await channelControlOpen(c: c, dir: dir, run: run, userPk: signer.pubkey, blob: blob);
        } on ChannelError {
          continue;
        }
      }
      return '';
    }
    Object? o;
    try {
      o = jsonDecode(await open(progress));
    } catch (_) {
      o = null;
    }
    final m = o is Map ? o : const {};
    return (
      ended: false,
      label: await open(label),
      progress: m['p'] is String ? m['p'] as String : '',
      plan: m['plan'] is List ? planOf(m['plan']) : null,
      last: m['f'] == 1,
    );
  }

  Future<String> _steerFrom(String run, String text, EventSigner signer, String? anonPk, {bool sealed = false}) async {
    final ch = channels;
    if (ch == null || chanOffered == false || (!chanSeen && !sealed)) return 'lost';
    final got = await _claimCtl(run, signer, anonPk);
    final ctl = got.ctl;
    if (ctl == null) return 'lost';
    try {
      final link = await ch.take(signer);
      final answered = link.events
          .firstWhere((ev) => ev.body['run'] == run && (ev.type == ChannelType.accept || ev.type == ChannelType.error))
          .timeout(const Duration(seconds: 12));
      await link.send(ChannelType.join, {'run': run, 'c': ctl});
      if ((await answered).type != ChannelType.accept) {
        link.close();
        return 'lost';
      }
      final view = _chanRuns.putIfAbsent(run, () => ChanRunView(run));
      view.ctl = ctl;
      _holdCtl(run, signer.pubkey, ctl);
      view.link = link;
      return await _steerOn(link, run, text);
    } catch (_) {
      return 'lost';
    }
  }

  static const heldMax = 8;
  static const heldSend = 4;
  static const heldBytes = 96 * 1024;
  final Map<String, List<NostrEvent>> _held = {};

  void holdWraps(String convId, List<NostrEvent> events) {
    final list = [...?_held[convId], ...events];
    _held[convId] =
        list.length > heldMax ? list.sublist(list.length - heldMax) : list;
  }

  List<NostrEvent> heldHistory(String convId) {
    final list = _held[convId] ?? const <NostrEvent>[];
    final out = <NostrEvent>[];
    var bytes = 0;
    for (var i = list.length - 1; i >= 0 && out.length < heldSend; i--) {
      bytes += list[i].content.length;
      if (bytes > heldBytes) break;
      out.insert(0, list[i]);
    }
    return out;
  }

  static ({String? thinking, String body}) splitThinking(String text) {
    for (final tag in const ['think', 'thinking', 'reasoning']) {
      final m = RegExp(r'^\s*<' '$tag' r'>([\s\S]*?)</' '$tag' r'>\s*',
              caseSensitive: false)
          .firstMatch(text);
      if (m != null) {
        return (thinking: m.group(1)!.trim(), body: text.substring(m.end));
      }
    }
    return (thinking: null, body: text);
  }

  static const int estTypicalOut = 400;
  static const int estLongOut = 1600;

  static const int nominalTurnIn = 3000;
  static const int nominalTurnOut = 700;

  static double? estMeteredCredits(Map<String, dynamic> model, int inTok,
      int outTok, int calls, double usdPerCredit) {
    final pin = (model['inUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pout = (model['outUsdPerMTok'] as num?)?.toDouble() ?? 0;
    if (pin <= 0 || pout <= 0 || usdPerCredit <= 0) return null;
    final cached = (model['cacheReadUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pcr = cached > 0 ? cached : pin * 0.1;
    final legs = calls < 1 ? 1 : calls;
    final usd = (inTok * pin + inTok * (legs - 1) * pcr + outTok * legs * pout) /
        1e6;
    return usd / usdPerCredit;
  }

  static double? nominalTurnCredits(
      Map<String, dynamic> model, Map<String, dynamic>? pricing) {
    final usd = (pricing?['usdPerCredit'] as num?)?.toDouble() ?? 0;
    final spend =
        estMeteredCredits(model, nominalTurnIn, nominalTurnOut, 1, usd);
    if (spend == null) return null;
    final floor = (pricing?['minChargeCredits'] as num?)?.toDouble() ?? 0;
    return spend < floor ? floor : spend;
  }

  static (double, double)? nominalTurnRange(
      Map<String, dynamic> model, Map<String, dynamic>? pricing) {
    final usd = (pricing?['usdPerCredit'] as num?)?.toDouble() ?? 0;
    final low = estMeteredCredits(model, nominalTurnIn, estTypicalOut, 1, usd);
    final high = estMeteredCredits(model, nominalTurnIn, estLongOut, 1, usd);
    if (low == null || high == null) return null;
    final floor = (pricing?['minChargeCredits'] as num?)?.toDouble() ?? 0;
    return (low < floor ? floor : low, high < floor ? floor : high);
  }

  static int _estInt(Object? v) => v is num ? v.toInt() : 0;

  static Map<String, dynamic> _estMap(Object? v) =>
      v is Map ? Map<String, dynamic>.from(v) : const <String, dynamic>{};

  static Map<String, dynamic> estBudgets(Map<String, dynamic>? pricing) =>
      _estMap(pricing?['estimate']);

  static int estTokens(num chars, Map<String, dynamic> b) {
    final per = _estInt(b['charsPerToken']) > 0 ? _estInt(b['charsPerToken']) : 4;
    return chars <= 0 ? 0 : (chars / per).ceil();
  }

  static const contextSizes = ['short', 'standard', 'long'];

  static String contextSizeOf(Conversation? conv) =>
      Conversation.contextSizeOf(conv?.contextSize);

  static Map<String, dynamic> _estSizesIn(Map<String, dynamic> b) {
    final sizes = _estMap(_estMap(b['history'])['sizes']);
    return contextSizes.every((s) => _estMap(sizes[s]).isNotEmpty)
        ? sizes
        : const <String, dynamic>{};
  }

  static Map<String, dynamic> estSizes(Map<String, dynamic>? pricing) =>
      _estSizesIn(estBudgets(pricing));

  static String? contextOption(Conversation? conv, Map<String, dynamic>? pricing) {
    final size = contextSizeOf(conv);
    return size == 'standard' || estSizes(pricing).isEmpty ? null : size;
  }

  static ({int turns, int chars, int turnChars})? estSize(
      Map<String, dynamic>? pricing, String size) {
    final row = _estMap(estSizes(pricing)[size]);
    if (row.isEmpty) return null;
    return (
      turns: _estInt(row['turns']),
      chars: _estInt(row['chars']),
      turnChars: _estInt(row['turnChars'])
    );
  }

  static Map<String, dynamic> compactBudget(Map<String, dynamic>? pricing) =>
      _estMap(estBudgets(pricing)['compact']);

  static ChanSummary? summaryOf(List<ChatMessage> list) {
    for (var i = list.length - 1; i >= 0; i--) {
      final s = list[i].chanSummary;
      if (list[i].role == ChatRole.bot && s != null && s.text.isNotEmpty) return s;
      if (list[i].role == ChatRole.self && (list[i].seed ?? '').isNotEmpty) break;
    }
    return null;
  }

  static int estSummaryChars(List<ChatMessage> list, Map<String, dynamic>? pricing) {
    final s = summaryOf(list);
    return s == null ? 0 : s.text.length + _estInt(compactBudget(pricing)['headChars']);
  }

  static List<EstTurnText> estSendableOf(List<ChatMessage> list) => [
        for (final m in list)
          if ((m.role == ChatRole.self || m.role == ChatRole.bot) &&
              m.content.isNotEmpty)
            (bot: m.role == ChatRole.bot, text: m.content),
      ];

  static List<EstTurnText> estHistoryOf(List<ChatMessage> list) {
    final upto = summaryOf(list)?.upto ?? 0;
    return [
      for (final m in list)
        if ((m.role == ChatRole.self || m.role == ChatRole.bot) &&
            m.content.isNotEmpty &&
            !(upto > 0 && m.at.millisecondsSinceEpoch <= upto))
          (bot: m.role == ChatRole.bot, text: m.content),
    ];
  }

  static ({int chars, List<EstTurnText> kept, int dropped}) estWindow(
      List<EstTurnText> history, Map<String, dynamic> b,
      {String size = 'standard'}) {
    final h = _estMap(b['history']);
    if (h.isEmpty) {
      return (
        chars: history.fold(0, (n, x) => n + x.text.length),
        kept: history,
        dropped: 0
      );
    }
    final sized = _estMap(_estSizesIn(b)[size]);
    int pick(String key) => _estInt(sized[key] is num ? sized[key] : h[key]);
    final turns = pick('turns');
    final turnChars = pick('turnChars');
    final recent = history.length > turns
        ? history.sublist(history.length - turns)
        : history;
    var budget = pick('chars');
    var chars = 0;
    final kept = <EstTurnText>[];
    for (var i = recent.length - 1; i >= 0; i--) {
      if (budget < _estInt(h['turnMinChars'])) break;
      final len = math.min(recent[i].text.length,
          math.min(turnChars, budget));
      budget -= len;
      chars += len;
      kept.insert(0, recent[i]);
    }
    return (chars: chars, kept: kept, dropped: history.length - kept.length);
  }

  static RegExp? _estPattern(Map<String, dynamic> b, String name) {
    final src = _estMap(b['patterns'])[name];
    return src is String && src.isNotEmpty
        ? RegExp(src, caseSensitive: false)
        : null;
  }

  static List<String> estUrls(String text, Map<String, dynamic> b, String bare,
      String attached, int max) {
    final out = <String>[];
    void add(String? u) {
      if (u != null && !out.contains(u) && out.length < max) out.add(u);
    }

    for (final m in _estPattern(b, attached)?.allMatches(text) ??
        const <RegExpMatch>[]) {
      add(m.group(1));
    }
    for (final m
        in _estPattern(b, bare)?.allMatches(text) ?? const <RegExpMatch>[]) {
      add(m.group(0));
    }
    return out;
  }

  static int estLinks(String text, Map<String, dynamic> b,
      [List<EstTurnText> kept = const []]) {
    final all = _estPattern(b, 'link');
    final skip = _estPattern(b, 'linkSkip');
    final max = _estInt(_estMap(b['links'])['pages']);
    final out = <String>[];
    void scan(String body) {
      for (final m in all?.allMatches(body) ?? const <RegExpMatch>[]) {
        if (out.length >= max) break;
        final url = m.group(0)!.replaceFirst(RegExp(r'[.,;:!?]+$'), '');
        if (skip != null && skip.hasMatch(url)) continue;
        if (!out.contains(url)) out.add(url);
      }
    }

    scan(text);
    final back = _estInt(_estMap(b['links'])['back']);
    final asked = [
      for (final x in kept)
        if (!x.bot && x.text.isNotEmpty) x.text
    ];
    for (var i = asked.length - 1, seen = 0;
        i >= 0 && seen < back && out.length < max;
        i--, seen++) {
      scan(asked[i]);
    }
    return out.length;
  }

  static ({int images, int videos}) estMedia(String wire, List<EstTurnText> kept,
      Map<String, dynamic>? model, Map<String, dynamic> b) {
    final canSee = model == null || model['vision'] == true;
    if (!canSee) return (images: 0, videos: 0);
    final maxImages = _estInt(b['maxImages']);
    final video = _estMap(b['video']);
    final maxVideos = _estInt(video['max']);
    final shown = estUrls(wire, b, 'image', 'attachedImage', maxImages).length;
    final clips = estUrls(wire, b, 'video', 'attachedVideo', maxVideos).length;
    final watches = model != null && model['video'] == true;
    final frames = !watches && clips > 0
        ? math.min(_estInt(video['frames']), maxImages - shown)
        : 0;
    var room = maxImages - shown - frames;
    var videoRoom = watches ? maxVideos - clips : 0;
    var images = shown + frames;
    var videos = watches ? clips : 0;
    final asked = kept.where((h) => !h.bot).toList();
    final turns = _estInt(b['visionHistoryTurns']);
    final recent = (asked.length > turns
            ? asked.sublist(asked.length - turns)
            : asked)
        .reversed
        .toList();
    for (var i = 0; i < recent.length && (room > 0 || videoRoom > 0); i++) {
      final pics = math.min(room,
          estUrls(recent[i].text, b, 'image', 'attachedImage', maxImages).length);
      final films = math.min(
          videoRoom,
          watches
              ? estUrls(recent[i].text, b, 'video', 'attachedVideo', maxVideos)
                  .length
              : 0);
      room -= pics;
      videoRoom -= films;
      images += pics;
      videos += films;
    }
    return (images: images, videos: videos);
  }

  static ({int system, int chars, int index, int extras, int kept, int dropped})
      _estShare(String wire, List<EstTurnText> history,
          Map<String, dynamic>? model, bool web, Map<String, dynamic> b,
          String size) {
    final tier = model == null ? 'standard' : 'pro';
    final win = estWindow(history, b, size: size);
    final media = estMedia(wire, win.kept, model, b);
    final video = _estMap(b['video']);
    final recall = _estMap(b['recall']);
    final index = model != null && win.dropped > 0
        ? math.min(win.dropped, _estInt(recall['indexMax'])) *
            _estInt(recall['lineChars'])
        : 0;
    final extras = media.images * _estInt(b['imageTokens']) +
        media.videos *
            _estInt(video['seconds']) *
            _estInt(video['tokensPerSecond']) +
        estLinks(wire, b, win.kept) * estTokens(_estInt(_estMap(b['links'])['chars']), b) +
        (web ? _estInt(_estMap(b['webTokens'])[tier]) : 0);
    return (
      system: _estInt(_estMap(b['systemTokens'])[tier]) + _estInt(b['scaffoldTokens']),
      chars: win.chars,
      index: index,
      extras: extras,
      kept: win.kept.length,
      dropped: win.dropped,
    );
  }

  static ({int tokens, int dropped}) estInput(String wire,
      List<EstTurnText> history, Map<String, dynamic>? model, bool web,
      Map<String, dynamic> b,
      {int held = 0, String size = 'standard', int summary = 0}) {
    final share = _estShare(wire, history, model, web, b, size);
    final tokens = share.system +
        estTokens(wire.length + share.chars + held + share.index + math.max(0, summary), b) +
        share.extras;
    return (tokens: tokens, dropped: share.dropped);
  }

  static ContextUse contextUse({
    required String text,
    String wireText = '',
    List<ChatMessage> messages = const [],
    Conversation? conv,
    Map<String, dynamic>? pinned,
    int held = 0,
    bool web = false,
    Map<String, dynamic>? pricing,
  }) {
    final b = estBudgets(pricing);
    final model = catalogModel(pinned, pricing);
    final wire = wireText.isEmpty ? text : wireText;
    final share = _estShare(
        wire, estHistoryOf(messages), model, web, b, contextSizeOf(conv));
    final draft = math.min(text.length, wire.length);
    final parts = <String, int>{
      'system': share.system,
      'standing': estTokens(wire.length - draft, b),
      'summary': estTokens(estSummaryChars(messages, pricing), b),
      'messages': estTokens(share.chars + share.index, b),
      'files': estTokens(held, b),
      'message': estTokens(draft, b),
      'extras': share.extras,
    };
    final used = parts.values.fold(0, (n, x) => n + x);
    final own = _estInt(model?['context']);
    final standard = _estInt(pricing?['standardContext']);
    final limit = own > 0
        ? own
        : (standard > 0 ? standard : WireLimits.standardContext);
    return (
      parts: parts,
      used: used,
      limit: limit,
      percent: (used * 100 / limit).round().clamp(0, 100),
      kept: share.kept,
      outside: math.max(0, estSendableOf(messages).length - share.kept),
    );
  }

  static CompactPlan? compactPlan(
      List<ChatMessage> messages, Map<String, dynamic>? pricing,
      {bool threaded = true, String? seed}) {
    final c = compactBudget(pricing);
    if (c.isEmpty) return null;
    final got = ChanHistory.foldable(messages,
        keep: _estInt(c['keep']), threaded: threaded, seed: seed);
    final rows = got.rows;
    final most = _estInt(c['maxRows']);
    return (
      fold: most > 0 && rows.length > most
          ? rows.sublist(0, most)
          : rows,
      summary: got.summary,
      foldable: rows.length,
      minRows: math.max(1, _estInt(c['minRows'])),
    );
  }

  static double? estPrice(Map<String, dynamic> rates, int inTok, int outTok,
      int legs, bool cached) {
    final pin = (rates['inUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pout = (rates['outUsdPerMTok'] as num?)?.toDouble() ?? 0;
    if (pin <= 0 || pout <= 0) return null;
    final read = (rates['cacheReadUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pcr = read > 0 ? read : pin * 0.1;
    final n = legs < 1 ? 1 : legs;
    return (inTok * pin +
            inTok * (n - 1) * (cached ? pcr : pin) +
            outTok * n * pout +
            outTok * n * (n - 1) / 2 * pin) /
        1e6;
  }

  static double _lookups(Map<String, dynamic> rates, int stepTokens, int inTok, int outTok, int rounds, bool cached) {
    if (rounds < 1 || rates['looksUp'] != true) return 0;
    final pin = (rates['inUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pout = (rates['outUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final read = (rates['cacheReadUsdPerMTok'] as num?)?.toDouble() ?? 0;
    final pcr = read > 0 ? read : pin * 0.1;
    return (inTok * rounds * (cached ? pcr : pin) +
            (outTok + stepTokens) * rounds * (rounds + 1) / 2 * pin +
            outTok * rounds * pout) /
        1e6;
  }

  static double _sizeScale(Map<String, dynamic> work, int files) {
    final size = _estMap(work['size']);
    double rate(String key) => (size[key] as num?)?.toDouble() ?? 0;
    final usual = rate('files');
    if (files <= 0 || usual <= 0) return 1;
    final scale = 1 + rate('step') * math.log(files / usual) / math.ln2;
    final low = rate('low') > 0 ? rate('low') : 1.0;
    final high = rate('high') > 0 ? rate('high') : 1.0;
    return math.min(high, math.max(low, scale));
  }

  static ({double low, double high, double mid}) _workCalls(
      Map<String, dynamic> work, int repos, [List<int> sizes = const []]) {
    final scales = [
      for (var i = 0; i < math.max(1, repos); i++) _sizeScale(work, i < sizes.length ? sizes[i] : 0)
    ]..sort((a, b) => b.compareTo(a));
    final more = scales.skip(1).fold(0.0, (n, x) => n + x);
    final low = _estInt(work['lowCalls']) * scales.first + more * _estInt(work['addLowCalls']);
    final high = _estInt(work['highCalls']) * scales.first + more * _estInt(work['addHighCalls']);
    return (low: low, high: high, mid: (low + high) / 2);
  }

  static int _workTree(Map<String, dynamic> agent, Map<String, dynamic> work, int repos, List<int> sizes) {
    final entries = _estInt(work['treeEntries']);
    if (entries <= 0 || !sizes.any((n) => n > 0)) return _estInt(agent['treeTokens']);
    final each = math.max(60, entries ~/ math.max(1, repos));
    var listed = 0;
    for (var i = 0; i < repos; i++) {
      final n = i < sizes.length ? sizes[i] : 0;
      listed += math.min(n > 0 ? n : each, each);
    }
    return listed * _estInt(work['treeEntryTokens']);
  }

  static double _workCap(Map<String, dynamic> model, Map<String, dynamic> work, int start) {
    final most = _estInt(work['maxTokens']);
    final context = (model['context'] as num?)?.toDouble() ?? 0;
    return math.max(
        start.toDouble(),
        math.min(most > 0 ? most.toDouble() : double.infinity,
            context > 0 ? context * 0.8 : double.infinity));
  }

  static double _workPrice(Map<String, dynamic> model, Map<String, dynamic> work,
      int start, double out, int calls, bool cached) {
    double rate(String key) => (model[key] as num?)?.toDouble() ?? 0;
    final pin = rate('inUsdPerMTok');
    final read = !cached
        ? pin
        : (rate('cacheReadUsdPerMTok') > 0 ? rate('cacheReadUsdPerMTok') : pin * 0.1);
    final wrote = cached && rate('cacheWriteUsdPerMTok') > 0
        ? rate('cacheWriteUsdPerMTok')
        : pin;
    final step = _estInt(work['stepTokens']);
    final cap = _workCap(model, work, start);
    var kept = 0.0;
    for (var i = 2; i <= calls; i++) {
      kept += math.min((start + (i - 2) * step).toDouble(), cap);
    }
    return ((start + (calls - 1) * step) * wrote +
            kept * read +
            calls * out * rate('outUsdPerMTok')) /
        1e6;
  }

  static double _quantile(List<double> list, double q) {
    final sorted = [...list]..sort();
    final at = (sorted.length - 1) * q;
    final below = at.floor();
    final next = math.min(below + 1, sorted.length - 1);
    return sorted[below] + (sorted[next] - sorted[below]) * (at - below);
  }

  static const repoJobsMax = 24;
  static const _repoJobsUsed = 12;

  static ({double low, double high, double rate}) _workLearned(
      Map<String, dynamic> work, int repos, List<RepoJob> jobs, List<int> sizes) {
    final mine = _workCalls(work, repos, sizes);
    final calls = <double>[];
    final rates = [1.0];
    for (final j in jobs.skip(math.max(0, jobs.length - _repoJobsUsed))) {
      if (j.calls <= 0 || j.repos <= 0) continue;
      calls.add(j.calls / (_workCalls(work, j.repos).mid * (j.size > 0 ? j.size : 1)));
      if (j.cost > 0 && j.pred > 0) rates.add(j.cost / j.pred);
    }
    final share = calls.length / (calls.length + 3);
    double blend(double usual, double q) =>
        calls.isEmpty ? usual : usual * (1 - share) + _quantile(calls, q) * share;
    return (
      low: blend(mine.low / mine.mid, 0.2),
      high: blend(mine.high / mine.mid, 0.85),
      rate: _quantile(rates, 0.5).clamp(1 / 3, 3.0).toDouble()
    );
  }

  static Map<String, dynamic>? _workBudget(Map<String, dynamic> b) {
    final work = _estMap(_estMap(b['agent'])['work']);
    final low = _estInt(work['lowCalls']);
    return low > 0 && _estInt(work['highCalls']) >= low ? work : null;
  }

  static bool pricesWholeTask(Map<String, dynamic>? pricing) => _workBudget(estBudgets(pricing)) != null;

  static List<RepoSize> repoSizesOf(Object? raw) => [
        for (final r in (raw is List ? raw : const []).take(repoSizesMax))
          if (r is Map && r['repo'] is String && (r['repo'] as String).isNotEmpty && r['files'] is num && (r['files'] as num) > 0)
            (repo: r['repo'] as String, host: r['host'] is String ? r['host'] as String : '', files: (r['files'] as num).toInt())
      ];

  static const repoSizesMax = 60;

  void _noteRepoWork(PreparedTurn prepared, Map<String, dynamic> data, TurnResult res) {
    final note = onRepoWork;
    final raw = data['job'];
    if (note == null || raw is! Map) return;
    final sizes = repoSizesOf(raw['sizes']);
    final over = data['background'] == null &&
        (res.resumeToken ?? '').isEmpty &&
        data['pendingTool'] == null &&
        res.ask == null &&
        res.proposal == null &&
        !res.failed &&
        !res.truncated &&
        data['stopped'] != true;
    int whole(String key) => raw[key] is num ? (raw[key] as num).toInt() : 0;
    final job = !over
        ? null
        : repoJob(
            modelKey: raw['model'] is String ? raw['model'] as String : null,
            repos: whole('repos'),
            calls: whole('calls'),
            cost: raw['credits'] is num ? (raw['credits'] as num).toDouble() : 0,
            sizes: [for (final s in sizes) s.files],
            pricing: pricingNow?.call());
    try {
      note(prepared.conv, sizes, job, res.wireId ?? '');
    } catch (_) {}
  }

  static RepoJob? repoJob(
      {required String? modelKey,
      required int repos,
      required int calls,
      required double cost,
      List<int> sizes = const [],
      Map<String, dynamic>? pricing}) {
    final b = estBudgets(pricing);
    final work = _workBudget(b);
    final usd = (pricing?['usdPerCredit'] as num?)?.toDouble() ?? 0;
    final model = modelKey == null ? null : catalogModel({'key': modelKey}, pricing);
    if (work == null || model == null || usd <= 0 || calls < 2 || repos < 1 || cost <= 0 ||
        estPrice(model, 1, 1, 1, false) == null) {
      return null;
    }
    final agent = _estMap(b['agent']);
    final reasons = model['reasoning'] == true;
    final start = _estInt(_estMap(b['systemTokens'])['pro']) +
        _estInt(b['scaffoldTokens']) +
        _estInt(agent['toolTokens']) +
        _workTree(agent, work, repos, sizes);
    final out = (_estInt(b[reasons ? 'reasoningOutTokens' : 'typicalOutTokens']) +
            _estInt(b[reasons ? 'reasoningLongOutTokens' : 'longOutTokens'])) /
        2;
    final pred = _workPrice(model, work, start, out, calls, model['cachesLegs'] == true) / usd;
    double round(double v) => (v * 1000).round() / 1000;
    return (
      at: DateTime.now().millisecondsSinceEpoch,
      calls: calls,
      repos: repos,
      cost: round(cost),
      pred: round(pred),
      size: round(_workCalls(work, repos, sizes).mid / _workCalls(work, repos).mid)
    );
  }

  static ({double low, double high, double max, double firm})? estTurn(
      {required String wire,
      required List<EstTurnText> history,
      Map<String, dynamic>? model,
      bool web = false,
      int calls = 1,
      bool agent = false,
      int repos = 0,
      int held = 0,
      String size = 'standard',
      int summary = 0,
      List<RepoJob> jobs = const [],
      List<int> sizes = const [],
      int done = 0,
      Map<String, dynamic>? pricing}) {
    final b = estBudgets(pricing);
    final cached = model != null && model['cachesLegs'] == true;
    final floor = (pricing?['minChargeCredits'] as num?)?.toDouble() ?? 0;
    final input = estInput(wire, history, model, web, b,
        held: held, size: size, summary: summary);
    final agentBudget = _estMap(b['agent']);
    final look = web && !agent ? _estMap(b['webMore']) : const <String, dynamic>{};
    double looked(Map<String, dynamic> rates, int out, String rounds, bool cached) =>
        _lookups(rates, _estInt(look['stepTokens']), input.tokens, out, _estInt(look[rounds]), cached);
    int typicalOf(bool reasons, int ceiling) => math.min(
        ceiling,
        reasons
            ? _estInt(b['reasoningOutTokens'])
            : _estInt(b['typicalOutTokens']));
    int longOf(bool reasons, int ceiling) {
      final long = reasons
          ? _estInt(b['reasoningLongOutTokens'])
          : _estInt(b['longOutTokens']);
      return math.min(
          ceiling, long > 0 ? long : typicalOf(reasons, ceiling));
    }

    if (model == null) {
      final usd = (pricing?['standardUsdPerCredit'] as num?)?.toDouble() ?? 0;
      final routes = [
        for (final r in (pricing?['standardRoutes'] as List?) ?? const [])
          if (r is Map && estPrice(_estMap(r), 1, 1, 1, false) != null)
            _estMap(r),
      ];
      if (routes.isEmpty || usd <= 0) return null;
      final general = routes.where((r) => r['task'] == 'general').toList();
      final usual = general.isNotEmpty ? general : routes;
      double priced(Map<String, dynamic> r, int out) =>
          estPrice(r, input.tokens, out, 1, false)! / usd;
      final low = math.max(
          floor,
          usual
              .map((r) => priced(
                  r, typicalOf(r['reasoning'] == true, _estInt(r['maxTokens']))))
              .reduce(math.min));
      double long(Map<String, dynamic> r) =>
          priced(r, longOf(r['reasoning'] == true, _estInt(r['maxTokens'])));
      double whole(Map<String, dynamic> r) => priced(r, _estInt(r['maxTokens']));
      double more(Map<String, dynamic> r, String rounds) =>
          looked(r, typicalOf(r['reasoning'] == true, _estInt(r['maxTokens'])), rounds, r['cachesLegs'] == true) / usd;
      final high = math.max(low, usual.map((r) => long(r) + more(r, 'longCalls')).reduce(math.max));
      final max = math.max(high, routes.map((r) => whole(r) + more(r, 'calls')).reduce(math.max));
      final firm = math.max(low, math.max(usual.map(long).reduce(math.max), routes.map(whole).reduce(math.max)));
      return (low: low, high: high, max: max, firm: firm);
    }
    final usd = (pricing?['usdPerCredit'] as num?)?.toDouble() ?? 0;
    if (usd <= 0 || estPrice(model, 1, 1, 1, false) == null) return null;
    final ceiling = _estInt(model['outTokens']) > 0
        ? _estInt(model['outTokens'])
        : _estInt(b['typicalOutTokens']);
    final reasons = model['reasoning'] == true;
    int legsOf(String key) =>
        _estInt(agentBudget[key]) > 0 ? _estInt(agentBudget[key]) : 1;
    final lowLegs = agent ? legsOf('typicalCalls') : calls;
    final longLegs = agent
        ? (_estInt(agentBudget['longCalls']) > 0
            ? _estInt(agentBudget['longCalls'])
            : lowLegs)
        : calls;
    final maxLegs = agent
        ? legsOf('calls')
        : calls +
            (input.dropped > 0 ? _estInt(_estMap(b['recall'])['calls']) : 0);
    final workIn = input.tokens +
        (agent
            ? _estInt(agentBudget['toolTokens']) +
                _estInt(agentBudget['treeTokens'])
            : 0);
    final low = math.max(
        floor,
        estPrice(model, workIn, typicalOf(reasons, ceiling), lowLegs, cached)! /
            usd);
    final long = estPrice(model, workIn, longOf(reasons, ceiling), longLegs, cached)! / usd;
    final high = math.max(low, long + looked(model, typicalOf(reasons, ceiling), 'longCalls', cached) / usd);
    final most = estPrice(
            model,
            input.tokens + (agent ? _estInt(agentBudget['inTokens']) : 0),
            ceiling,
            maxLegs,
            cached)! /
        usd;
    final max = math.max(high, most + looked(model, typicalOf(reasons, ceiling), 'calls', cached) / usd);
    final work = agent && repos > 0 ? _workBudget(b) : null;
    if (work != null) {
      final learned = _workLearned(work, repos, jobs, sizes);
      final mid = _workCalls(work, repos, sizes).mid;
      final begin = input.tokens + _estInt(agentBudget['toolTokens']) + _workTree(agentBudget, work, repos, sizes);
      final from = done > 0
          ? math.min((begin + done * _estInt(work['stepTokens'])).toDouble(), _workCap(model, work, begin)).round()
          : begin;
      final allLow = (mid * learned.low).round();
      final allHigh = (mid * learned.high).round();
      final lowN = done > 0 ? math.max(2, allLow - done) : math.max(1, allLow);
      final highN = done > 0 ? math.max(lowN + 2, allHigh - done) : math.max(lowN + 1, allHigh);
      double priced(int n, int out) =>
          _workPrice(model, work, from, out.toDouble(), n, cached) * learned.rate / usd;
      final workLow = math.max(floor, priced(lowN, typicalOf(reasons, ceiling)));
      final workHigh = math.max(workLow, priced(highN, longOf(reasons, ceiling)));
      final top = math.max(workHigh, most);
      return (low: workLow, high: workHigh, max: top, firm: top);
    }
    final repo = _estMap(agentBudget['repo']);
    final lowCalls = _estInt(repo['lowCalls']);
    final highCalls = _estInt(repo['highCalls']);
    if (!agent || repos <= 0 || lowCalls <= 0 || highCalls <= 0) {
      return (low: low, high: high, max: max, firm: math.max(low, math.max(long, most)));
    }
    final int lowN = lowCalls + (repos - 1) * math.max(0, _estInt(repo['addLowCalls']));
    final int highN = highCalls + (repos - 1) * math.max(0, _estInt(repo['addHighCalls']));
    final int stepTokens = math.max(0, _estInt(repo['stepTokens']));
    final int carrySteps = math.max(0, _estInt(repo['carrySteps']));
    int carried(int n) {
      var steps = 0;
      for (var i = 2; i <= n; i++) {
        steps += math.min(i - 1, carrySteps);
      }
      return steps * stepTokens;
    }

    final pin = (model['inUsdPerMTok'] as num).toDouble();
    double priced(int n, int out) =>
        (estPrice(model, workIn, out, n, cached)! + carried(n) * pin / 1e6) / usd;
    final repoLow = math.max(floor, priced(lowN, typicalOf(reasons, ceiling)));
    final repoHigh = math.max(repoLow, priced(highN, longOf(reasons, ceiling)));
    final repoMax = math.max(repoHigh, max);
    return (low: repoLow, high: repoHigh, max: repoMax, firm: repoMax);
  }

  static String estimateLine(CostEstimate e) {
    final pro = e.tier == 'pro';
    if (e.unpriced) {
      return pro
          ? t('— Pro credits (price unavailable right now)')
          : t('— Standard credits (price unavailable right now)');
    }
    if (!e.metered) {
      if (pro) {
        final low = creditAmount(e.low, false);
        final high = creditAmount(e.high, false);
        return low == high
            ? t('About {n} Pro credits', {'n': low})
            : t('About {low}–{high} Pro credits', {'low': low, 'high': high});
      }
      return e.low == 1
          ? t('1 Standard credit')
          : t('{n} Standard credits', {'n': figure(e.low.round())});
    }
    final low = creditAmount(e.low, true);
    final high = creditAmount(e.high, true);
    final max = creditAmount(e.max >= 1 ? e.max.ceilToDouble() : e.max, true);
    final same = low == high;
    if (max == high) {
      if (pro) {
        return same
            ? t('About {n} Pro credits', {'n': low})
            : t('About {low}–{high} Pro credits', {'low': low, 'high': high});
      }
      return same
          ? t('{n} Standard credits', {'n': low})
          : t('About {low}–{high} Standard credits', {'low': low, 'high': high});
    }
    if (pro) {
      return same
          ? t('About {n} Pro credits (up to {max})', {'n': low, 'max': max})
          : t('About {low}–{high} Pro credits (up to {max})',
              {'low': low, 'high': high, 'max': max});
    }
    return same
        ? t('About {n} Standard credits (up to {max})', {'n': low, 'max': max})
        : t('About {low}–{high} Standard credits (up to {max})',
            {'low': low, 'high': high, 'max': max});
  }

  static bool fromBot(NostrEvent seal, Map<String, dynamic> rumor,
          {String bot = NymbotConfig.botPubkey}) =>
      seal.pubkey == bot &&
      seal.kind == 13 &&
      rumor['pubkey'] == seal.pubkey &&
      schnorr.verifyEvent(seal);

  static CostEstimate generatorEstimate(Map<String, dynamic> media) {
    final credits = (media['credits'] as num?)?.toDouble() ?? 0;
    final max = (media['max'] as num?)?.toDouble() ?? credits;
    final high = max < credits ? credits : max;
    return (
      tier: 'pro',
      low: credits,
      high: high,
      max: high,
      firm: high,
      metered: false,
      unpriced: false
    );
  }

  static Map<String, dynamic>? catalogModel(
      Map<String, dynamic>? saved, Map<String, dynamic>? pricing) {
    final rows = pricing?['models'];
    if (saved == null || rows is! List) return saved;
    final aliases = pricing?['aliases'];
    Map<String, dynamic>? find(Object? key) {
      if (key == null) return null;
      for (final r in rows) {
        if (r is Map && r['key'] == key) return Map<String, dynamic>.from(r);
      }
      return null;
    }

    final row = find(saved['key']) ??
        (aliases is Map ? find(aliases[saved['key']]) : null);
    return row == null ? saved : {...saved, ...row};
  }

  static CostEstimate estimate(String text, Map<String, dynamic>? pinned,
      {Conversation? conv,
      bool hasRepos = false,
      int repos = 0,
      String wireText = '',
      List<EstTurnText> history = const [],
      int held = 0,
      int summary = 0,
      bool web = false,
      List<RepoJob> jobs = const [],
      List<int> sizes = const [],
      int done = 0,
      Map<String, dynamic>? pricing}) {
    // Each extra wrap is charged a credit.
    final size = contextSizeOf(conv);
    final wire = wireText.isEmpty ? text : wireText;
    final extra = WireLimits.partSurcharge(wire);
    final unpriced = pricing?['priceUnavailable'] == true;
    final model = catalogModel(pinned, pricing);
    if (model == null) {
      final std = unpriced
          ? null
          : estTurn(
              wire: wire,
              history: history,
              held: held,
              size: size,
              summary: summary,
              web: web,
              pricing: pricing);
      if (std != null) {
        return (
          tier: 'standard',
          low: std.low + extra,
          high: std.high + extra,
          max: std.max + extra,
          firm: std.firm + extra,
          metered: true,
          unpriced: false
        );
      }
      return (
        tier: 'standard',
        low: 1.0 + extra,
        high: 1.0 + extra,
        max: 1.0 + extra,
        firm: 1.0 + extra,
        metered: false,
        unpriced: unpriced
      );
    }
    final calls = hasRepos ? 1 : effortCalls(conv);
    final pro = unpriced
        ? null
        : estTurn(
            wire: wire,
            history: history,
            held: held,
            size: size,
            summary: summary,
            model: model,
            web: web,
            calls: calls,
            agent: hasRepos,
            repos: hasRepos ? repos : 0,
            jobs: jobs,
            sizes: sizes,
            done: done,
            pricing: pricing);
    if (pro != null) {
      return (
        tier: 'pro',
        low: pro.low + extra,
        high: pro.high + extra,
        max: pro.max + extra,
        firm: pro.firm + extra,
        metered: true,
        unpriced: false
      );
    }
    final bump = text.length > 4000 ? 2 : text.length > 1200 ? 1 : 0;
    final chatBase = (model['credits'] as num?)?.toInt() ?? 1;
    final chatMax = (model['max'] as num?)?.toInt() ?? chatBase;
    final base = hasRepos
        ? ((model['repoCredits'] as num?)?.toInt() ?? chatBase)
        : chatBase;
    final max =
        hasRepos ? ((model['repoMax'] as num?)?.toInt() ?? chatMax) : chatMax;
    final low = (base * calls + extra).toDouble();
    final scaled = ((max + bump) * calls + extra).toDouble();
    final firm = scaled < low ? low : scaled;
    final look = web && !hasRepos && model['looksUp'] == true
        ? _estMap(estBudgets(pricing)['webMore'])
        : const <String, dynamic>{};
    return (
      tier: 'pro',
      low: low,
      high: firm + base * _estInt(look['longCalls']),
      max: firm + base * _estInt(look['calls']),
      firm: firm,
      metered: false,
      unpriced: unpriced
    );
  }

  // Model calls per reply: careful plans first, deep also checks its answer.
  static const effortLevels = {'normal': 1, 'careful': 2, 'deep': 3};

  static const reconnects = 2;

  @visibleForTesting
  static int pendingRetries = 5;

  @visibleForTesting
  static Duration pendingWait = const Duration(seconds: 3);

  @visibleForTesting
  static Duration reconnectWait = const Duration(seconds: 2);

  static const busyWaits = [
    Duration(seconds: 4),
    Duration(seconds: 9),
    Duration(seconds: 16),
  ];

  static String effortOf(Conversation? conv) {
    final name = conv?.effort ?? 'normal';
    return effortLevels.containsKey(name) ? name : 'normal';
  }

  static int effortCalls(Conversation? conv) =>
      effortLevels[effortOf(conv)] ?? 1;

  static const knowledgeChunkMax = 1200;
  static const knowledgeSendCap = 5000;
  static const knowledgeFileCap = 24000;

  /// Marks where per-turn standing context ends so the worker can strip it from history.
  static const standingEnd = '[end of standing context]';

  static List<String> _terms(String text) => DocSearch.tokens(text);

  static const _termsKept = 2000;
  static final _passageTerms = <String, List<String>>{};

  static List<String> _termsOf(KnowledgeChunk chunk) {
    final text = '${chunk.heading} ${chunk.text}';
    final held = _passageTerms[text];
    if (held != null) return held;
    if (_passageTerms.length >= _termsKept) _passageTerms.clear();
    return _passageTerms[text] = _terms(text);
  }

  /// Splits a file on blank lines and headings; headings carry onto the passages beneath.
  static List<KnowledgeChunk> chunkFile(KnowledgeFile file) {
    final body = cutText(file.body, knowledgeFileCap);
    final name = file.name.isEmpty ? 'untitled' : file.name;
    final chunks = <KnowledgeChunk>[];
    var heading = '';
    var buffer = <String>[];
    var at = 0;

    void flush() {
      final text = buffer.join('\n\n').trim();
      buffer = [];
      if (text.isEmpty) return;
      chunks.add(KnowledgeChunk(
          file: name, at: at++, heading: heading, text: text));
    }

    for (final para in body.split(RegExp(r'\n\s*\n'))) {
      final block = para.trim();
      if (block.isEmpty) continue;
      final head =
          RegExp(r'^(#{1,6})\s+(.*)$').firstMatch(block.split('\n').first);
      if (head != null) {
        flush();
        heading = head.group(2)!.trim();
      }
      // An oversized paragraph is cut up rather than dropped.
      if (block.length > knowledgeChunkMax) {
        flush();
        for (var i = 0; i < block.length; i += knowledgeChunkMax) {
          final end = i + knowledgeChunkMax;
          buffer.add(block.substring(i, end > block.length ? block.length : end));
          flush();
        }
        continue;
      }
      if (buffer.join('\n\n').length + block.length > knowledgeChunkMax) {
        flush();
      }
      buffer.add(block);
    }
    flush();
    return chunks;
  }

  /// On-device BM25 over plain terms, deliberately not embeddings.
  static List<KnowledgeChunk> rankChunks(
      List<KnowledgeChunk> chunks, String query) {
    final want = _terms(query).toSet();
    if (want.isEmpty || chunks.isEmpty) return const [];
    const k = 1.2;
    const b = 0.75;
    final docs = chunks.map(_termsOf).toList();
    final lengths = docs.map((d) => d.length).toList();
    final avg = lengths.isEmpty
        ? 1.0
        : lengths.reduce((x, y) => x + y) / lengths.length;
    final df = <String, int>{};
    for (final doc in docs) {
      for (final term in doc.toSet()) {
        df[term] = (df[term] ?? 0) + 1;
      }
    }
    final scored = <({KnowledgeChunk chunk, double score})>[];
    for (var i = 0; i < chunks.length; i++) {
      final freq = <String, int>{};
      for (final term in docs[i]) {
        freq[term] = (freq[term] ?? 0) + 1;
      }
      var score = 0.0;
      for (final term in want) {
        final tf = freq[term] ?? 0;
        if (tf == 0) continue;
        final n = df[term] ?? 0;
        final idf = math.log(1 + (chunks.length - n + 0.5) / (n + 0.5));
        score += idf *
            (tf * (k + 1)) /
            (tf + k * (1 - b + b * (avg == 0 ? 1 : docs[i].length / avg)));
      }
      if (score > 0) scored.add((chunk: chunks[i], score: score));
    }
    scored.sort((x, y) => y.score.compareTo(x.score));
    return scored.map((x) => x.chunk).toList();
  }

  /// Reverts each written path to the pre-run commit as a new commit; touches no model.
  Future<List<Map<String, dynamic>>> revertMarks({
    required List<(GitRepo, Map<String, dynamic>)> marks,
    required EventSigner signer,
  }) async {
    final res = await api.call('pm-revert', signer, extra: {
      'marks': [
        for (final (repo, checkpoint) in marks)
          {
            'git': repo.toPayload(),
            'checkpoint': {
              'repo': checkpoint['repo'],
              'provider': checkpoint['provider'] ?? '',
              'host': checkpoint['host'] ?? '',
              'branch': checkpoint['branch'],
              'baseSha': checkpoint['baseSha'],
              'paths': checkpoint['paths'] ?? const [],
              'branches': checkpoint['branches'] ?? const [],
              'pulls': checkpoint['pulls'] ?? const [],
            },
          },
      ],
    });
    final data = res.data;
    if (data['error'] != null) {
      throw ChatFailure(data['error'] as String);
    }
    final results = data['results'];
    if (results is! List) throw ChatFailure(t('Could not put that back.'));
    return [
      for (var i = 0; i < marks.length; i++)
        i < results.length && results[i] is Map
            ? (results[i] as Map).cast<String, dynamic>()
            : {'error': t('Could not put that back.')},
    ];
  }

  Future<Map<String, dynamic>> applyStaged({
    required GitRepo repo,
    required Map<String, dynamic> staged,
    required EventSigner signer,
  }) async {
    final res = await api.call('git-apply', signer, extra: {
      'git': repo.toPayload(),
      'staged': stagedRequest(staged),
    });
    final data = res.data;
    if (data['error'] != null) {
      throw ChatFailure(data['error'] as String);
    }
    return data;
  }

  Future<Map<String, dynamic>> branchOp({
    required GitRepo repo,
    required String op,
    required Map<String, dynamic> job,
    required EventSigner signer,
  }) async {
    final pull = job['pull'];
    final res = await api.call('git-branch', signer, extra: {
      'git': repo.toPayload(defaultWhenDone: defaultWhenDone),
      'op': op,
      'branch': job['branch'],
      'base': job['base'] ?? '',
      'sha': job['sha'] ?? '',
      'pull': pull is Map && pull['number'] != null
          ? {'number': pull['number']}
          : null,
    });
    return res.data;
  }

  Future<Map<String, dynamic>> cleanupBranches({
    required GitRepo repo,
    required EventSigner signer,
    List<Map<String, dynamic>>? branches,
  }) async {
    final all = branches ?? repo.nymBranches;
    final list = all.length > 20 ? all.sublist(all.length - 20) : all;
    final res = await api.call('git-branch', signer, extra: {
      'git': repo.toPayload(defaultWhenDone: defaultWhenDone),
      'op': 'cleanup',
      'branches': [
        for (final r in list)
          {
            'branch': r['branch'],
            'sha': r['sha'],
            'base': r['base'],
            'pull': r['pull'],
            'at': r['at'],
          },
      ],
    });
    final data = res.data;
    if (data['error'] != null) throw ChatFailure(data['error'] as String);
    return data;
  }

  /// Relevant passages plus every file name; the opening of each file when nothing matches.
  static String knowledgeBlock(Workspace? space, [String query = '']) {
    final files = space?.files ?? const <KnowledgeFile>[];
    if (files.isEmpty) return '';
    final chunks = <KnowledgeChunk>[];
    for (final file in files) {
      chunks.addAll(chunkFile(file));
    }
    if (chunks.isEmpty) return '';

    var budget = knowledgeSendCap;
    final picked = <KnowledgeChunk>[];
    void take(KnowledgeChunk chunk) {
      if (picked.contains(chunk) || chunk.text.length > budget) return;
      budget -= chunk.text.length;
      picked.add(chunk);
    }

    for (final hit in rankChunks(chunks, query)) {
      take(hit);
    }
    if (picked.isEmpty) {
      for (final file in files) {
        final name = file.name.isEmpty ? 'untitled' : file.name;
        for (final chunk in chunks) {
          if (chunk.file == name) {
            take(chunk);
            break;
          }
        }
      }
    }
    if (picked.isEmpty) return '';

    // Back into document order.
    picked.sort((a, b) {
      final byFile = a.file.compareTo(b.file);
      return byFile != 0 ? byFile : a.at.compareTo(b.at);
    });
    final names =
        files.map((f) => f.name.isEmpty ? 'untitled' : f.name).join(', ');
    final parts = <String>[];
    String? last;
    for (final chunk in picked) {
      final label =
          chunk.heading.isEmpty ? chunk.file : '${chunk.file} — ${chunk.heading}';
      if (label != last) parts.add('--- $label ---');
      last = label;
      parts.add(chunk.text);
    }
    final partial = picked.length < chunks.length;
    return '[project knowledge]\n'
        'Files in this workspace: $names.\n'
        '${partial ? 'The passages below are the parts that match this question.\n' : ''}'
        '${parts.join('\n\n')}';
  }

  /// Per-message context (persona, access, relevant workspace); the worker strips it from historical turns.
  static List<String> standingContext(
    Conversation conv,
    List<GitRepo> repos,
    Persona? persona,
    Workspace? space,
    Bot? bot,
    String query,
    List<Memory> memories, [
    List<String> skills = const [],
  ]) {
    final parts = <String>[];
    final instructions = [
      bot?.instructions ?? '',
      persona?.instructions ?? '',
      space?.instructions ?? '',
      conv.systemPrompt,
    ].where((x) => x.trim().isNotEmpty).join('\n\n').trim();
    if (instructions.isNotEmpty) {
      parts.add('[custom instructions]\n$instructions');
    }
    parts.addAll(skills);
    if (repos.length > 1) {
      final lines = <String>[];
      for (var i = 0; i < repos.length; i++) {
        final r = repos[i];
        final branch = r.branch.isEmpty ? '' : '@${r.branch}';
        final access = r.allowWrites ? ', writable' : ', read-only';
        final paths = r.paths.isEmpty ? '' : ' paths: ${r.paths}';
        lines.add('${i + 1}. ${r.repo}$branch (${r.provider}$access)$paths');
      }
      parts.add('[repositories in scope]\n${lines.join('\n')}\n'
          'Refer to a repository by its name when you cite a file.');
    }
    final knowledge = knowledgeBlock(space, query);
    if (knowledge.isNotEmpty) parts.add(knowledge);
    final remembered = MemoryKeeper.block(memories, conv, query);
    if (remembered.isNotEmpty) parts.add(remembered);
    return parts;
  }

  static String preamble(
    Conversation conv,
    List<GitRepo> repos,
    Persona? persona, [
    Workspace? space,
    Bot? bot,
    String query = '',
    List<Memory> memories = const [],
    List<String> skills = const [],
  ]) {
    final standing =
        standingContext(conv, repos, persona, space, bot, query, memories, skills);
    final parts = <String>[];
    if (standing.isNotEmpty) {
      parts.add('${standing.join('\n\n')}\n\n$standingEnd');
    }
    // After the marker, because the seed is sent only once and must stay in history.
    final seed = conv.seed;
    if (seed != null && seed.isNotEmpty) {
      parts.add('[earlier in this conversation]\n$seed');
    }
    return parts.isEmpty ? '' : '${parts.join('\n\n')}\n\n';
  }

  /// Titled on device from the first message; the worker never sees the title.
  static String titleFor(String text) {
    var t = text
        .replaceAll(RegExp(r'```[\s\S]*?```'), ' ')
        .replaceAll(RegExp(r'[`*_>#|]'), '')
        .replaceAll(RegExp(r'https?://\S+'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    if (t.isEmpty) return 'New chat';
    final cmd = RegExp(r'^\?(\w+)\s*(.*)$').firstMatch(t);
    if (cmd != null) {
      final rest = cmd.group(2)!.trim();
      t = rest.isEmpty ? cmd.group(1)! : rest;
    }
    final skill = RegExp(r'^/([A-Za-z0-9-]+)\s*(.*)$').firstMatch(t);
    if (skill != null) {
      final rest = skill.group(2)!;
      t = rest.isEmpty ? skill.group(1)!.replaceAll('-', ' ') : rest;
    }
    t = t.replaceFirst(RegExp(r'^[!\s]+'), '');
    if (t.length <= 48) return t[0].toUpperCase() + t.substring(1);
    final cut = cutText(t, 48);
    final space = cut.lastIndexOf(' ');
    final trimmed = space > 24 ? cut.substring(0, space) : cut;
    return '${trimmed.replaceFirst(RegExp(r'[,;:.\-]$'), '')}…';
  }

  Future<void> _wait(Duration total, TurnControl control) async {
    const slice = Duration(milliseconds: 250);
    var left = total;
    while (left > Duration.zero && !control.cancelled) {
      final step = left < slice ? left : slice;
      await Future<void>.delayed(step);
      left -= step;
    }
  }

  String _sharedId() => bytesToHex(randomBytes(32));

  Future<TurnResult> send({
    required Conversation conv,
    required String text,
    Map<String, dynamic>? proModel,
    List<GitRepo> repos = const [],
    List<McpConnector> connectors = const [],
    String? mcpApprove,
    String? mcpDecline,
    bool serverRuns = false,
    String? runApprove,
    String? runDecline,
    Duration? timeout,
    Persona? persona,
    Workspace? workspace,
    Bot? bot,
    /// Passed in so a caller that must not use memory hands none over.
    List<Memory> memories = const [],
    /// Continues a run parked by an earlier truncated turn.
    String? resume,
    double? maxCost,
    /// Called with the turn's event id as soon as it is published.
    void Function(String eventId)? onTurn,
    void Function(Map<String, dynamic> step)? onStep,
    List<Attachment> attachments = const [],
    String? quote,
    bool webSearch = false,
    bool firstTurn = true,
    /// Answers outside the conversation, like a '!' question.
    bool fresh = false,
    Object? research,
    Map<String, dynamic>? team,
    required void Function(List<String> ids) onThreadIds,
    TurnControl? control,
    String? msgId,
    Map<String, dynamic> runExtras = const {},
    void Function(PreparedTurn prepared)? onPrepared,
    Future<void Function()> Function()? slot,
  }) async {
    final turn = control ?? TurnControl();
    final prepared = await prepare(
      conv: conv,
      text: text,
      proModel: proModel,
      repos: repos,
      connectors: connectors,
      mcpApprove: mcpApprove,
      mcpDecline: mcpDecline,
      serverRuns: serverRuns,
      runApprove: runApprove,
      runDecline: runDecline,
      persona: persona,
      workspace: workspace,
      bot: bot,
      memories: memories,
      resume: resume,
      maxCost: maxCost,
      onTurn: onTurn,
      onStep: onStep,
      attachments: attachments,
      quote: quote,
      webSearch: webSearch,
      fresh: fresh,
      research: research,
      team: team,
      msgId: msgId,
      runExtras: runExtras,
    );
    if (onPrepared != null) onPrepared(prepared);
    return deliver(prepared,
        timeout: timeout, control: turn, slot: slot, onThreadIds: onThreadIds);
  }

  Map<String, dynamic> turnContext(Conversation conv, String wireText,
          {String? exclude, Map<String, dynamic>? proModel}) =>
      ChanHistory.forChat(messagesOf(conv.id),
          exclude: exclude,
          threaded: conv.rootId.isNotEmpty,
          seed: conv.seed,
          room: historyRoomOf(proModel, WireLimits.bodyCost(wireText)));

  bool get chanUsable => channels != null && chanOffered != false;

  @visibleForTesting
  Future<ChanEvent> Function(PreparedTurn prepared)? compactDrive;

  static String compactLost() => t('Compacting did not finish. Try again.');

  Future<PreparedTurn> prepareCompact({
    required Conversation conv,
    Map<String, dynamic>? proModel,
    Map<String, dynamic>? pricing,
  }) async {
    if (!await AiConsent.instance.allowed()) {
      throw ChatFailure(AiConsentStrings.offNotice);
    }
    final pull = freshen;
    if (!conv.anon && !conv.support && pull != null && chanUsable) {
      await pull(conv.id).timeout(pullCap, onTimeout: () {}).catchError((_) {});
    }
    final plan = compactPlan(messagesOf(conv.id), pricing,
        threaded: conv.rootId.isNotEmpty, seed: conv.seed);
    if (plan == null || plan.fold.isEmpty || plan.foldable < plan.minRows) {
      throw ChatFailure(t('There is not enough to compact yet.'));
    }
    Map<String, dynamic>? anonId;
    if (conv.anon) {
      try {
        anonId = await anon.bind(conv);
      } catch (_) {
        throw ChatFailure(t(
            'This chat is anonymous, but its anonymous key is not available on this device, so nothing was sent.'));
      }
    }
    final EventSigner signer =
        anonId != null ? anon.signerOf(anonId) : identity.signer;
    final selfKem = anonId != null
        ? anon.kemOf(anonId)?.publicKey
        : (identity.rootLocked ? null : identity.kemPublicKey);
    final xId = _sharedId();
    final now = DateTime.now().millisecondsSinceEpoch;
    final rumor = UnsignedEvent(
      pubkey: signer.pubkey,
      createdAt: now ~/ 1000,
      kind: 14,
      tags: [
        ['p', botPubkey],
        ['x', xId],
        ['ms', '$now'],
        ['nymthread', conv.rootId],
      ],
      content: 'compact',
    );
    final sealed = {...rumor.toJson(), 'id': rumor.computeId()};
    final opts = <String, dynamic>{
      'compact': true,
      if (proModel != null) 'proModel': proModel['key'],
    };
    return PreparedTurn(
      conv: conv,
      signer: signer,
      extra: opts,
      wrap: NostrEvent(
          id: sealed['id'] as String,
          pubkey: signer.pubkey,
          createdAt: rumor.createdAt,
          kind: 1059),
      msgId: xId,
      anonPk: anonId?['pk'] as String?,
      ghost: true,
    )..chan = ChanSpec(
        rumor: sealed,
        rumors: [sealed],
        run: xId,
        pq: selfKem == null ? null : base64Url.encode(selfKem).replaceAll('=', ''),
        opts: opts,
        context: {
          'history': const <Object>[],
          'summary': plan.summary,
          'fold': plan.fold,
        },
      );
  }

  Future<ChanEvent> _compactDrive(PreparedTurn p) async {
    final spec = p.chan!;
    ChanLink? link;
    try {
      link = await _chanLink(p.signer);
    } on ChatFailure {
      link = null;
    }
    if (link == null) return ChanEvent(ChannelType.abort, const {'code': 'dropped'});
    try {
      final seal = (await chanSealTurn(spec.rumor, p.signer, link.cert)).toJson();
      return await _chanDrive(link, ChanRunView(spec.runId), p, [
        (ChannelType.turn, {
          'seal': seal,
          ...spec.context,
          'attachments': const <Object>[],
          'pq': spec.pq,
          'opts': spec.opts,
        }),
      ], TurnControl());
    } catch (_) {
      return ChanEvent(ChannelType.abort, const {'code': 'dropped'});
    } finally {
      link.close();
    }
  }

  static ChanSummary? chanSummaryOf(Map<String, dynamic> rumor) {
    final tags = rumor['tags'];
    if (tags is! List) return null;
    for (final tg in tags) {
      if (tg is List && tg.length > 1 && tg[0] == 'nymbot-summary' && tg[1] is String && (tg[1] as String).isNotEmpty) {
        return ChanSummary(tg[1] as String, tg.length > 2 ? int.tryParse('${tg[2]}') ?? 0 : 0);
      }
    }
    return null;
  }

  Future<CompactResult> compact({
    required Conversation conv,
    Map<String, dynamic>? proModel,
    Map<String, dynamic>? pricing,
    void Function(String run)? onRun,
  }) async {
    if (!chanUsable) throw ChatFailure(compactLost(), lost: true);
    final p = await prepareCompact(conv: conv, proModel: proModel, pricing: pricing);
    if (onRun != null) onRun(p.chan!.runId);
    final end = await (compactDrive ?? _compactDrive)(p);
    if (end.type == ChannelType.abort) throw ChatFailure(compactLost(), lost: true);
    final info = end.body['info'] is Map
        ? (end.body['info'] as Map).cast<String, dynamic>()
        : <String, dynamic>{};
    final said = info['error'] is String ? info['error'] : info['message'];
    if (end.type == ChannelType.error || info['error'] is String) {
      final code = '${end.body['code'] ?? ''}';
      throw ChatFailure(
          said is String && said.isNotEmpty ? said : chanFailText(code),
          noCredits: code == 'credits' || info['noCredits'] == true,
          pro: info['pro'] == true);
    }
    final raw = end.body['wrap'];
    if (end.type != ChannelType.reply || raw is! Map) throw ChatFailure(compactLost());
    Map<String, dynamic> rumor;
    try {
      final event = NostrEvent.fromJson(raw.cast<String, dynamic>());
      final opened = await _open(event, p.signer, anonPk: p.anonPk);
      if (opened == null) throw ChatFailure(compactLost());
      final run = channelReadRunRumor(opened.rumor,
          botPk: botPubkey, userPk: p.signer.pubkey, seal: opened.seal);
      if (run.run != p.chan!.runId) throw ChatFailure(compactLost());
      rumor = opened.rumor;
    } on ChatFailure {
      rethrow;
    } catch (_) {
      throw ChatFailure(compactLost());
    }
    final data = {...info};
    for (final tg in rumor['tags'] as List) {
      if (tg is! List || tg.length < 2 || tg[0] != 'nymbot-meta' || tg[1] is! String) continue;
      try {
        final meta = jsonDecode(tg[1] as String);
        if (meta is Map) {
          for (final e in meta.entries) {
            data.putIfAbsent('${e.key}', () => e.value);
          }
        }
      } catch (_) {}
    }
    if (data['error'] is String) throw ChatFailure(data['error'] as String);
    final summary = chanSummaryOf(rumor);
    if (data['compacted'] != true || summary == null) throw ChatFailure(compactLost());
    return (
      summary: summary,
      balance: (data['balanceCredits'] as num?)?.toDouble() ??
          (data['balance'] as num?)?.toDouble(),
      cost: (data['costCredits'] as num?)?.toDouble() ??
          (data['cost'] as num?)?.toDouble() ??
          0,
      pro: data['pro'] == true,
    );
  }

  Future<PreparedTurn> prepare({
    required Conversation conv,
    required String text,
    Map<String, dynamic>? proModel,
    List<GitRepo> repos = const [],
    List<McpConnector> connectors = const [],
    String? mcpApprove,
    String? mcpDecline,
    bool serverRuns = false,
    String? runApprove,
    String? runDecline,
    Persona? persona,
    Workspace? workspace,
    Bot? bot,
    List<Memory> memories = const [],
    String? resume,
    double? maxCost,
    double? budget,
    void Function(String eventId)? onTurn,
    void Function(Map<String, dynamic> step)? onStep,
    List<Attachment> attachments = const [],
    String? quote,
    bool webSearch = false,
    bool fresh = false,
    Object? research,
    Map<String, dynamic>? team,
    String? msgId,
    Map<String, dynamic> runExtras = const {},
    Map<String, dynamic>? pendingAnswer,
  }) async {
    if (!await AiConsent.instance.allowed()) {
      throw ChatFailure(AiConsentStrings.offNotice);
    }
    final rootId = conv.rootId;
    final anonymous = conv.anon;
    if (pq.botKey == null) {
      try {
        await pq.resolveBot();
      } catch (_) {}
    }
    // Anonymous mode: the throwaway key signs everything and the account key signs nothing.
    Map<String, dynamic>? anonId;
    if (anonymous) {
      try {
        anonId = await anon.bind(conv);
      } catch (_) {
        throw ChatFailure(t(
            'This chat is anonymous, but its anonymous key is not available on this device, so nothing was sent.'));
      }
    }
    final EventSigner signer =
        anonId != null ? anon.signerOf(anonId) : identity.signer;
    final selfKem = anonId != null
        ? anon.kemOf(anonId)?.publicKey
        : (identity.rootLocked ? null : identity.kemPublicKey);
    final legacyToken = resume != null && resume.isNotEmpty && chanTokenOf(resume) == null;
    final opening = legacyToken ? Future<ChanLink?>.value(null) : _chanLink(signer);
    final pull = freshen;
    final pulling = !legacyToken && !anonymous && !conv.support && pull != null && channels != null && chanOffered != false
        ? pull(conv.id).timeout(pullCap, onTimeout: () {}).catchError((_) {})
        : null;
    final recovery = recover;
    final recovering = !legacyToken && !fresh && !RegExp(r'^\s*!\s*\S').hasMatch(text) && recovery != null && channels != null && chanOffered != false
        ? recovery(conv, msgId).timeout(pullCap, onTimeout: () {}).catchError((_) {})
        : null;
    final ChanLink? link;
    try {
      link = await opening;
    } finally {
      if (pulling != null) await pulling;
      if (recovering != null) await recovering;
    }

    final freshTurn = fresh || RegExp(r'^\s*!\s*\S').hasMatch(text);
    final used = skillWire(conv, text);
    text = used.text;
    final head =
        preamble(conv, repos, persona, workspace, bot, text, memories, used.blocks);
    final searched = DocLibrary.instance.wireFor(conv.id, text, attachments);
    final body = WireLimits.bodyFor(text,
        attachments: attachments, quote: quote, searched: searched);
    final wireText = '$head$body';

    if (!WireLimits.check(wireText).ok) {
      throw ChatFailure(WireLimits.overLimitMessage(wireText));
    }
    final bodies = WireLimits.split(wireText);
    final xId = msgId ?? _sharedId();

    // A ghost chat publishes only the wrap to the bot, no archive copy or reply re-publish.
    final ghost = conv.ephemeral;
    final botKem = pq.botKey?.pk;
    if (onStep != null) {
      try {
        onStep({'kind': 'stage', 'stage': 'encrypting', 'local': true});
      } catch (_) {}
    }
    final partIds = <String>[];
    final partWraps = <NostrEvent>[];
    NostrEvent? wrap;
    Map<String, dynamic>? chanRumor;
    final chanRumors = <Map<String, dynamic>>[];
    for (var i = 0; i < bodies.length; i++) {
      final rumor = UnsignedEvent(
        pubkey: signer.pubkey,
        createdAt: DateTime.now().millisecondsSinceEpoch ~/ 1000,
        kind: 14,
        tags: [
          ['p', botPubkey],
          ['x', xId],
          ['ms', '${DateTime.now().millisecondsSinceEpoch}'],
          if (bodies.length > 1) ['part', '${i + 1}', '${bodies.length}'],
          ['nymthread', rootId],
        ],
        content: bodies[i],
      );
      if (link != null) {
        chanRumors.add({...rumor.toJson(), 'id': rumor.computeId()});
        chanRumor ??= chanRumors.first;
        wrap = NostrEvent(id: chanRumors.first['id'] as String, pubkey: signer.pubkey, createdAt: rumor.createdAt, kind: 1059);
      } else {
        wrap = await _wrap(rumor, signer, botPubkey, botKem);
        unawaited(relays.publish(wrap, timeout: const Duration(seconds: 5)));
      }
      partIds.add(wrap.id);
      partWraps.add(wrap);

      // Our own copy, so the conversation restores on another device.
      if (!ghost) {
        try {
          final selfWrap = await _wrap(rumor, signer, signer.pubkey, selfKem);
          unawaited(relays.publish(selfWrap, timeout: const Duration(seconds: 3)));
        } catch (_) {
          // The archive copy is best effort.
        }
      }
    }

    if (onTurn != null) {
      try {
        onTurn(wrap!.id);
      } catch (_) {}
    }

    final announcement =
        anonId != null
            ? await anon.announcement(pk: anonId['pk'] as String)
            : pq.selfAnnouncement;
    final handed = freshTurn ? const <NostrEvent>[] : heldHistory(conv.id);
    final extra = <String, dynamic>{
      'eventId': wrap!.id,
      'wrap': wrap.toJson(),
      'fresh': freshTurn,
      'followUps': true,
      'draft': true,
      'ask': true,
      'lang': I18n.choice,
      if (handed.isNotEmpty) 'history': [for (final w in handed) w.toJson()],
      // Every part in order; the last is `eventId`.
      if (partIds.length > 1) 'parts': partIds,
      if (partIds.length > 1)
        'wraps': [for (final w in partWraps) w.toJson()],
      if (resume != null && resume.isNotEmpty) 'resume': resume,
      'pendingAnswer': ?pendingAnswer,
      if (maxCost != null && maxCost > 0) 'maxCost': maxCost,
      if (budget != null && budget > 0 && budget.isFinite) 'budget': budget,
      if (announcement != null) 'pqAnnouncement': announcement.toJson(),
      if (announcement == null &&
          !anonymous &&
          (identity.rootLocked || identity.kem == null))
        'pqClassical': true,
      if (webSearch) 'web': true,
      if (attachments.isNotEmpty)
        'attachments': attachments.map((a) => a.toPayload()).toList(),
      if (proModel != null) 'proModel': proModel['key'],
      // Only meaningful on Pro outside a repo task.
      if (proModel != null &&
          repos.isEmpty &&
          connectors.isEmpty &&
          effortOf(conv) != 'normal')
        'effort': effortOf(conv),
      if (proModel != null && repos.isNotEmpty)
        'git': repos.first.toPayload(defaultWhenDone: defaultWhenDone),
      if (proModel != null && repos.isNotEmpty)
        'repos': repos
            .map((r) => r.toPayload(defaultWhenDone: defaultWhenDone))
            .toList(),
      if (proModel != null && repos.isEmpty && conv.archive != null)
        'archive': conv.archive,
      if (proModel != null && research != null) 'research': research,
      if (proModel != null && team != null) 'team': team,
      if (connectors.isNotEmpty)
        'mcp': connectors.map((c) => c.toPayload()).toList(),
      if (mcpApprove != null && mcpApprove.isNotEmpty) 'mcpApprove': mcpApprove,
      if (mcpDecline != null && mcpDecline.isNotEmpty) 'mcpDecline': mcpDecline,
      if (proModel != null && repos.isNotEmpty && serverRuns) 'serverRuns': true,
      if (runApprove != null && runApprove.isNotEmpty) 'runApprove': runApprove,
      if (runDecline != null && runDecline.isNotEmpty) 'runDecline': runDecline,
      ...runExtras,
    };
    final prepared = PreparedTurn(
      conv: conv,
      signer: signer,
      extra: extra,
      wrap: wrap,
      partWraps: link != null ? const [] : partWraps,
      msgId: xId,
      anonPk: anonId?['pk'] as String?,
      ghost: ghost,
      fresh: freshTurn,
      repos: repos.map((r) => r.repo).toList(),
    );
    if (link != null) {
      final opts = Map<String, dynamic>.of(extra)..removeWhere((k, _) => _chanDropped.contains(k));
      final resumed = chanTokenOf(resume);
      prepared.chan = ChanSpec(
        link: link,
        rumor: chanRumor!,
        rumors: chanRumors,
        run: xId,
        pq: selfKem == null ? null : base64Url.encode(selfKem).replaceAll('=', ''),
        opts: opts,
        context: freshTurn
            ? const {'history': <Object>[], 'summary': null, 'fold': <Object>[]}
            : turnContext(conv, wireText, exclude: xId, proModel: proModel),
        resume: resumed,
        answer: resumed == null
            ? null
            : chanAnswerFrame(resumed.run, text, pendingAnswer,
                runApprove: runApprove, runDecline: runDecline, mcpApprove: mcpApprove, mcpDecline: mcpDecline),
      );
    }
    return prepared;
  }

  Future<TurnResult> deliver(
    PreparedTurn prepared, {
    Duration? timeout,
    TurnControl? control,
    Future<void Function()> Function()? slot,
    required void Function(List<String> ids) onThreadIds,
  }) async {
    final turn = control ?? TurnControl();
    if (prepared.chan != null) {
      if (turn.cancelled) throw ChatFailure(t('Stopped.'), cancelled: true);
      final release = slot == null ? null : await slot();
      try {
        return await _deliverChan(prepared, turn, onThreadIds);
      } finally {
        if (release != null) release();
      }
    }
    // `pending` means an earlier attempt is still generating; the same event id collects it without paying twice.
    ApiResult res;
    var held = 0;
    var waited = 0;
    var lost = 0;
    if (turn.cancelled) throw ChatFailure(t('Stopped.'), cancelled: true);
    final release = slot == null ? null : await slot();
    try {
      while (true) {
        if (turn.cancelled) throw ChatFailure(t('Stopped.'), cancelled: true);
        res = await api.call('pm', prepared.signer,
            extra: prepared.extra,
            timeout: timeout ?? NymbotConfig.pmTimeout,
            abort: turn.abort);
        if (res.status == -1 || turn.cancelled) {
          throw ChatFailure(t('Stopped.'), cancelled: true);
        }
        if (res.status == 426 && channels != null) chanOffered = null;
        if (res.status == 0 && lost++ < reconnects) {
          await _wait(reconnectWait, turn);
          continue;
        }
        if (res.data['pending'] == true && held++ < pendingRetries) {
          turn.say(t('Still working on that one…'));
          await _wait(pendingWait, turn);
          continue;
        }
        final failed = res.status >= 400 || res.data['error'] != null;
        if (failed &&
            res.data['runCap'] != true &&
            res.data['noCredits'] != true &&
            waited < busyWaits.length &&
            NymbotApi.busy(res.status, res.data)) {
          final wait = busyWaits[waited++];
          turn.say(t(
              'Too many requests just now — waiting {n} seconds rather than asking again straight away.',
              {'n': wait.inSeconds}));
          await _wait(wait, turn);
          continue;
        }
        break;
      }
    } finally {
      if (release != null) release();
    }
    if (turn.cancelled) throw ChatFailure(t('Stopped.'), cancelled: true);
    if (res.status == 0) {
      throw ChatFailure(t('Still working on that one…'),
          lost: true, offline: res.data['timedOut'] != true);
    }
    return finish(prepared, res.status, res.data, onThreadIds: onThreadIds);
  }

  Future<({TurnResult? result, bool pending, bool unknown})> claim(
    PreparedTurn prepared, {
    required void Function(List<String> ids) onThreadIds,
  }) async {
    final spec = prepared.chan;
    if (spec != null) {
      final got = await claimChan(prepared.conv, spec.runId, prepared.signer,
          anonPk: prepared.anonPk, prepared: prepared, onThreadIds: onThreadIds);
      return (result: got, pending: got == null, unknown: false);
    }
    final res = await api.claimRun(prepared.signer, prepared.eventId);
    if (res.status == 202 || res.data['pending'] == true) {
      return (result: null, pending: true, unknown: false);
    }
    if (res.status == 404 && res.data['unknown'] == true) {
      return (result: null, pending: false, unknown: true);
    }
    if (res.status == 410 && res.data['failed'] == true && res.data['resumable'] == true) {
      await finish(prepared, res.status, res.data, onThreadIds: onThreadIds);
    }
    if (res.status != 200) {
      return (result: null, pending: res.status == 0, unknown: res.status != 0);
    }
    final result =
        await finish(prepared, res.status, res.data, onThreadIds: onThreadIds);
    return (result: result, pending: false, unknown: false);
  }

  Future<TurnResult> openLeg(
    Conversation conv,
    String legId,
    int status,
    Map<String, dynamic> data, {
    required void Function(List<String> ids) onThreadIds,
    void Function(Map<String, dynamic>? rumor)? onRumor,
    void Function(Map<String, dynamic> data)? onData,
  }) {
    final prepared = PreparedTurn(
      conv: conv,
      signer: identity.signer,
      extra: const {},
      wrap: NostrEvent(
          id: legId, pubkey: identity.pubkey, createdAt: 0, kind: 1059),
      msgId: legId,
      ghost: true,
    );
    return finish(prepared, status, data,
        onThreadIds: (ids) => onThreadIds([
              for (final id in ids)
                if (id != legId) id
            ]),
        onRumor: onRumor,
        onData: onData);
  }

  static ({String? replyTo, String? askedId}) linkOf(
      Map<String, dynamic>? rumor, Map<String, dynamic> data) {
    final tags = rumor?['tags'];
    if (tags is List) {
      for (final tag in tags) {
        if (tag is List &&
            tag.length > 1 &&
            tag[0] == 'nymreply' &&
            tag[1] is String &&
            (tag[1] as String).isNotEmpty) {
          return (
            replyTo: tag[1] as String,
            askedId: tag.length > 2 && tag[2] is String ? tag[2] as String : null
          );
        }
      }
    }
    return (
      replyTo: data['replyTo'] is String ? data['replyTo'] as String : null,
      askedId: data['askedId'] is String ? data['askedId'] as String : null,
    );
  }

  static List<Map<String, dynamic>> planOf(Object? raw) {
    if (raw is! List) return const [];
    const states = {'planned', 'doing', 'done', 'skipped'};
    final out = <Map<String, dynamic>>[];
    for (final item in raw) {
      if (item is! Map) continue;
      final text = '${item['text'] ?? ''}'.replaceAll(RegExp(r'\s+'), ' ').trim();
      if (text.isEmpty) continue;
      out.add({
        'text': cutText(text, 120),
        'state': states.contains(item['state']) ? item['state'] : 'planned',
      });
      if (out.length == 20) break;
    }
    return out;
  }

  Future<TurnResult> finish(
    PreparedTurn prepared,
    int status,
    Map<String, dynamic> data, {
    required void Function(List<String> ids) onThreadIds,
    void Function(Map<String, dynamic>? rumor)? onRumor,
    void Function(Map<String, dynamic> data)? onData,
  }) async {
    final wrap = prepared.wrap;
    final conv = prepared.conv;
    final ghost = prepared.ghost;
    final signer = prepared.signer;
    final early = linkOf(null, data);
    prepared.replyTo ??= early.replyTo;
    prepared.askedId ??= early.askedId;
    if (data['plan'] is List) prepared.plan = planOf(data['plan']);

    if (data['pending'] == true) {
      throw ChatFailure(
          (data['message'] as String?) ??
              'Nymbot is still working on that message — its reply will arrive shortly.',
          pending: true);
    }
    if (data['runCap'] == true) {
      throw ChatFailure(
          (data['error'] as String?) ??
              t('3 requests are already running. Wait for one to finish.'),
          runCap: data,
          noCredits: data['free'] == true && data['noCredits'] == true,
          balance: (data['balance'] as num?)?.toDouble() ?? 0);
    }
    if (data['noCredits'] == true) {
      throw ChatFailure(
        (data['error'] as String?) ??
            (data['pro'] == true
                ? t('You are out of Pro credits.')
                : t('You are out of credits.')),
        noCredits: true,
        pro: data['pro'] == true,
        balance: (data['balanceCredits'] as num?)?.toDouble()
            ?? (data['balance'] as num?)?.toDouble() ?? 0,
        free: FreeAllowance.fromJson(data['free']),
        team: data['team'] == true,
        required: (data['required'] as num?)?.toDouble() ?? 0,
        resumeToken: data['resumable'] == true ? data['resumeToken'] as String? : null,
      );
    }
    if (status >= 400 || data['error'] != null) {
      throw ChatFailure((data['error'] as String?) ?? 'The request failed.',
          resumeToken: data['resumable'] == true
              ? data['resumeToken'] as String?
              : null,
          capExceeded: data['capExceeded'] == true,
          pro: data['pro'] == true,
          required: (data['required'] as num?)?.toDouble() ?? 0,
          team: data['team'] == true,
          retryable: data['retryable'] == true,
          resumeExpired: data['resumeExpired'] == true,
          pendingInvalid: data['pendingInvalid'] is String ? data['pendingInvalid'] as String : null,
          busy: NymbotApi.busy(status, data),
          checkpoint: data['checkpoint'] is Map<String, dynamic>
              ? data['checkpoint'] as Map<String, dynamic>
              : null);
    }
    final eventJson = data['event'];
    if (eventJson is! Map<String, dynamic>) {
      throw ChatFailure(t('Nymbot sent no reply.'));
    }

    // Publish the reply and the bot's self-addressed copy, which the worker re-reads as context.
    final replyEvent = NostrEvent.fromJson(eventJson);
    final handedOff = data['handedOff'] == true &&
        BackgroundJobs.handover(data['background']) != null;
    if (!ghost && !handedOff) {
      unawaited(relays.publish(replyEvent, timeout: const Duration(seconds: 3)));
    }
    final selfJson = data['selfEvent'];
    NostrEvent? selfEvent;
    if (selfJson is Map<String, dynamic>) {
      selfEvent = NostrEvent.fromJson(selfJson);
      if (!ghost && !handedOff) {
        unawaited(relays.publish(selfEvent, timeout: const Duration(seconds: 3)));
      }
    }

    final opened = prepared.anonPk != null
        ? await anon.open(replyEvent, pk: prepared.anonPk!)
        : await giftwrap.unwrapWith(
            replyEvent, signer, identity.kemCandidates());
    if (opened == null) {
      throw ChatFailure(t('Nymbot replied, but this device could not decrypt it.'));
    }
    ChannelRun? chanRun;
    if (prepared.chan != null || _carriesCert(opened.rumor)) {
      try {
        chanRun = channelReadRunRumor(opened.rumor, botPk: botPubkey, userPk: signer.pubkey, seal: opened.seal);
      } on ChannelError {
        throw ChatFailure(t('A reply arrived that Nymbot did not sign, so it was not shown.'));
      }
      data = _chanData(data, opened.rumor, chanRun, conv.id);
    } else if (!fromBot(opened.seal, opened.rumor, bot: botPubkey)) {
      throw ChatFailure(t('A reply arrived that Nymbot did not sign, so it was not shown.'));
    }
    if (onRumor != null) onRumor(opened.rumor);
    if (onData != null) onData(data);
    final link = linkOf(opened.rumor, data);
    if (link.replyTo != null) prepared.replyTo = link.replyTo;
    if (link.askedId != null) prepared.askedId = link.askedId;
    prepared.stopped = data['stopped'] == true;
    prepared.steerMissed = [
      for (final id in (data['steerMissed'] is List ? data['steerMissed'] as List : const []))
        if (id is String && RegExp(r'^[0-9a-f]{24}$').hasMatch(id)) id,
    ];
    prepared.steerOffer = ChatMessage.steerOfferOf(data['steerOffer']);
    prepared.background = BackgroundJobs.handover(data['background']);
    prepared.handedOff = handedOff;

    // A '!' question stays out of the conversation context on both sides, though the chat shows it.
    if (!prepared.fresh && chanRun == null) {
      final kept = handedOff ? null : selfEvent;
      onThreadIds([wrap.id, if (kept != null) kept.id]);
      holdWraps(conv.id, [...prepared.partWraps, ?kept]);
    }

    final split = splitThinking(chanRun != null && chanRun.phase == 'park'
        ? '${chanRun.ask?.body['text'] ?? ''}'
        : opened.rumor['content'] as String? ?? '');
    final took = Ask.take(split.body);
    final planned = Plan.take(took.ask != null ? took.text : split.body);
    prepared.handBack = BackgroundJobs.handBack(data['background'], data['resumeToken'], planned.text);
    final TurnResult res = (
      reply: planned.text,
      thinking: split.thinking,
      cost: (data['costCredits'] as num?)?.toDouble()
          ?? (data['cost'] as num?)?.toDouble() ?? 0,
      balance: (data['balanceCredits'] as num?)?.toDouble()
          ?? (data['balance'] as num?)?.toDouble(),
      pro: data['pro'] == true,
      modelCalls: (data['modelCalls'] as num?)?.toInt() ?? 1,
      jobCalls: data['job'] is Map && (data['job'] as Map)['calls'] is num ? ((data['job'] as Map)['calls'] as num).toInt() : 0,
      lowBalance: data['lowBalance'] == true,
      free: FreeAllowance.fromJson(data['free']),
      repos: prepared.repos,
      sources: (data['sources'] as List?)?.whereType<Map<String, dynamic>>().toList() ??
          const <Map<String, dynamic>>[],
      followUps: ChatMessage.followUpsOf(data['followUps']),
      truncated: data['truncated'] == true,
      capStopped: data['capStopped'] == true,
      failed: data['failed'] == true,
      resumeToken: data['resumeToken'] as String?,
      nextReserve: (data['nextReserve'] as num?)?.toInt() ?? 0,
      checkpoint: data['checkpoint'] as Map<String, dynamic>?,
      pendingTool: Connectors.pendingFrom(data),
      staged: data['staged'] is Map<String, dynamic>
          ? data['staged'] as Map<String, dynamic>
          : null,
      stalled: data['stalled'] == true,
      retryAfterMs: (data['retryAfterMs'] as num?)?.toInt() ?? 0,
      eventId: wrap.id,
      serverRunCredits: (data['serverRunCredits'] as num?)?.toDouble() ?? 0,
      serverRuns: ServerRuns.runsOf(data['serverRuns']),
      actions: ChatMessage.actionsOf(data['actions']),
      team: data['team'] is Map && (data['team'] as Map)['workers'] is List
          ? (data['team'] as Map).cast<String, dynamic>()
          : null,
      ask: Ask.record(took.ask, data),
      proposal: Plan.record(planned.plan, data),
      wireId: wireIdOf(eventJson['id']),
      modelLabel: data['modelLabel'] is String && (data['modelLabel'] as String).isNotEmpty
          ? data['modelLabel'] as String
          : null,
      modelKey: data['proModel'] is String && (data['proModel'] as String).isNotEmpty
          ? data['proModel'] as String
          : null,
      research: data['research'] == true,
    );
    _noteRepoWork(prepared, data, res);
    return res;
  }

  static String? wireIdOf(Object? id) =>
      id is String && RegExp(r'^[0-9a-fA-F]{64}$').hasMatch(id) ? id.toLowerCase() : null;

  /// Advisory only; a failure returns nothing.
  Future<List<TurnStep>> progress(
    EventSigner signer,
    String eventId, {
    int after = 0,
  }) async =>
      steps(await progressRaw(signer, eventId, after: after));

  static List<TurnStep> steps(List<Map<String, dynamic>> raw) {
    final out = <TurnStep>[];
    for (final s in raw) {
      try {
        out.add(turnStep(s));
      } catch (_) {}
    }
    return out;
  }

  static int stepCursor(List<Map<String, dynamic>> raw, int after) {
    var at = after;
    for (final s in raw) {
      final n = s['n'];
      if (n is num && n > at) at = n.toInt();
    }
    return at;
  }

  Future<List<Map<String, dynamic>>> progressRaw(
    EventSigner signer,
    String eventId, {
    int after = 0,
    int draftAfter = 0,
    void Function(String text, int seq)? onDraft,
    void Function(List<Map<String, dynamic>> plan)? onPlan,
    bool run = false,
    String? leg,
    void Function(String? leg)? onLeg,
    void Function()? onStalled,
  }) async {
    final view = run ? null : _chanViews[eventId];
    if (view != null) {
      final d = view.draft;
      if (onDraft != null && d != null && view.seq > draftAfter) onDraft(d, view.seq);
      if (onPlan != null && view.plan.isNotEmpty) onPlan(view.plan);
      return [for (final st in view.steps) if (((st['n'] as num?) ?? 0) > after) st];
    }
    try {
      final res = await api.call(
        'pm-progress',
        signer,
        extra: run
            ? {'run': eventId, 'leg': ?leg, 'after': after, 'draftAfter': draftAfter}
            : {'eventId': eventId, 'after': after, 'draftAfter': draftAfter},
        timeout: const Duration(seconds: 8),
      );
      if (run && onLeg != null && res.status == 200) {
        final now = res.data['leg'];
        onLeg(now is String && RegExp(r'^[0-9a-f]{64}$').hasMatch(now.toLowerCase()) ? now.toLowerCase() : null);
      }
      if (run && onStalled != null && res.status == 200 && res.data['stalled'] == true) onStalled();
      final draft = res.data['draft'];
      if (onDraft != null && draft is Map && draft['text'] is String) {
        final seq = (draft['seq'] as num?)?.toInt() ?? 0;
        if (seq > 0) onDraft(draft['text'] as String, seq);
      }
      if (onPlan != null && res.data['plan'] is List) {
        onPlan(planOf(res.data['plan']));
      }
      final steps = (res.data['steps'] as List?) ?? const [];
      return steps.whereType<Map<String, dynamic>>().toList();
    } catch (_) {
      return const [];
    }
  }

  static TurnStep turnStep(Map<String, dynamic> s) =>
      s['kind'] == 'research' ? Research.stepOf(s) : s['kind'] == 'team' ? Team.stepOf(s) : Connectors.step(s) ?? (
            n: (s['n'] as num?)?.toInt() ?? 0,
            kind: s['kind'] as String? ?? '',
            // Whichever field names the step's subject; the tool name stays separate.
            text: (s['text'] ??
                    s['query'] ??
                    s['target'] ??
                    s['model'] ??
                    s['url'] ??
                    s['stage'] ??
                    s['task'] ??
                    '')
                .toString(),
            tool: s['tool'] as String? ?? '',
            call: (s['call'] as num?)?.toInt() ??
                (s['images'] as num?)?.toInt() ??
                (s['turns'] as num?)?.toInt() ??
                0,
            of: (s['of'] as num?)?.toInt() ?? (s['team'] as num?)?.toInt() ?? 0,
            flag: s['seeing'] == true,
            at: stepAt(s),
          );

  static String saidLine(List<TurnStep> steps) {
    for (final s in steps.reversed) {
      if (s.kind == 'say' && s.text.isNotEmpty) return s.text;
    }
    return '';
  }

  static int stepAt(Map<String, dynamic> s) {
    final at = s['at'];
    return at is num && at.isFinite && at > 0 ? at.toInt() : 0;
  }

  Future<NostrEvent> _wrap(UnsignedEvent rumor, EventSigner signer,
          String recipientPubkey, Uint8List? kemPk) =>
      giftwrap.sealAndWrap(
        rumor: rumor,
        signer: signer,
        recipientPubkey: recipientPubkey,
        recipientKemPublicKey: kemPk,
      );
}
