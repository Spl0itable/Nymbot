import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme/theme.dart';
import '../models/artifact.dart';
import '../models/conversation.dart';
import '../models/model_maker.dart';
import '../models/workspace.dart';
import '../services/chat_engine.dart' show ApprovalCost;
import '../services/wire_limits.dart';
import '../services/server_runs.dart';
import '../services/git_review.dart';
import '../services/pr_watch.dart';
import 'artifact_screen.dart';
import 'branch_chip.dart';
import 'brand_tile.dart';
import 'credit_notes.dart';
import 'citation_cards.dart';
import 'desktop_layout.dart';
import 'doc_tray.dart';
import 'sheets/cost_sheet.dart';
import 'i18n/i18n.dart';
import 'purchase_policy.dart';
import 'markdown_body.dart';
import 'media_viewer.dart';
import 'motion.dart';
import 'nym_avatar.dart';
import 'nym_glyph.dart';
import '../services/ask.dart';
import 'ask_card.dart';
import '../services/plan.dart';
import 'plan_card.dart';
import 'pending_tool_card.dart';
import 'server_run_artifacts.dart';
import 'staged_card.dart';
import 'sticky_avatar.dart';
import 'team_view.dart';

enum MessageAction {
  copy,
  speak,
  regenerate,
  resend,
  edit,
  quote,
  fork,
  rateUp,
  rateDown,
  pin,
  remember,
  retry,
  rewind,
  delete,
  transcript,
  report,
}

class MessageBubble extends StatefulWidget {
  const MessageBubble({
    super.key,
    required this.message,
    required this.selfPubkey,
    required this.settings,
    required this.onAction,
    this.selfName,
    this.showSelfName = false,
    this.selfPicture = '',
    this.grouped = false,
    this.lastInGroup = true,
    this.avatarGroup,
    this.avatarBelow = false,
    this.modelCatalog,
    this.speaking = false,
    this.highlighted = false,
    this.artifacts = const [],
    this.onOpenArtifact,
    this.onUndoCheckpoint,
    this.onBranchAction,
    this.onClosePull,
    this.prWatchOf,
    this.onPrWatch,
    this.onPrFix,
    this.prFixCap = PrWatch.capDefault,
    this.approvalCost,
    this.onAllowTool,
    this.onDenyTool,
    this.onAlwaysAllowTool,
    this.onAnswer,
    this.onPlan,
    this.onRevisePlan,
    this.onApplyStaged,
    this.onDiscardStaged,
    this.actionsOpen = false,
    this.onToggleActions,
    this.followUps = const [],
    this.onFollowUp,
    this.onEditFollowUp,
    this.reveal,
    this.draft = false,
    this.hasTranscript = false,
  });

  final int? reveal;
  final bool draft;
  final bool hasTranscript;

  /// Null when a repo run has nothing to revert, which hides the undo.
  final Future<void> Function()? onUndoCheckpoint;
  final Future<void> Function(Map<String, dynamic> job, String op)? onBranchAction;
  final Future<void> Function(Map<String, dynamic> pr)? onClosePull;
  final ({bool on, Map<String, dynamic>? live})? Function(Map<String, dynamic> job)? prWatchOf;
  final Future<void> Function(Map<String, dynamic> job)? onPrWatch;
  final Future<void> Function()? onPrFix;
  final int prFixCap;
  final ApprovalCost? approvalCost;
  final VoidCallback? onAllowTool;
  final VoidCallback? onDenyTool;
  final VoidCallback? onAlwaysAllowTool;
  final void Function(Map<String, dynamic> raw)? onAnswer;
  final void Function(Map<String, dynamic> raw)? onPlan;
  final void Function(String text)? onRevisePlan;

  final Future<void> Function()? onApplyStaged;
  final Future<void> Function()? onDiscardStaged;

  final ChatMessage message;
  final String selfPubkey;

  /// Published kind-0 name and picture, unless the chat is anonymous.
  final String? selfName;
  final bool showSelfName;
  final String selfPicture;
  final AppSettings settings;
  final void Function(MessageAction action, ChatMessage message) onAction;
  final bool grouped;
  final bool lastInGroup;
  final Object? avatarGroup;

  final bool avatarBelow;
  final Map<String, dynamic>? modelCatalog;
  final bool speaking;
  final bool highlighted;
  final List<Artifact> artifacts;
  final void Function(Artifact artifact)? onOpenArtifact;

  /// Phones have no hover, so tapping reveals the actions; held by the list so only one is open.
  final bool actionsOpen;
  final VoidCallback? onToggleActions;
  final List<String> followUps;
  final ValueChanged<String>? onFollowUp;
  final ValueChanged<String>? onEditFollowUp;

  @override
  State<MessageBubble> createState() => _MessageBubbleState();
}

class _MessageBubbleState extends State<MessageBubble> {
  bool _longOpen = false;
  bool? _reasoningOpen;

  bool _hovered = false;
  bool _mouse = false;

  @override
  void initState() {
    super.initState();
    _mouse = mousePointer();
    mouseTracker.addListener(_mouseChanged);
  }

  @override
  void dispose() {
    mouseTracker.removeListener(_mouseChanged);
    super.dispose();
  }

  void _mouseChanged() {
    final mouse = mousePointer();
    if (mounted && mouse != _mouse) setState(() => _mouse = mouse);
  }

  void _hover(bool on) {
    if (_hovered != on) setState(() => _hovered = on);
  }

