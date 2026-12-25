import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme/theme.dart';
import 'duo_rail.dart';
import 'i18n/i18n.dart';

class TourStep {
  const TourStep({
    required this.title,
    required this.body,
    this.targets = const [],
    this.drawer,
  });

  final String title;
  final String body;
  final List<String> targets;
  final bool? drawer;
}

final tourRequests = ValueNotifier<int>(0);

bool? tourAutoStartOverride;

bool get tourAutoStarts =>
    tourAutoStartOverride ?? (kIsWeb || Platform.environment['FLUTTER_TEST'] != 'true');

void requestTour() => tourRequests.value++;

List<TourStep> tourSteps() => [
      TourStep(
        title: t('Welcome to Nymbot'),
        body: t('A one-minute tour of where everything lives. Skip it whenever you like, and take it again any time from Help.'),
      ),
      TourStep(
        targets: const ['drawer-chat-list'],
        drawer: true,
        title: t('Your chats'),
        body: t('Every chat lives here, kept on this device and synced end-to-end encrypted to your others. Search them, filter to pinned, repo, anonymous or archived chats, and use a chat\'s menu to pin, tag or share it.'),
      ),
      TourStep(
        targets: const ['drawer-new-chat', 'duo-new-chat'],
        drawer: true,
        title: t('New chat'),
        body: t('Start a fresh chat. Each chat keeps its own model, tools and instructions.'),
      ),
      TourStep(
        targets: const ['drawer-menu-toggle', 'duo-menu'],
        drawer: true,
        title: t('Menu'),
        body: t('Everything beyond the chat: GitHub repositories and connectors, your prompt library, skills, personas, workspaces and bots, artifacts, scheduled jobs and what is running now.'),
      ),
      TourStep(
        targets: const ['drawer-profile'],
        drawer: true,
        title: t('Your identity'),
        body: t('Your nym and avatar. Tap it to back up your key and recovery code, lock the app with a PIN or link another device. Your credit balance sits beside it.'),
      ),
      TourStep(
        targets: const ['tier-switch', 'duo-tier'],
        drawer: false,
        title: t('Standard or Pro'),
        body: t('Standard models are quick and cheap. Pro brings the strongest models for hard problems, code and long documents. Switch per chat at any time.'),
      ),
      TourStep(
        targets: const ['toolbar-chips', 'duo-model+duo-web+duo-git+duo-scheduled'],
        drawer: false,
        title: t('Model and tools'),
        body: t('Pick a model or let Nymbot route each message. Turn on web search, deep research, a team of agents, anonymous mode, a Git repository to work in and more. Tools that are on light up.'),
      ),
      TourStep(
        targets: const ['chip-menu', 'duo-chips'],
        drawer: false,
        title: t('Everything for this chat'),
        body: t('All of this chat\'s settings in one list, including the tools that do not fit on screen.'),
      ),
      TourStep(
        targets: const ['balance-chip', 'duo-balance'],
        drawer: false,
        title: t('Credits'),
        body: t('Top up with Bitcoin over Lightning. No account, no email and no subscription: you pay only for what you use, and Standard and Pro messages draw on their own credits.'),
      ),
      TourStep(
        targets: const ['message-list', 'empty-column'],
        drawer: false,
        title: t('Messages'),
        body: t('Replies stream in here. Hover over or long-press a message to copy, edit, retry, branch the chat, read it aloud or save it.'),
      ),
      TourStep(
        targets: const ['composer-row'],
        drawer: false,
        title: t('Compose'),
        body: t('Type here, or dictate with the mic. Attach files, images or a zip, mention a repository or bot with @ and type / for commands. Markdown works.'),
      ),
      TourStep(
        targets: const ['context-meter'],
        drawer: false,
        title: t('Context meter'),
        body: t('How much of the model\'s memory this chat fills. Tap it to see what takes up the room and to compact it.'),
      ),
      TourStep(
        targets: const ['tasks-button'],
        drawer: false,
        title: t('Tasks'),
        body: t('Long jobs keep going here while you chat: background replies, repository changes, research and scheduled runs. Approve plans and steps from this panel.'),
      ),
      TourStep(
        targets: const ['header-more', 'duo-more'],
        drawer: false,
        title: t('Chat options'),
        body: t('Rename, pin or archive this chat, give it custom instructions, set spending caps, share a link or export it.'),
      ),
      TourStep(
        title: t('You are all set'),
        body: t('Ask Nymbot anything. If you get stuck, open Help or simply ask the bot how something works.'),
      ),
    ];

Element? _findKeyed(Element root, String key) {
  final want = ValueKey<String>(key);
  Element? hit;
  void visit(Element e) {
    if (hit != null) return;
    if (e.widget.key == want) {
      hit = e;
      return;
    }
    e.visitChildren(visit);
  }

  root.visitChildren(visit);
  return hit;
}

