import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';

import '../app.dart';
import '../config.dart';
import '../core/theme/theme.dart';
import '../models/conversation.dart';
import '../services/background_jobs.dart';
import '../services/media_cache.dart';
import '../services/task_transcript.dart';
import '../services/tasks.dart';
import '../state/app_controller.dart';
import 'citation_cards.dart';
import 'desktop_layout.dart';
import 'duo_rail.dart';
import 'i18n/i18n.dart';
import 'label_button.dart';
import 'motion.dart';
import 'nym_glyph.dart';
import 'progress_lines.dart';
import 'run_card.dart';
import 'sheets/sheet.dart';
import 'transcript_sheet.dart';

double tasksPaneWidth(double room) => math.min(440, room * 0.38);

bool tasksFit(double room) => room - tasksPaneWidth(room) - 1 >= kChatMinWidth;

bool tasksBeside(BuildContext context, {double? room}) =>
    desktopLayout(context) && tasksFit(room ?? MediaQuery.sizeOf(context).width);

String tasksLabel(bool running, int waiting) {
  if (running) return t('Tasks: work is running');
  if (waiting == 1) return t('Tasks: 1 waiting for you');
  if (waiting > 1) return t('Tasks: {n} waiting for you', {'n': waiting});
  return t('Tasks');
}

class TasksButton extends StatelessWidget {
  const TasksButton({super.key, required this.onPressed, this.open = false, this.labelled = false});

  final VoidCallback onPressed;
  final bool open;
  final bool labelled;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final theme = Theme.of(context);
    final conv = app.current;
    final card = app.backgroundCardsIn(conv).firstOrNull;
    final live = app.liveTasks(conv) ??
        (card != null ? app.liveTasksOf(card) : null) ??
        (conv != null && app.remoteRunsIn(conv).isNotEmpty
            ? (steps: const <Map<String, dynamic>>[], team: null, research: false, label: app.remoteRunsIn(conv).first.label)
            : null);
    final waiting = live == null ? Tasks.waiting(app.messages) : 0;
    var badge = '';
    if (live != null) {
      final groups = Tasks.outline(const [], live: live, catalog: app.mentionCatalog);
      final top = groups.first.items.where((x) => x.depth == 0).toList();
      final done = top.where((x) => x.state == 'done' || x.state == 'skipped').length;
      if (top.length > 1) badge = '$done/${top.length}';
    } else if (waiting > 0) {
      badge = '$waiting';
    }
    final still = reducedMotion(context);
    final tip = tasksLabel(live != null, waiting);
    final tag = badge.isEmpty
        ? null
        : Container(
            key: const ValueKey('tasks-badge'),
            padding: const EdgeInsets.symmetric(horizontal: 4),
            decoration: BoxDecoration(
              color: waiting > 0 ? Theme.of(context).lightning : theme.colorScheme.surface,
              borderRadius: BorderRadius.circular(NymRadius.md),
              border: Border.all(color: waiting > 0 ? Theme.of(context).lightning : theme.dividerColor),
            ),
            child: Text(badge,
                style: TextStyle(
                    fontSize: NymType.xxs,
                    color: waiting > 0 ? Colors.black : theme.textTheme.bodySmall?.color)),
          );
    final icon = Stack(
      clipBehavior: Clip.none,
      alignment: Alignment.center,
      children: [
        NymGlyph('tasks', size: 20, color: open ? theme.colorScheme.primary : null),
        if (live != null)
          SizedBox(
            key: const ValueKey('tasks-running'),
            width: 28,
            height: 28,
            child: CircularProgressIndicator(strokeWidth: 2, value: still ? 1 : null),
          ),
        if (tag != null && !labelled) Positioned(top: -6, right: -10, child: tag),
      ],
    );
    if (!labelled) {
      return IconButton(
        key: const ValueKey('tasks-button'),
        tooltip: tip,
        onPressed: onPressed,
        icon: icon,
      );
    }
    final name = t('Tasks');
    final button = TextButton.icon(
      onPressed: onPressed,
      icon: icon,
      label: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(name, maxLines: 1, softWrap: false),
          if (tag != null) ...[const SizedBox(width: 6), tag],
        ],
      ),
      style: LabelButton.style.merge(TextButton.styleFrom(
          foregroundColor: open ? theme.colorScheme.primary : IconTheme.of(context).color)),
    );
    return tip == name
        ? KeyedSubtree(key: const ValueKey('tasks-button'), child: button)
        : Tooltip(key: const ValueKey('tasks-button'), message: tip, child: button);
  }
}