  void _tapped(TapUpDetails details) {
    if (details.kind == PointerDeviceKind.mouse) return;
    widget.onToggleActions?.call();
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.message;
    final theme = Theme.of(context);
    final self = m.role == ChatRole.self;
    final system = m.role == ChatRole.note || m.role == ChatRole.error;
    final settings = widget.settings;

    final gap = switch (settings.density) {
      ChatDensity.compact => 3.0,
      ChatDensity.roomy => 12.0,
      ChatDensity.comfortable => 6.0,
    };

    if (system) {
      return Padding(
        padding: EdgeInsets.only(bottom: gap, top: 2),
        child: SelectionContainer.disabled(child: _systemCard(context, m)),
      );
    }

    final showAvatar = settings.avatars && !(self && settings.bubbles);
    final author = widget.grouped ? null : _author(context, m, self);
    final bubble = Flexible(
      child: Column(
        crossAxisAlignment:
            self && settings.bubbles ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          if (author != null)
            SelectionContainer.disabled(
              child: GestureDetector(
                onLongPress: widget.onToggleActions,
                child: author,
              ),
            ),
          GestureDetector(
            behavior: HitTestBehavior.translucent,
            onTapUp: widget.onToggleActions == null ? null : _tapped,
            child: _content(context, m, self, theme),
          ),
          if (widget.actionsOpen)
            SelectionContainer.disabled(child: _actions(context, m))
          else if (_mouse)
            Visibility(
              key: const ValueKey('hover-actions'),
              visible: _hovered,
              maintainSize: true,
              maintainAnimation: true,
              maintainState: true,
              child: SelectionContainer.disabled(
                  child: _actions(context, m, compact: true)),
            ),
          if (widget.followUps.isNotEmpty && widget.onFollowUp != null)
            SelectionContainer.disabled(child: _followUps(context)),
        ],
      ),
    );

