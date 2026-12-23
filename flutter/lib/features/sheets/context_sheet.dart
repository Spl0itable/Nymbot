import 'package:flutter/material.dart';

import '../../app.dart';
import '../../core/theme/theme.dart';
import '../../services/chat_engine.dart';
import '../../state/app_controller.dart';
import '../i18n/i18n.dart';
import '../nym_glyph.dart';
import 'sheet.dart';

const contextParts = ['system', 'standing', 'summary', 'messages', 'files', 'message', 'extras'];

Color contextPartColor(BuildContext context, String part) {
  final p = Theme.of(context).nym;
  final hues = [p.series1, p.series2, p.series3, p.series4, p.series5, p.series6, p.series7];
  return hues[contextParts.indexOf(part).clamp(0, contextParts.length - 1)];
}

String contextPartLabel(String part) => switch (part) {
      'system' => t("Nymbot's instructions"),
      'standing' => t('Your instructions and memory'),
      'summary' => t('Summary of earlier messages'),
      'messages' => t('Messages'),
      'files' => t('Files'),
      'message' => t('This message'),
      _ => t('Pictures, links and search'),
    };

String contextSizeLabel(String size) => switch (size) {
      'short' => t('Short'),
      'long' => t('Long'),
      _ => t('Standard'),
    };

String contextThousands(int tokens) {
  final k = (tokens / 1000).round();
  return '${k < 1 ? 1 : k}K';
}

String contextSizeHint(Map<String, dynamic>? pricing, String size) {
  final row = ChatEngine.estSize(pricing, size);
  if (row == null) return '';
  return t('Up to {n} messages, about {k} tokens.', {
    'n': figure(row.turns),
    'k': contextThousands(ChatEngine.estTokens(row.chars, ChatEngine.estBudgets(pricing))),
  });
}

Color contextLevelColor(BuildContext context, int percent) {
  if (percent >= 90) return Theme.of(context).danger;
  if (percent >= 70) return Theme.of(context).lightning;
  return Theme.of(context).colorScheme.primary;
}

class ContextMeter extends StatelessWidget {
  const ContextMeter({super.key, required this.use, required this.onTap, this.live});