Future<void> showTasksSheet(BuildContext context, {required void Function(String id) onJump}) =>
    showNymSheet<void>(
      context,
      closeButton: false,
      (sheet) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        minChildSize: 0.3,
        maxChildSize: 0.92,
        builder: (_, scroll) => TasksPane(
          controller: scroll,
          onClose: () => Navigator.of(sheet).pop(),
          onJump: (id) {
            Navigator.of(sheet).pop();
            onJump(id);
          },
        ),
      ),
    );

class TasksSplit extends StatelessWidget {
  const TasksSplit({
    super.key,
    required this.open,
    required this.child,
    required this.onJump,
    required this.onClose,
  });

  final bool open;
  final Widget child;
  final void Function(String id) onJump;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) {
        final beside = open && desktopLayout(context) && tasksFit(box.maxWidth);
        return Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: PaneWidthScope(child: child)),
            if (beside) ...[
              const VerticalDivider(width: 1),
              SizedBox(
                key: const ValueKey('tasks-side'),
                width: tasksPaneWidth(box.maxWidth),
                child: Material(child: TasksPane(onJump: onJump, onClose: onClose)),
              ),
            ],
          ],
        );
      },
    );
  }
}

class TasksPane extends StatefulWidget {
  const TasksPane({super.key, required this.onJump, required this.onClose, this.controller});

  final void Function(String id) onJump;
  final VoidCallback onClose;
  final ScrollController? controller;

  @override
  State<TasksPane> createState() => _TasksPaneState();
}