    final row = Row(
      textDirection: self && settings.bubbles ? TextDirection.rtl : TextDirection.ltr,
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        if (showAvatar) SizedBox(width: 37, height: widget.grouped ? 0 : 30),
        bubble,
      ],
    );

    return MouseRegion(
      onEnter: (_) => _hover(true),
      onExit: (_) => _hover(false),
      child: _message(context, m, gap, showAvatar, row),
    );
  }

  Widget _message(BuildContext context, ChatMessage m, double gap, bool showAvatar, Widget row) {
    return Padding(
      padding: EdgeInsets.only(bottom: gap),
      child: showAvatar
          ? Stack(
              children: [
                row,
                if (!widget.avatarBelow) Positioned(
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: 30,
                  child: StickyAvatar(
                    group: widget.avatarGroup ?? m.id,
                    first: !widget.grouped,
                    last: widget.lastInGroup,
                    child: m.role == ChatRole.bot
                        ? const NymAvatar(seed: 'nymbot', size: 30, bot: true)
                        : NymAvatar(
                            seed: widget.selfPubkey,
                            size: 30,
                            picture: widget.selfPicture,
                          ),
                  ),
                ),
              ],
            )
          : row,
    );
  }

  Widget? _author(BuildContext context, ChatMessage m, bool self) {
    final theme = Theme.of(context);
    final bot = m.role == ChatRole.bot;
    final named = bot || widget.showSelfName;
    final scheduled = m.sched != null && m.role == ChatRole.self;
    if (!named && !m.edited && !scheduled) return null;
    final published = widget.selfName;
    final name = bot
        ? (m.support ? t('Nymbot support') : 'Nymbot')
        : (published != null && published.isNotEmpty)
            ? published
            : NymIdentity.name(widget.selfPubkey);
    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (named)
            Text(
              name,
              key: const ValueKey('author-name'),
              style: TextStyle(
                fontSize: NymType.sm,
                fontWeight: FontWeight.w600,
                color: bot
                    ? theme.colorScheme.primary
                    : NymIdentity.colourOn(widget.selfPubkey, theme.brightness),
              ),
            ),
          if (bot && !m.support) _tierBadge(theme, m),
          if (bot && !m.support && m.model != null)
            Flexible(
              child: Padding(
                padding: const EdgeInsets.only(left: 5),
                child: _modelTitle(m, theme),
              ),
            ),
          if (m.edited)
            Padding(
              padding: EdgeInsets.only(left: named ? 5 : 0),
              child: Text(t('edited'),
                  style: TextStyle(fontSize: NymType.xs, color: theme.hintColor)),
            ),
          if (scheduled)
            Padding(
              padding: EdgeInsets.only(left: named || m.edited ? 5 : 0),
              child: Text(t('Scheduled'),
                  key: const ValueKey('scheduled-tag'),
                  style: TextStyle(fontSize: NymType.xs, color: theme.hintColor)),
            ),
        ],
      ),
    );
  }

  Widget _modelTitle(ChatMessage m, ThemeData theme) {
    final label = Text(m.model!,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(fontSize: NymType.xs, color: theme.hintColor));
    final maker = ModelMaker.ofMessage(m, widget.modelCatalog);
    if (maker == null) return label;
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Flexible(child: label),
        const SizedBox(width: 3),
        Tooltip(
          message: maker.name,
          child: Semantics(
            label: maker.name,
            image: true,
            child: ExcludeSemantics(child: BrandTile(slug: maker.slug, size: 11)),
          ),
        ),
      ],
    );
  }

  /// PRO or STD, per what the worker said answered.
  Widget _tierBadge(ThemeData theme, ChatMessage m) {
    final isPro = m.pro ?? (m.model != null);
    final colour = isPro ? theme.colorScheme.secondary : theme.hintColor;
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: Tooltip(
        message: isPro
            ? t('A frontier model you picked wrote this, charged to your Pro balance.')
            : t('Nymbot routed this to the model that suited it, charged to your Standard balance.'),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 0.5),
          decoration: BoxDecoration(
            border: Border.all(color: colour.withValues(alpha: 0.6)),
            borderRadius: BorderRadius.circular(NymRadius.xs),
          ),
          child: Text(
            isPro ? t('PRO') : t('STD'),
            style: TextStyle(
              fontSize: NymType.xxxs,
              height: 1.4,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.6,
              color: colour,
            ),
          ),
        ),
      ),
    );
  }

  /// Shown in the footer beside the time.
  Widget _cost(BuildContext context, ChatMessage m) {
    final n = ServerRuns.credits(ServerRuns.totalCost(m.cost, m.serverRunCredits));
    final pro = chargedPro(m);
    final tip = pro
        ? t('This reply cost {n} Pro credits.', {'n': n})
        : t('This reply cost {n} Standard credits.', {'n': n});
    return Tooltip(
      message: tip,
      excludeFromSemantics: true,
      child: Semantics(
        label: tip,
        button: true,
        excludeSemantics: true,
        onTap: () => showCostSheet(context, m, catalog: widget.modelCatalog),
        child: InkWell(
          borderRadius: BorderRadius.circular(NymRadius.xs),
          onTap: () => showCostSheet(context, m, catalog: widget.modelCatalog),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
            decoration: BoxDecoration(
              border: Border.all(
                  color: Theme.of(context).lightning.withValues(alpha: 0.4)),
              borderRadius: BorderRadius.circular(NymRadius.xs),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                NymGlyph('bolt', size: 11, color: Theme.of(context).lightning),
                Text(pro ? t('{n} Pro', {'n': n}) : t('{n} Std', {'n': n}),
                    style: TextStyle(
                        fontSize: NymType.xxs, color: Theme.of(context).lightning)),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _serverRunList(BuildContext context, ChatMessage m) {
    final hint = TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor);
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final r in m.serverRuns) ...[
            Text(
              t('Server run on {image}: {command} — {outcome}, {credits} Pro credits', {
                'image': '${r['image'] ?? ''}',
                'command': _short('${r['command'] ?? ''}'),
                'outcome': r['check'] == true
                    ? (r['ok'] == true ? t('site check finished') : t('did not finish'))
                    : r['code'] is num
                        ? t('exit {code}', {'code': r['code']})
                        : t('did not finish'),
                'credits': ServerRuns.credits(((r['milli'] as num?) ?? 0) / 1000),
              }),
              style: hint,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            if (r['artifacts'] is List && (r['artifacts'] as List).isNotEmpty)
              ServerRunArtifacts(artifacts: ServerRuns.artifactsOf(r['artifacts'], hostedOnly: true)),
          ],
        ],
      ),
    );
  }

  static String _short(String command) {
    final one = command.replaceAll(RegExp(r'\s+'), ' ').trim();
    return one.length > 80 ? '${one.substring(0, 80)}…' : one;
  }

  Widget _content(BuildContext context, ChatMessage m, bool self, ThemeData theme) {
    final settings = widget.settings;
    final bubbles = settings.bubbles;
    final background = self ? theme.nym.bubbleSelf : theme.nym.bubbleBot;

    final radius = bubbles
        ? BorderRadius.only(
            topLeft: Radius.circular(self || widget.grouped ? 16 : 4),
            topRight: Radius.circular(self && !widget.grouped ? 4 : 16),
            bottomLeft: const Radius.circular(NymRadius.xl),
            bottomRight: const Radius.circular(NymRadius.xl),
          )
        : BorderRadius.circular(NymRadius.lg);

    final double cap;
    if (!bubbles) {
      cap = double.infinity;
    } else if (!desktopLayout(context)) {
      cap = paneWidth(context) * 0.82;
    } else {
      cap = self ? readingColumn(context) * 0.82 : double.infinity;
    }
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: cap),
      child: MediaViewerScope(
        child: Container(
        width: bubbles ? null : double.infinity,
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
        decoration: BoxDecoration(
          color: background,
          borderRadius: radius,
          border: widget.highlighted
              ? Border.all(color: Theme.of(context).lightning, width: 2)
              : null,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (m.attachments.isNotEmpty) _attachments(context, m),
            if (m.role == ChatRole.self) DocUsageLine(messageId: m.id),
            if (m.role == ChatRole.self && m.cut > 0)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  t('Shortened on this device. The full {kb} KB message is on the device that sent it, and Nymbot received all of it.', {'kb': math.max(1, (m.cut / 1024).round())}),
                  style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).hintColor),
                ),
              ),
            if (m.repos.isNotEmpty)
              Wrap(
                spacing: 4,
                runSpacing: 4,
                children: [
                  for (final r in m.repos) _chip(context, r, Theme.of(context).lightning),
                ],
              ),
            if (m.quote != null && m.quote!.isNotEmpty) _quoted(context, m.quote!),
            if (shownThinking(m) != null) _reasoning(context, m),
            if (m.role == ChatRole.self && m.content.length > WireLimits.foldShown) ...[
              MarkdownBody(
                _longOpen ? m.content : WireLimits.fold(m.content),
                monospace: settings.monospaceReplies,
                wrapCode: settings.codeWrap,
                lineNumbers: settings.lineNumbers,
              ),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  key: const ValueKey('long-more'),
                  onPressed: () => setState(() => _longOpen = !_longOpen),
                  child: Text(_longOpen ? t('Show less') : t('Show more')),
                ),
              ),
            ] else if (m.role == ChatRole.bot || m.role == ChatRole.self)
              MarkdownBody(
                revealed(m.role == ChatRole.bot ? shownContent(m) : m.content, widget.reveal),
                monospace: settings.monospaceReplies,
                wrapCode: settings.codeWrap,
                lineNumbers: settings.lineNumbers,
                media: m.task,
                runnable: m.role == ChatRole.bot && !m.support && !widget.draft,
              )
            else
              Text(
                m.content,
                style: TextStyle(
                  fontSize: NymType.base,
                  fontFamily: settings.monospaceReplies ? 'monospace' : null,
                ),
              ),
            if (m.sources.isNotEmpty) _sources(context, m),
            if (m.checkpoint != null) _checkpoint(context, m),
            if (m.role == ChatRole.bot && m.prWatch?['offer'] == true) _prFix(context, m),
            if (m.pendingTool != null)
              PendingToolCard(
                pending: m.pendingTool!,
                onAllow: widget.onAllowTool,
                onDeny: widget.onDenyTool,
                onAlwaysAllow: widget.onAlwaysAllowTool,
                cost: widget.approvalCost,
              ),
            if (m.ask != null && Ask.questionsOf(m.ask!['questions']).isNotEmpty)
              AskCard(ask: m.ask!, onAnswer: widget.onAnswer),
            if (m.proposal != null && Plan.itemsOf(m.proposal!['items']).isNotEmpty)
              PlanCard(plan: m.proposal!, onDecide: widget.onPlan, onRevise: widget.onRevisePlan, cost: widget.approvalCost),
            if (m.serverRuns.isNotEmpty) _serverRunList(context, m),
            if (m.role == ChatRole.bot && m.team != null)
              TeamSummary(
                team: m.team!,
                leadModel: m.model,
                catalog: widget.modelCatalog,
              ),
            if (m.staged != null)
              StagedCard(
                staged: m.staged!,
                onApply: widget.onApplyStaged,
                onDiscard: widget.onDiscardStaged,
              ),
            for (final a in widget.artifacts)
              ArtifactCard(
                artifact: a,
                onOpen: () => widget.onOpenArtifact?.call(a),
              ),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  if (settings.timestamps)
                    Tooltip(
                      message: DayMark.full(context, m.at),
                      child: Text(
                        DayMark.time(context, m.at),
                        key: const ValueKey('message-time'),
                        style: TextStyle(fontSize: NymType.xxs, color: theme.hintColor),
                      ),
                    ),
                  if (m.cost > 0 || m.serverRunCredits > 0) ...[
                    const SizedBox(width: 6),
                    _cost(context, m),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
      ),
    );
  }

  Widget _chip(BuildContext context, String label, Color colour) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
        margin: const EdgeInsets.only(bottom: 5),
        decoration: BoxDecoration(
          border: Border.all(color: colour.withValues(alpha: 0.4)),
          borderRadius: BorderRadius.circular(NymRadius.xs),
        ),
        child: Text(label, style: TextStyle(fontSize: NymType.xxs, color: colour)),
      );

  Widget _attachments(BuildContext context, ChatMessage m) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final a in m.attachments) _attachmentChip(context, a),
          ],
        ),
      );

  Widget _attachmentChip(BuildContext context, Attachment a) {
    final item = ViewerItem.attachment(a);
    final chip = Container(
      key: ValueKey('sent-attachment-${a.id}'),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      decoration: BoxDecoration(
        border: Border.all(color: Theme.of(context).dividerColor),
        borderRadius: BorderRadius.circular(NymRadius.sm),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (item != null)
            AttachmentThumb(attachment: a, size: 40)
          else
            NymGlyph(
              switch (a.kind) {
                AttachmentKind.image => 'picture',
                AttachmentKind.video => 'film',
                AttachmentKind.text => 'artifacts',
                AttachmentKind.archive => 'archive',
              },
              size: 13,
            ),
          const SizedBox(width: 4),
          Text('${a.name} · ${a.humanSize}', style: const TextStyle(fontSize: NymType.xs)),
        ],
      ),
    );
    if (item != null) return ViewableImage(item: item, child: chip);
    if (!a.viewable) return chip;
    return Semantics(
      container: true,
      button: true,
      label: t('Open {name}', {'name': a.name}),
      child: InkWell(
        borderRadius: BorderRadius.circular(NymRadius.sm),
        onTap: () => showAttachmentText(context, a),
        child: ExcludeSemantics(child: chip),
      ),
    );
  }

  Widget _quoted(BuildContext context, String quote) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.only(left: 8),
        decoration: BoxDecoration(
          border: Border(
            left: BorderSide(color: Theme.of(context).colorScheme.secondary, width: 2),
          ),
        ),
        child: Text(
          quote,
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).hintColor),
        ),
      );

  Widget _sources(BuildContext context, ChatMessage m) =>
      CitationCards(sources: m.sources, storageId: m.id);

  Widget _followUps(BuildContext context) {
    final theme = Theme.of(context);
    final ink = theme.textTheme.bodyMedium?.color ?? theme.colorScheme.onSurface;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Semantics(
        container: true,
        label: t('Suggested replies'),
        child: Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final text in widget.followUps)
              ConstrainedBox(
                constraints: BoxConstraints(
                    maxWidth: paneWidth(context) * 0.82),
                child: GestureDetector(
                  onSecondaryTap: widget.onEditFollowUp == null
                      ? null
                      : () => widget.onEditFollowUp!(text),
                  child: OutlinedButton.icon(
                    onPressed: () {
                      final edit = widget.onEditFollowUp;
                      if (edit != null &&
                          HardwareKeyboard.instance.isShiftPressed) {
                        edit(text);
                        return;
                      }
                      widget.onFollowUp!(text);
                    },
                    onLongPress: widget.onEditFollowUp == null
                        ? null
                        : () {
                            HapticFeedback.selectionClick();
                            widget.onEditFollowUp!(text);
                          },
                    icon: NymGlyph('send',
                        size: 14, color: theme.colorScheme.primary),
                    label: Text(text, softWrap: true),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, 40),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                      alignment: AlignmentDirectional.centerStart,
                      shape: const StadiumBorder(),
                      backgroundColor: Colors.transparent,
                      textStyle: const TextStyle(fontSize: NymType.md),
                    ).copyWith(
                      foregroundColor: WidgetStateProperty.resolveWith(
                          (states) => states.contains(WidgetState.hovered)
                              ? theme.colorScheme.primary
                              : ink),
                      side: WidgetStateProperty.resolveWith((states) =>
                          BorderSide(
                              color: states.contains(WidgetState.hovered)
                                  ? theme.colorScheme.primary
                                  : theme.lineStrong)),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _reasoning(BuildContext context, ChatMessage m) {
    final open = _reasoningOpen ?? widget.settings.showReasoningByDefault;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InkWell(
          borderRadius: BorderRadius.circular(NymRadius.xs),
          onTap: () => setState(() => _reasoningOpen = !open),
          child: Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
            decoration: BoxDecoration(
              border: Border.all(color: Theme.of(context).dividerColor),
              borderRadius: BorderRadius.circular(NymRadius.xs),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const NymGlyph('thought', size: 12),
                const SizedBox(width: 3),
                Text(t('Reasoning'), style: const TextStyle(fontSize: NymType.xs)),
                NymGlyph('chevron', size: 13, quarterTurns: open ? 2 : 0),
              ],
            ),
          ),
        ),
        if (open)
          Container(
            constraints: const BoxConstraints(maxHeight: 260),
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.only(left: 8),
            decoration: BoxDecoration(
              border: Border(
                left: BorderSide(color: Theme.of(context).dividerColor, width: 2),
              ),
            ),
            child: SingleChildScrollView(
              child: Text(
                shownThinking(m)!,
                style: TextStyle(fontSize: NymType.md, color: Theme.of(context).hintColor),
              ),
            ),
          ),
      ],
    );
  }

  Widget _systemCard(BuildContext context, ChatMessage m) {
    final theme = Theme.of(context);
    final error = m.role == ChatRole.error;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(NymRadius.lg),
        border: Border.all(
          color: error ? Theme.of(context).danger : theme.dividerColor,
          style: error ? BorderStyle.solid : BorderStyle.solid,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SelectableText(
            noteText(m),
            style: TextStyle(
              fontSize: NymType.md,
              color: error ? Theme.of(context).danger : theme.hintColor,
            ),
          ),
          if (error && (m.retry != null || m.retryEvent != null) && m.runCap == null)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: () => widget.onAction(MessageAction.retry, m),
                child: Text(t('Try again')),
              ),
            ),
        ],
      ),
    );
  }

  /// What a repo run changed, with a way to revert it.
  Widget _checkpoint(BuildContext context, ChatMessage m) {
    final theme = Theme.of(context);
    final mark = m.checkpoint!;
    final marks = marksOf(mark);
    List<String> pathsOf(Map<String, dynamic> x) =>
        (x['paths'] as List?)?.whereType<String>().toList() ?? const <String>[];
    final withPaths = marks.where((x) => pathsOf(x).isNotEmpty).toList();
    final pending = withPaths.where((x) => x['undone'] != true).toList();
    final undone = withPaths.isNotEmpty && pending.isEmpty;
    final undo = undoMarks(mark);
    final blocked = pending
        .where((x) => !undo.any((u) => identical(u, x) || (u['repo'] == x['repo'] && u['branch'] == x['branch'])))
        .toList();
    final jobs = jobsOf(mark);
    final pulls = openPulls(mark);
    final onlyJobs = jobs.isNotEmpty && withPaths.isEmpty;
    final hasBranchesOrPulls = marks.any((x) =>
        ((x['branches'] as List?) ?? const []).isNotEmpty ||
        ((x['pulls'] as List?) ?? const []).isNotEmpty);
    final hint = TextStyle(fontSize: NymType.xs, color: theme.hintColor);

    List<Widget> repoBlock(Map<String, dynamic> x) {
      final paths = pathsOf(x);
      final branches = (x['branches'] as List?)?.whereType<String>().toList() ?? const <String>[];
      final prs = (x['pulls'] as List?)?.length ?? 0;
      final bits = <String>[
        if (paths.length == 1)
          t('1 file changed')
        else if (paths.isNotEmpty)
          t('{n} files changed', {'n': paths.length}),
        for (final b in branches) t('branch {name}', {'name': b}),
        if (prs == 1) t('1 pull request') else if (prs > 1) t('{n} pull requests', {'n': prs}),
      ];
      return [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(
            children: [
              const NymGlyph('branch', size: 13),
              const SizedBox(width: 5),
              Flexible(
                child: Text(
                  '${x['repo']}${x['branch'] == null ? '' : ' · ${x['branch']}'}',
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                      fontSize: NymType.sm,
                      fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback,
                      color: theme.hintColor),
                ),
              ),
            ],
          ),
        ),
        if (bits.isNotEmpty) ...[
          const SizedBox(height: 3),
          Text(bits.join(' · '), style: const TextStyle(fontSize: NymType.md)),
        ],
        if (paths.isNotEmpty) ...[
          const SizedBox(height: 2),
          Text(paths.join(', '),
              style: TextStyle(
                  fontSize: NymType.xs,
                  fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback,
                  color: theme.hintColor)),
        ],
        if (x['undone'] == true && marks.length > 1) Text(t('Put back.'), style: hint),
      ];
    }

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(NymRadius.md),
        child: Container(
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
          decoration: BoxDecoration(
            border: Border(
              left: BorderSide(
                color: undone ? theme.dividerColor : Theme.of(context).lightning,
                width: 2,
              ),
              top: BorderSide(color: theme.dividerColor),
              right: BorderSide(color: theme.dividerColor),
              bottom: BorderSide(color: theme.dividerColor),
            ),
          ),
          child: Opacity(
            opacity: undone ? 0.7 : 1,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final x in marks) ...repoBlock(x),
                for (final job in jobs)
                  BranchChip(job: job, watch: widget.prWatchOf?.call(job), onAction: widget.onBranchAction),
                for (final pr in pulls) ...[
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Wrap(spacing: 6, runSpacing: 6, children: [
                      OutlinedButton(
                        key: ValueKey('pull-close-${pr['repo']}-${pr['number']}'),
                        onPressed: widget.onClosePull == null ? null : () => widget.onClosePull!(pr),
                        child: Text(t('Close PR #{n}', {'n': pr['number']}),
                            style: const TextStyle(fontSize: NymType.sm)),
                      ),
                      ..._pullWatch(pr),
                    ]),
                  ),
                  ..._pullLive(pr, hint),
                ],
                const SizedBox(height: 6),
                if (onlyJobs)
                  const SizedBox.shrink()
                else if (undone)
                  Text(t('Put back.'), style: hint)
                else if (undo.isEmpty)
                  Text(
                    t('This one cannot be undone from here — no commit was '
                        'recorded to read the old files back from.'),
                    style: hint,
                  )
                else ...[
                  OutlinedButton(
                    key: const ValueKey('checkpoint-undo'),
                    onPressed: widget.onUndoCheckpoint,
                    child: Text(t('Undo these changes')),
                  ),
                  if (hasBranchesOrPulls) ...[
                    const SizedBox(height: 4),
                    Text(
                      t('Files only. A branch or pull request it opened is left '
                          'where it is.'),
                      style: hint,
                    ),
                  ],
                  for (final x in blocked) ...[
                    const SizedBox(height: 4),
                    Text(
                      t('{repo} cannot be put back from here: no commit was recorded to read its old files back from.',
                          {'repo': x['repo']}),
                      style: hint,
                    ),
                  ],
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Map<String, dynamic> _pullJob(Map<String, dynamic> pr) => {
        'repo': pr['repo'],
        'branch': pr['branch'],
        'pull': {'number': pr['number'], 'url': pr['url']},
      };

  List<Widget> _pullWatch(Map<String, dynamic> pr) {
    final job = _pullJob(pr);
    final watch = widget.prWatchOf?.call(job);
    if (watch == null) return const [];
    return [
      Semantics(
        toggled: watch.on,
        child: OutlinedButton(
          key: ValueKey('pull-watch-${pr['repo']}-${pr['number']}'),
          onPressed: widget.onPrWatch == null ? null : () => widget.onPrWatch!(job),
          child: Text(
              watch.on
                  ? t('Stop watching PR #{n}', {'n': pr['number']})
                  : t('Watch PR #{n}', {'n': pr['number']}),
              style: const TextStyle(fontSize: NymType.sm)),
        ),
      ),
    ];
  }

  List<Widget> _pullLive(Map<String, dynamic> pr, TextStyle hint) {
    final watch = widget.prWatchOf?.call(_pullJob(pr));
    final live = watch == null ? '' : PrWatch.liveText(watch.live);
    if (live.isEmpty) return const [];
    return [Text('#${pr['number']} · $live', style: hint)];
  }

  Widget _prFix(BuildContext context, ChatMessage m) {
    final w = m.prWatch!;
    final hint = TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor);
    if (w['fixed'] == true) {
      return Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Text(t('A fix run was requested.'), style: hint),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(
        spacing: 8,
        runSpacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          FilledButton(
            key: ValueKey('pr-fix-${m.id}'),
            onPressed: widget.onPrFix == null ? null : () => widget.onPrFix!(),
            child: Text(t('Fix'), style: const TextStyle(fontSize: NymType.sm)),
          ),
          if (widget.prFixCap != PrWatch.capUnlimited)
            Text(PrWatch.fixHint('${w['branch'] ?? ''}', widget.prFixCap), style: hint),
        ],
      ),
    );
  }

  Future<void> _more(BuildContext anchor, ChatMessage m, {required bool compact}) async {
    final box = anchor.findRenderObject()! as RenderBox;
    final overlay =
        Navigator.of(anchor).overlay!.context.findRenderObject()! as RenderBox;
    final at = Rect.fromPoints(
      box.localToGlobal(Offset.zero, ancestor: overlay),
      box.localToGlobal(box.size.bottomRight(Offset.zero), ancestor: overlay),
    );
    final theme = Theme.of(anchor);
    final self = m.role == ChatRole.self;
    PopupMenuItem<MessageAction> item(String glyph, String label, MessageAction action,
        {bool solid = false, bool danger = false}) {
      final colour = danger ? theme.danger : null;
      return PopupMenuItem<MessageAction>(
        key: ValueKey('message-more-${action.name}'),
        value: action,
        height: compact ? 36 : 48,
        child: Row(
          children: [
            NymGlyph(glyph, size: 16, color: colour, filled: solid),
            const SizedBox(width: 12),
            Flexible(
              child: Text(label,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: NymType.md, color: colour)),
            ),
          ],
        ),
      );
    }

    final picked = await showMenu<MessageAction>(
      context: anchor,
      position: RelativeRect.fromRect(at, Offset.zero & overlay.size),
      items: [
        if (self)
          item('sendAgain', t('Send again'), MessageAction.resend)
        else ...[
          item('quote', t('Quote'), MessageAction.quote),
          item('branch', t('Branch from here'), MessageAction.fork),
          if (widget.hasTranscript)
            item('tasks', t('Transcript'), MessageAction.transcript),
        ],
        item('star', m.pinned ? t('Remove from saved messages') : t('Save this message'),
            MessageAction.pin,
            solid: m.pinned),
        item('memory', t('Remember this'), MessageAction.remember),
        const PopupMenuDivider(height: 9),
        if (!self) item('flag', t('Report reply'), MessageAction.report),
        item('rewind', t('Rewind to here'), MessageAction.rewind),
        item('trash', t('Delete'), MessageAction.delete, danger: true),
      ],
    );
    if (picked != null && mounted) widget.onAction(picked, m);
  }

  static (double, bool) _actionFit(BuildContext context, List<String?> words, double room) {
    final painter = TextPainter(
      textDirection: Directionality.of(context),
      textScaler: MediaQuery.textScalerOf(context),
    );
    final style = DefaultTextStyle.of(context).style.merge(const TextStyle(fontSize: NymType.xs));
    final widths = <double>[
      for (final word in words)
        if (word == null)
          0
        else
          ((painter..text = TextSpan(text: word, style: style))..layout()).width.ceilToDouble() + 31,
    ];
    painter.dispose();
    double taken(double least, bool worded) =>
        widths.fold(2.0 * (widths.length - 1), (sum, w) => sum + (worded ? math.max(least, w) : least));
    for (final least in const [44.0, 40.0, 36.0]) {
      if (taken(least, true) <= room) return (least, true);
    }
    for (final least in const [44.0, 40.0]) {
      if (taken(least, false) <= room) return (least, false);
    }
    return (36, false);
  }

  Widget _actions(BuildContext context, ChatMessage m, {bool compact = false}) {
    final self = m.role == ChatRole.self;
    final bot = m.role == ChatRole.bot;
    final buttons = <Widget Function(double least, bool words)>[];
    final words = <String?>[];

    void button(String glyph, String tip, void Function(BuildContext anchor) onTap,
        {bool on = false, bool solid = false, bool labelled = false}) {
      final colour = on
          ? Theme.of(context).colorScheme.primary
          : Theme.of(context).hintColor;
      final icon = NymGlyph(glyph, size: 15, color: colour, filled: solid);
      words.add(labelled ? tip : null);
      buttons.add((least, worded) => Tooltip(
        message: tip,
        child: Builder(
          builder: (anchor) => InkWell(
            borderRadius: BorderRadius.circular(NymRadius.sm),
            onTap: () => onTap(anchor),
            child: compact
                ? SizedBox(width: 30, height: 24, child: Center(child: icon))
                : ConstrainedBox(
                    constraints: BoxConstraints(minHeight: 44, minWidth: least),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          icon,
                          if (labelled && worded) ...[
                            const SizedBox(width: 3),
                            Text(tip,
                                style: TextStyle(fontSize: NymType.xs, color: colour)),
                          ],
                        ],
                      ),
                    ),
                  ),
          ),
        ),
      ));
    }

    void add(String glyph, String tip, MessageAction action,
            {bool on = false, bool solid = false, bool labelled = false}) =>
        button(glyph, tip, (_) => widget.onAction(action, m),
            on: on, solid: solid, labelled: labelled);

    add('copy', t('Copy'), MessageAction.copy, labelled: true);
    if (m.support) {
      add('close', t('Delete'), MessageAction.delete, labelled: true);
    } else {
      if (bot) {
        add('refresh', t('Ask again'), MessageAction.regenerate, labelled: true);
        add(widget.speaking ? 'mute' : 'speaker', t('Read aloud'),
            MessageAction.speak, on: widget.speaking);
        add('thumbUp', t('Good reply'), MessageAction.rateUp,
            on: m.rating == 1, solid: m.rating == 1);
        add('thumbDown', t('Poor reply'), MessageAction.rateDown,
            on: m.rating == -1, solid: m.rating == -1);
      }
      if (self) {
        add('pencil', t('Ask this differently'), MessageAction.edit, labelled: true);
      }
      button('more', t('More'),
          (anchor) => unawaited(_more(anchor, m, compact: compact)),
          solid: true);
    }

    return Padding(
      padding: const EdgeInsets.only(top: 2),
      child: SizedBox(
        width: self && !widget.settings.bubbles ? double.infinity : null,
        child: LayoutBuilder(builder: (context, box) {
          final (least, worded) =
              compact ? (30.0, false) : _actionFit(context, words, box.maxWidth);
          return Wrap(
            spacing: 2,
            runSpacing: 0,
            crossAxisAlignment: WrapCrossAlignment.center,
            alignment: self ? WrapAlignment.end : WrapAlignment.start,
            children: [for (final build in buttons) build(least, worded)],
          );
        }),
      ),
    );
  }
}