Rect? tourTargetRect(BuildContext root, List<String> keys, Size screen) {
  for (final key in keys) {
    Rect? all;
    for (final part in key.split('+')) {
      final found = _findKeyed(root as Element, part);
      final box = found?.renderObject;
      if (box is! RenderBox || !box.attached || !box.hasSize) continue;
      final rect = box.localToGlobal(Offset.zero) & box.size;
      final seen = rect.intersect(Offset.zero & screen);
      if (seen.width < 2 || seen.height < 2) continue;
      all = all?.expandToInclude(seen) ?? seen;
    }
    if (all != null) return all;
  }
  return null;
}

class TourOverlay extends StatefulWidget {
  const TourOverlay({
    super.key,
    required this.root,
    required this.setDrawer,
    required this.onDone,
  });

  final BuildContext root;
  final Future<void> Function(bool open) setDrawer;
  final VoidCallback onDone;

  @override
  State<TourOverlay> createState() => _TourOverlayState();
}

class _TourOverlayState extends State<TourOverlay> {
  late final List<TourStep> _steps;
  int _at = 0;
  Rect? _spot;
  bool _measuring = true;
  final _absent = <int>{};
  final _focus = FocusNode(debugLabel: 'tour');

  @override
  void initState() {
    super.initState();
    _steps = tourSteps();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      for (var i = 0; i < _steps.length; i++) {
        if (_steps[i].drawer == true) continue;
        if (!_present(_steps[i])) _absent.add(i);
      }
      unawaited(_show(0, 1));
    });
  }

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  Size get _screen => MediaQuery.sizeOf(context);

  bool _present(TourStep step) =>
      step.targets.isEmpty || tourTargetRect(widget.root, step.targets, _screen) != null;

  Future<void> _settle(TourStep step) async {
    final open = step.drawer;
    if (open == null) return;
    await widget.setDrawer(open);
  }

  Future<void> _show(int at, int dir) async {
    var i = at.clamp(0, _steps.length - 1);
    setState(() => _measuring = true);
    for (var guard = 0; guard < _steps.length; guard++) {
      final step = _steps[i];
      if (!_absent.contains(i)) {
        await _settle(step);
        if (!mounted) return;
        var found = _present(step);
        for (var wait = 0; !found && step.drawer == true && wait < 6; wait++) {
          await Future<void>.delayed(const Duration(milliseconds: 80));
          if (!mounted) return;
          found = _present(step);
        }
        if (found) break;
        _absent.add(i);
      }
      final next = i + dir;
      if (next < 0 || next >= _steps.length) break;
      i = next;
    }
    if (!mounted) return;
    final step = _steps[i];
    setState(() {
      _at = i;
      _spot = step.targets.isEmpty ? null : tourTargetRect(widget.root, step.targets, _screen);
      _measuring = false;
    });
    _focus.requestFocus();
  }

  int get _shownTotal => _steps.length - _absent.length;

  int get _shownIndex => _at + 1 - _absent.where((i) => i < _at).length;

  void _next() {
    if (_at >= _steps.length - 1) {
      widget.onDone();
      return;
    }
    unawaited(_show(_at + 1, 1));
  }

  void _back() {
    if (_at == 0) return;
    unawaited(_show(_at - 1, -1));
  }

  KeyEventResult _key(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    final key = event.logicalKey;
    if (key == LogicalKeyboardKey.escape) {
      widget.onDone();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowRight) {
      _next();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowLeft) {
      _back();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final step = _steps[_at];
    final last = _at == _steps.length - 1;
    final spot = _spot?.inflate(6);
    final card = Material(
      key: const ValueKey('tour-card'),
      color: theme.nym.bgRaised,
      elevation: 8,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(NymRadius.xl),
        side: BorderSide(color: theme.dividerColor),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 10, 12, 10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text(
                      step.title,
                      key: const ValueKey('tour-title'),
                      style: theme.textTheme.titleMedium?.copyWith(
                          fontSize: NymType.lg, fontWeight: FontWeight.w600),
                    ),
                  ),
                ),
                TextButton(
                  key: const ValueKey('tour-skip'),
                  onPressed: widget.onDone,
                  child: Text(t('Skip')),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: Text(
                step.body,
                key: const ValueKey('tour-body'),
                style: TextStyle(
                    fontSize: NymType.md, height: 1.5, color: scheme.onSurfaceVariant),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: Text(
                    t('Step {n} of {total}', {'n': _shownIndex, 'total': _shownTotal}),
                    key: const ValueKey('tour-progress'),
                    style: TextStyle(fontSize: NymType.xs, color: theme.hintColor),
                  ),
                ),
                if (_at > 0) ...[
                  OutlinedButton(
                    key: const ValueKey('tour-back'),
                    onPressed: _back,
                    child: Text(t('Back')),
                  ),
                  const SizedBox(width: 8),
                ],
                FilledButton(
                  key: const ValueKey('tour-next'),
                  onPressed: _next,
                  child: Text(last ? t('Done') : t('Next')),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    return Focus(
      focusNode: _focus,
      autofocus: true,
      onKeyEvent: _key,
      child: Stack(
        children: [
          Positioned.fill(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () {},
              child: CustomPaint(
                key: const ValueKey('tour-scrim'),
                painter: _SpotPainter(
                  spot: spot,
                  ring: scheme.primary,
                  radius: NymRadius.lg,
                ),
              ),
            ),
          ),
          if (!_measuring)
            Positioned.fill(
              child: SafeArea(
                child: CustomSingleChildLayout(
                  delegate: _CardPlace(
                      spot: spot,
                      safe: MediaQuery.paddingOf(context),
                      avoid: DuoRegions.of(context)),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 352),
                    child: Semantics(
                      scopesRoute: true,
                      namesRoute: true,
                      explicitChildNodes: true,
                      label: step.title,
                      child: card,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _SpotPainter extends CustomPainter {
  _SpotPainter({required this.spot, required this.ring, required this.radius});

  final Rect? spot;
  final Color ring;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final dim = Paint()..color = Colors.black.withValues(alpha: 0.62);
    final whole = Path()..addRect(Offset.zero & size);
    final hole = spot;
    if (hole == null) {
      canvas.drawPath(whole, dim);
      return;
    }
    final shape = RRect.fromRectAndRadius(hole, Radius.circular(radius));
    canvas.drawPath(
        Path.combine(PathOperation.difference, whole, Path()..addRRect(shape)), dim);
    canvas.drawRRect(
        shape.inflate(2),
        Paint()
          ..color = ring
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2);
  }

  @override
  bool shouldRepaint(_SpotPainter old) =>
      old.spot != spot || old.ring != ring || old.radius != radius;
}

class _CardPlace extends SingleChildLayoutDelegate {
  _CardPlace({required this.spot, required this.safe, this.avoid = const []});

  final Rect? spot;
  final EdgeInsets safe;
  final List<Rect> avoid;

  static const double edge = 12;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      BoxConstraints.loose(Size(
        (constraints.maxWidth - edge * 2).clamp(0, double.infinity),
        (constraints.maxHeight - edge * 2).clamp(0, double.infinity),
      ));

  @override
  Offset getPositionForChild(Size size, Size child) {
    final target = spot?.translate(-safe.left, -safe.top);
    final blocked = [for (final r in avoid) r.translate(-safe.left, -safe.top)];
    final maxX = (size.width - child.width - edge).clamp(edge, double.infinity);
    final maxY = (size.height - child.height - edge).clamp(edge, double.infinity);
    double clampX(double x) => x.clamp(edge, maxX);
    double clampY(double y) => y.clamp(edge, maxY);
    bool clear(Offset at) {
      final card = at & child;
      if (card.right > size.width + 0.5 || card.bottom > size.height + 0.5) return false;
      if (card.left < -0.5 || card.top < -0.5) return false;
      if (target != null && card.deflate(1).overlaps(target)) return false;
      return !blocked.any((r) => card.deflate(1).overlaps(r));
    }

    Offset dodge(Offset at) {
      if (clear(at)) return at;
      for (final r in blocked) {
        final card = at & child;
        if (!card.overlaps(r)) continue;
        final left = Offset(clampX(r.left - child.width - edge), at.dy);
        if (clear(left)) return left;
        final below = Offset(at.dx, clampY(r.bottom + edge));
        if (clear(below)) return below;
      }
      return at;
    }

    final centre = Offset(clampX((size.width - child.width) / 2), clampY((size.height - child.height) / 2));
    if (target == null) return dodge(centre);
    final middle = clampX(target.center.dx - child.width / 2);
    final level = clampY(target.top);
    final tries = <Offset>[
      Offset(middle, target.bottom + edge),
      Offset(middle, target.top - child.height - edge),
      Offset(target.right + edge, level),
      Offset(target.left - child.width - edge, level),
    ];
    for (final at in tries) {
      final moved = dodge(at);
      if (clear(moved)) return moved;
    }
    final fallback = [
      Offset(middle, maxY),
      Offset(middle, edge),
    ];
    for (final at in fallback) {
      final moved = dodge(at);
      if (clear(moved)) return moved;
    }
    return Offset(middle, maxY);
  }

  @override
  bool shouldRelayout(_CardPlace old) =>
      old.spot != spot || old.safe != safe || !listEquals(old.avoid, avoid);
}