class _TasksPaneState extends State<TasksPane> {
  static const _gap = Duration(milliseconds: 1500);
  Timer? _speak;
  String _spoken = '';
  DateTime _spokenAt = DateTime.fromMillisecondsSinceEpoch(0);
  AppController? _watching;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_watching == null) {
      _watching = AppScope.read(context);
      _watching!.watchRuns(true);
    }
  }

  @override
  void dispose() {
    _speak?.cancel();
    _watching?.watchRuns(false);
    super.dispose();
  }

  static String _remoteMode(String kind) => switch (kind) {
        'server-run' || 'repo' => 'repo',
        'connector' => 'tool',
        'team' || 'research' => kind,
        _ => 'chat',
      };

  List<TaskGroup> _groups(AppController app) {
    final conv = app.current;
    final out = <TaskGroup>[];
    if (conv != null) {
      for (final run in app.runsIn(conv).reversed) {
        final asked = run.askId == null
            ? null
            : app.messages.where((m) => m.id == run.askId).firstOrNull;
        out.add(Tasks.liveGroup(app.liveTasksOf(run),
            id: run.askId ?? 'live',
            title: asked == null ? run.label : Tasks.clipTitle(asked.content),
            catalog: app.mentionCatalog,
            plan: run.plan,
            run: run.key,
            branches: run.branches,
            startedAt: app.taskStartOf(run)));
      }
      final cards = app.backgroundCardsIn(conv);
      for (final card in cards.reversed) {
        final asked = card.askId == null
            ? null
            : app.messages.where((m) => m.id == card.askId).firstOrNull;
        final listed = app.remoteRunsIn(conv).where((r) => r.replyTo == card.runId).firstOrNull;
        out.add(Tasks.liveGroup(app.liveTasksOf(card),
            id: card.askId ?? 'live',
            title: asked == null ? (listed?.label ?? card.label) : Tasks.clipTitle(asked.content),
            catalog: app.mentionCatalog,
            plan: card.plan.isNotEmpty ? card.plan : (listed?.plan ?? const []),
            note: BackgroundJobs.listMeta(),
            run: card.runId,
            branches: card.branches.isNotEmpty ? card.branches : (listed?.branches ?? const []),
            startedAt: app.taskStartOf(card)));
      }
      for (final r in app.remoteRunsIn(conv)) {
        if (cards.any((c) => c.runId == r.replyTo)) continue;
        final asked = app.messages
            .where((m) => m.role == ChatRole.self && m.wire == r.replyTo)
            .firstOrNull;
        out.add(Tasks.liveGroup(
            (steps: const [], team: null, research: false,
                label: r.progress.isNotEmpty ? r.progress : r.label),
            id: asked?.id ?? 'live',
            title: r.label,
            plan: r.plan,
            note: r.background ? BackgroundJobs.listMeta() : t('On another device'),
            run: r.replyTo,
            mode: _remoteMode(r.kind),
            branches: r.branches,
            startedAt: r.startedAt));
      }
    }
    return [...out, ...Tasks.outline(app.messages, catalog: app.mentionCatalog)];
  }

  void _announce(String text) {
    if (text.isEmpty || text == _spoken) return;
    _speak?.cancel();
    final wait = _gap - DateTime.now().difference(_spokenAt);
    void say() {
      if (!mounted) return;
      _spoken = text;
      _spokenAt = DateTime.now();
      unawaited(SemanticsService.sendAnnouncement(
          View.of(context), text, Directionality.of(context)));
    }

    if (wait <= Duration.zero) {
      say();
    } else {
      _speak = Timer(wait, say);
    }
  }

  int _now = 0;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final groups = _groups(app);
    return ElapsedTicker(
      active: groups.any((g) => g.live && g.startedAt > 0),
      builder: (context, now) {
        _now = now;
        return _pane(context, app, groups);
      },
    );
  }

  Widget _pane(BuildContext context, AppController app, List<TaskGroup> groups) {
    final theme = Theme.of(context);
    if (groups.isNotEmpty && groups.first.live) {
      final items = groups.first.items;
      final active = items.where((x) => x.state == 'active').toList();
      final now = active.isNotEmpty ? active.last : items.last;
      WidgetsBinding.instance.addPostFrameCallback((_) => _announce(now.label));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DuoClear(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 4, 4),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text(t('Tasks'), style: theme.textTheme.titleMedium),
                  ),
                ),
                IconButton(
                  key: const ValueKey('tasks-close'),
                  icon: const NymGlyph('close', size: 18),
                  tooltip: t('Close'),
                  onPressed: widget.onClose,
                ),
              ],
            ),
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: FocusTraversalGroup(
            child: DuoBelow(
              builder: (context, drop) => ListView(
              controller: widget.controller,
              padding: EdgeInsets.fromLTRB(10, 10 + drop, 10, 20),
              children: [
                if (groups.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(8),
                    child: Text(
                      t('Nothing here yet. Research, Team mode, repository work, server runs and tool approvals in this chat are listed here, newest first.'),
                      style: TextStyle(color: theme.hintColor, fontSize: NymType.md),
                    ),
                  ),
                for (final g in groups) _group(context, app, g),
              ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  String _meta(TaskGroup g) {
    final took = spanLabel(g.startedAt, g.live ? 0 : g.endedAt, g.live ? _now : 0);
    final tail = took == null ? '' : ' · $took';
    if (g.note != null) return '${Tasks.modeLabel(g.mode)} · ${g.note}$tail';
    final state = g.live
        ? t('running')
        : switch (g.state) {
            'waiting' => t('waiting for you'),
            'stopped' => t('stopped'),
            'failed' => t('failed'),
            _ => t('done'),
          };
    return '${Tasks.modeLabel(g.mode)} · $state$tail';
  }

  String? _took(TaskGroup g, TaskItem it) {
    if (it.end > 0) return spanLabel(it.at, it.end, 0);
    if (g.live) return it.state == 'active' ? spanLabel(it.at, 0, _now) : null;
    return spanLabel(it.at, g.endedAt, 0);
  }

  Widget _group(BuildContext context, AppController app, TaskGroup g) {
    final theme = Theme.of(context);
    final border = g.live
        ? theme.colorScheme.primary.withValues(alpha: 0.5)
        : g.state == 'waiting'
            ? Theme.of(context).lightning
            : theme.dividerColor;
    return Container(
      key: ValueKey('tasks-group-${g.id}'),
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(6, 4, 6, 8),
      decoration: BoxDecoration(
        border: Border.all(color: border),
        borderRadius: BorderRadius.circular(NymRadius.lg),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            label: '${g.title}, ${_meta(g)}',
            excludeSemantics: true,
            child: InkWell(
              borderRadius: BorderRadius.circular(NymRadius.sm),
              onTap: () => widget.onJump(g.id),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(g.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600)),
                    Text(_meta(g), style: TextStyle(fontSize: NymType.xs, color: theme.hintColor)),
                  ],
                ),
              ),
            ),
          ),
          if (g.live || _transcriptOf(app, g) != null)
            Wrap(
              spacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (_transcriptOf(app, g) case final tx?)
                  TextButton.icon(
                    key: const ValueKey('tasks-transcript'),
                    icon: const NymGlyph('tasks', size: 14),
                    label: Text(t('Transcript')),
                    onPressed: () => unawaited(showTranscriptSheet(context,
                        convId: tx.conv, id: tx.id, remote: g.note != null && tx.id == tx.run)),
                  ),
                if (g.live && _steerable(app, g))
                  TextButton(
                    key: const ValueKey('tasks-steer'),
                    onPressed: () => unawaited(_steer(app, g)),
                    child: Text(t('Add instructions')),
                  ),
                if (g.live)
                  TextButton(
                    key: const ValueKey('tasks-stop'),
                    onPressed: () => _stop(app, g),
                    child: Text(t('Stop')),
                  ),
              ],
            ),
          for (final it in g.items) _item(context, app, g, it),
          if (g.plan.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(6, 6, 6, 0),
              child: RunPlan(plan: g.plan),
            ),
        ],
      ),
    );
  }

  TaskTranscript? _transcriptOf(AppController app, TaskGroup g) {
    final conv = app.current;
    if (conv == null) return null;
    if (g.live) {
      final local = _local(app, g);
      if (local != null) return app.transcripts.of(local);
      final run = g.run;
      return run == null ? null : app.transcripts.find(conv.id, run);
    }
    final m = app.messages.where((x) => x.id == g.id).firstOrNull;
    return m == null ? null : app.transcripts.forMessage(conv.id, m);
  }

  ChatTurn? _local(AppController app, TaskGroup g) =>
      g.run == null ? null : app.turns.values.where((r) => r.key == g.run).firstOrNull;

  bool _steerable(AppController app, TaskGroup g) {
    final local = _local(app, g);
    if (local != null) return local.live || local.phase == 'claiming';
    return g.note != null && g.run != null;
  }

  Future<void> _steer(AppController app, TaskGroup g) async {
    final local = _local(app, g);
    final runId = local?.runId ?? g.run;
    if (runId == null || runId.isEmpty) return;
    await addInstructions(context, runId: runId, conv: local?.conv ?? app.current);
  }

  void _stop(AppController app, TaskGroup g) {
    final local = _local(app, g);
    if (local != null) {
      unawaited(app.stopRun(local));
      return;
    }
    if (g.note != null && g.run != null) {
      final conv = app.current;
      final card = app.backgroundCard(g.run!);
      if (card != null) {
        unawaited(app.stopRun(card));
        return;
      }
      final r = conv == null
          ? null
          : app.remoteRunsIn(conv).where((x) => x.replyTo == g.run).firstOrNull;
      if (r != null) unawaited(app.stopRemote(r));
      return;
    }
    app.stop();
  }

  Widget _mark(BuildContext context, String state) {
    final theme = Theme.of(context);
    switch (state) {
      case 'active':
        return reducedMotion(context)
            ? NymGlyph('dot', size: 12, filled: true, color: theme.colorScheme.primary)
            : const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2));
      case 'done':
        return NymGlyph('check', size: 13, weight: 2.4, color: theme.colorScheme.primary);
      case 'failed':
        return NymGlyph('close', size: 13, weight: 2.4, color: Theme.of(context).danger);
      case 'waiting':
        return NymGlyph('dot', size: 13, filled: true, color: theme.lightning);
      case 'stopped':
        return NymGlyph('stop', size: 13, filled: true, color: theme.hintColor);
      default:
        return NymGlyph('circle', size: 13, color: theme.hintColor);
    }
  }

  Widget _favicon(String host) {
    final url = 'https://${NymbotConfig.apiHost}/api/proxy?action=favicon&host=${Uri.encodeComponent(host)}';
    return Padding(
      padding: const EdgeInsets.only(right: 5),
      child: Image(
        image: CachedMediaImage(url),
        width: 12,
        height: 12,
        errorBuilder: (_, _, _) => const SizedBox(width: 12, height: 12),
      ),
    );
  }

  Widget _item(BuildContext context, AppController app, TaskGroup g, TaskItem it) {
    final theme = Theme.of(context);
    final current = it.state == 'active';
    final faint = TextStyle(fontSize: NymType.xs, color: theme.hintColor);
    final color = it.state == 'failed'
        ? Theme.of(context).danger
        : (it.state == 'pending' || it.state == 'skipped')
            ? theme.hintColor
            : null;
    ChatMessage? message;
    if (it.approval) {
      for (final m in app.messages) {
        if (m.id == g.id) message = m;
      }
    }
    final run = message?.pendingTool?['kind'] == 'server-run';
    final took = _took(g, it);
    return Padding(
      padding: EdgeInsets.only(left: it.depth * 18.0, top: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            selected: current,
            label: [it.label, Tasks.statusLabel(it.state), if (it.detail.isNotEmpty) it.detail].join(', '),
            excludeSemantics: true,
            child: InkWell(
              key: ValueKey('tasks-item-${it.state}'),
              borderRadius: BorderRadius.circular(NymRadius.sm),
              onTap: () => widget.onJump(g.id),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                decoration: current
                    ? BoxDecoration(
                        color: theme.colorScheme.primary.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(NymRadius.sm),
                      )
                    : null,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(padding: const EdgeInsets.only(top: 2), child: _mark(context, it.state)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(it.label, style: TextStyle(fontSize: NymType.md, color: color)),
                          if (it.detail.isNotEmpty) Text(it.detail, style: faint),
                        ],
                      ),
                    ),
                    if (took != null)
                      Padding(
                        padding: const EdgeInsetsDirectional.only(start: 8, top: 1),
                        child: Text(took, key: const ValueKey('tasks-item-took'), style: faint),
                      ),
                  ],
                ),
              ),
            ),
          ),
          for (final c in it.children)
            Padding(
              padding: const EdgeInsets.only(left: 27, top: 1),
              child: Row(
                children: [
                  if (it.favicons && Citation.faviconHost(c)) _favicon(c),
                  Expanded(child: Text(c, style: faint)),
                ],
              ),
            ),
          if (it.question && it.state == 'waiting')
            Padding(
              padding: const EdgeInsets.only(left: 27, top: 4, bottom: 2),
              child: Wrap(
                spacing: 6,
                children: [
                  FilledButton(
                    key: const ValueKey('tasks-answer'),
                    onPressed: () => widget.onJump(g.id),
                    child: Text(t('Answer')),
                  ),
                ],
              ),
            ),
          if (it.planned && it.state == 'waiting')
            Padding(
              padding: const EdgeInsets.only(left: 27, top: 4, bottom: 2),
              child: Wrap(
                spacing: 6,
                children: [
                  FilledButton(
                    key: const ValueKey('tasks-plan-approve'),
                    onPressed: message == null ? null : () => app.decidePlan(message!, {'decision': 'approve'}),
                    child: Text(t('Approve')),
                  ),
                  TextButton(
                    key: const ValueKey('tasks-plan-review'),
                    onPressed: () => widget.onJump(g.id),
                    child: Text(t('Review')),
                  ),
                ],
              ),
            ),
          if (it.approval && !it.planned && it.state == 'waiting' && message != null)
            Padding(
              padding: const EdgeInsets.only(left: 27, top: 4, bottom: 2),
              child: Wrap(
                spacing: 6,
                children: [
                  FilledButton(
                    key: const ValueKey('tasks-allow'),
                    onPressed: () => app.allowPendingTool(message!),
                    child: Text(t('Allow once')),
                  ),
                  TextButton(
                    key: const ValueKey('tasks-deny'),
                    onPressed: () => app.denyPendingTool(message!),
                    child: Text(run ? t('Decline') : t('Deny')),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