class DayMark extends StatelessWidget {
  const DayMark({super.key, required this.day});

  final DateTime day;

  static MaterialLocalizations _words(BuildContext context) =>
      Localizations.of<MaterialLocalizations>(context, MaterialLocalizations) ??
      const DefaultMaterialLocalizations();

  static bool sameDay(DateTime a, DateTime b) {
    final x = a.toLocal();
    final y = b.toLocal();
    return x.year == y.year && x.month == y.month && x.day == y.day;
  }

  static String time(BuildContext context, DateTime at) =>
      _words(context).formatTimeOfDay(
        TimeOfDay.fromDateTime(at.toLocal()),
        alwaysUse24HourFormat:
            MediaQuery.maybeAlwaysUse24HourFormatOf(context) ?? false,
      );

  static String full(BuildContext context, DateTime at) =>
      '${_words(context).formatFullDate(at.toLocal())} ${time(context, at)}';

  static String label(BuildContext context, DateTime day, {DateTime? now}) {
    final today = (now ?? DateTime.now()).toLocal();
    if (sameDay(day, today)) return t('Today');
    if (sameDay(day, DateTime(today.year, today.month, today.day - 1))) {
      return t('Yesterday');
    }
    return _words(context).formatMediumDate(day.toLocal());
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 10),
      child: Center(
        child: Tooltip(
          message: _words(context).formatFullDate(day.toLocal()),
          child: Text(
            label(context, day),
            style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
          ),
        ),
      ),
    );
  }
}