  final ContextUse use;
  final VoidCallback onTap;
  final ({int tokens, int limit, int percent})? live;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final percent = live?.percent ?? use.percent;
    final level = contextLevelColor(context, percent);
    final label = '${t('Context')} $percent%';
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: InkWell(
        key: const ValueKey('context-meter'),
        borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 44),
          child: Align(
            widthFactor: 1,
            heightFactor: 1,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(NymRadius.pill),
                      child: SizedBox(
                        width: 28,
                        height: 4,
                        child: ColoredBox(
                          color: level.withValues(alpha: 0.25),
                          child: FractionallySizedBox(
                            alignment: AlignmentDirectional.centerStart,
                            widthFactor: (percent / 100).clamp(0.0, 1.0),
                            child: ColoredBox(color: level),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(label,
                        style: TextStyle(fontSize: NymType.xs, color: theme.hintColor)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class ContextSplit extends StatelessWidget {
  const ContextSplit({super.key, required this.use});

  final ContextUse use;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final shown = [
      for (final p in contextParts)
        if ((use.parts[p] ?? 0) > 0) p,
    ];
    final free = use.limit - use.used;
    return Semantics(
      label: t('{used} of {limit} tokens ({percent}%)',
          {'used': figure(use.used), 'limit': figure(use.limit), 'percent': use.percent}),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(NymRadius.pill),
        child: SizedBox(
          height: 8,
          child: ColoredBox(
            color: theme.dividerColor.withValues(alpha: 0.35),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var i = 0; i < shown.length; i++) ...[
                  if (i > 0) SizedBox(width: 2, child: ColoredBox(color: theme.colorScheme.surface)),
                  Expanded(
                    flex: use.parts[shown[i]]!,
                    child: ColoredBox(
                      key: ValueKey('context-part-${shown[i]}'),
                      color: contextPartColor(context, shown[i]),
                    ),
                  ),
                ],
                if (free > 0) Spacer(flex: free),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

Future<void> showContextSheet(BuildContext context, {String draft = ''}) async {
  final messenger = ScaffoldMessenger.of(context);
  await showNymSheet<void>(
    context,
    (_) => _ContextSheet(
      draft: draft,
      say: (text) {
        if (!messenger.mounted) return;
        messenger
          ..clearSnackBars()
          ..showSnackBar(SnackBar(
            content: UiText(text),
            duration: const Duration(seconds: 4),
          ));
      },
    ),
  );
}

class _ContextSheet extends StatefulWidget {
  const _ContextSheet({required this.draft, required this.say});

  final String draft;
  final void Function(String text) say;

  @override
  State<_ContextSheet> createState() => _ContextSheetState();
}

class _ContextSheetState extends State<_ContextSheet> {
  Future<void> _compact(AppController app) async {
    final nav = Navigator.of(context);
    final res = await app.compactNow();
    widget.say(res.text);
    if (mounted) nav.pop();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final theme = Theme.of(context);
    final conv = app.current;
    final use = app.contextUse(widget.draft);
    final live = app.liveContext(use);
    final hint = TextStyle(fontSize: NymType.sm, color: theme.hintColor);
    final size = ChatEngine.contextSizeOf(conv);
    final compact = app.compactState(conv);
    final summary = ChatEngine.summaryOf(app.messages);
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 4,
        bottom: MediaQuery.of(context).viewInsets.bottom + 16,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(t('Context'), style: theme.textTheme.titleMedium),
            const SizedBox(height: 6),
            Text(t('How much of this chat Nymbot reads before it answers. This is an estimate.'),
                style: const TextStyle(fontSize: NymType.md)),
            const SizedBox(height: 12),
            ContextSplit(use: use),
            const SizedBox(height: 6),
            if (live != null) ...[
              Text(
                t('This job is reading about {used} of {limit} tokens ({percent}%) right now. The parts below are what your next message sends.',
                    {'used': figure(live.tokens), 'limit': figure(live.limit), 'percent': live.percent}),
                key: const ValueKey('context-live'),
                style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 4),
            ],
            Text(
              t('{used} of {limit} tokens ({percent}%)',
                  {'used': figure(use.used), 'limit': figure(use.limit), 'percent': use.percent}),
              key: const ValueKey('context-total'),
              style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            for (final p in contextParts)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: [
                    Container(
                      width: 10,
                      height: 10,
                      decoration: BoxDecoration(
                        color: contextPartColor(context, p),
                        borderRadius: BorderRadius.circular(NymRadius.xs),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(child: Text(contextPartLabel(p), style: const TextStyle(fontSize: NymType.md))),
                    const SizedBox(width: 8),
                    Text(figure(use.parts[p] ?? 0),
                        key: ValueKey('context-tokens-$p'), style: const TextStyle(fontSize: NymType.md)),
                  ],
                ),
              ),
            if (use.outside > 0) ...[
              const SizedBox(height: 8),
              Text(
                use.outside == 1
                    ? t('1 earlier message is outside what Nymbot reads.')
                    : t('{n} earlier messages are outside what Nymbot reads.', {'n': figure(use.outside)}),
                key: const ValueKey('context-outside'),
                style: hint,
              ),
            ],
            if (app.contextSizesKnown) ...[
              const SizedBox(height: 16),
              Text(t('How much to read'), style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600)),
              const SizedBox(height: 2),
              for (final s in ChatEngine.contextSizes)
                ListTile(
                  key: ValueKey('context-size-$s'),
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  selected: s == size,
                  title: Text(contextSizeLabel(s)),
                  subtitle: Text(contextSizeHint(app.catalogPricing, s)),
                  trailing: s == size
                      ? NymGlyph('check', size: 18, color: theme.colorScheme.primary)
                      : null,
                  onTap: () => app.setContextSize(s),
                ),
              Text(t('Reading more costs more on every reply.'), style: hint),
            ],
            if (compact.offered) ...[
              const SizedBox(height: 16),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: OutlinedButton(
                  key: const ValueKey('context-compact'),
                  onPressed: compact.ready ? () => _compact(app) : null,
                  child: Text(compact.running ? t('Compacting…') : t('Compact now')),
                ),
              ),
              const SizedBox(height: 4),
              Text(
                compact.enough || compact.running
                    ? t('Summarizes the older messages so replies cost less. The messages stay on screen.')
                    : t('There is not enough to compact yet.'),
                key: const ValueKey('context-compact-hint'),
                style: hint,
              ),
            ],
            if (summary != null) ...[
              const SizedBox(height: 8),
              ExpansionTile(
                key: const ValueKey('context-summary'),
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: 8),
                expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
                shape: const Border(),
                collapsedShape: const Border(),
                title: Text(t('View summary'), style: const TextStyle(fontSize: NymType.md)),
                children: [
                  SelectableText(summary.text, style: const TextStyle(fontSize: NymType.md)),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