String revealed(String text, int? upTo) {
  if (upTo == null || upTo >= text.length) return text;
  var cut = upTo < 0 ? 0 : upTo;
  if (cut > 0) {
    final unit = text.codeUnitAt(cut - 1);
    if (unit >= 0xD800 && unit <= 0xDBFF) cut--;
  }
  return text.substring(0, cut);
}

class TypingIndicator extends StatelessWidget {
  const TypingIndicator({
    super.key,
    required this.label,
    this.showAvatar = true,
    this.said = '',
    this.steps = const [],
  });

  final String label;
  final bool showAvatar;
  final String said;

  /// Worker-reported steps, newest last, shown under the label.
  final List<String> steps;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final recent = steps.length > 4 ? steps.sublist(steps.length - 4) : steps;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: LayoutBuilder(builder: (context, box) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          SizedBox(
            width: math.min(480.0, box.maxWidth * 0.88),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              // Centered, since it is a status with lines that change length.
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (showAvatar) ...[
                        const NymAvatar(seed: 'nymbot', size: 18, bot: true),
                        const SizedBox(width: 6),
                      ],
                      Flexible(
                        child: Text(label,
                            textAlign: TextAlign.center,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                fontSize: NymType.md, color: theme.hintColor)),
                      ),
                      const SizedBox(width: 8),
                      const _Dot(0),
                      const _Dot(150),
                      const _Dot(300),
                    ],
                  ),
                  if (said.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4, bottom: 3),
                      child: Text(
                        said,
                        key: const ValueKey('turn-said'),
                        maxLines: 5,
                        textAlign: TextAlign.center,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: NymType.sm,
                          height: 1.4,
                          color: theme.textTheme.bodyMedium?.color?.withValues(alpha: 0.8),
                        ),
                      ),
                    ),
                  for (final step in recent)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        step,
                        maxLines: 2,
                        textAlign: TextAlign.center,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: NymType.xs,
                          fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback,
                          color: theme.hintColor.withValues(alpha: 0.75),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      )),
    );
  }
}

class BusyDots extends StatelessWidget {
  const BusyDots({super.key});

  @override
  Widget build(BuildContext context) => Semantics(
        label: t('Nymbot is thinking'),
        child: const SizedBox(
          height: 15,
          child: Padding(
            padding: EdgeInsets.only(bottom: 5),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [_Dot(0), _Dot(150), _Dot(300)],
            ),
          ),
        ),
      );
}

class _Dot extends StatefulWidget {
  const _Dot(this.delayMs);

  final int delayMs;

  @override
  State<_Dot> createState() => _DotState();
}

class _DotState extends State<_Dot> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1000),
  );

  Timer? _start;

  @override
  void initState() {
    super.initState();
    _start = Timer(Duration(milliseconds: widget.delayMs), () {
      if (mounted && !reducedMotion(context)) _c.repeat();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (reducedMotion(context)) {
      _c
        ..stop()
        ..value = 0;
    }
  }

  @override
  void dispose() {
    _start?.cancel();
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final v = _c.value;
        final lift = v < 0.3 ? (v / 0.3) * 5 : v < 0.6 ? (1 - (v - 0.3) / 0.3) * 5 : 0.0;
        return Padding(
          padding: EdgeInsets.only(right: 3, bottom: lift),
          child: Container(
            width: 5,
            height: 5,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: Theme.of(context).hintColor,
            ),
          ),
        );
      },
    );
  }
}
