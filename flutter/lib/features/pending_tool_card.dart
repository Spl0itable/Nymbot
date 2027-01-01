import 'package:flutter/material.dart';

import '../app.dart';
import '../core/theme/theme.dart';
import '../core/utils/cut_text.dart';
import '../services/chat_engine.dart' show ApprovalCost;
import '../services/server_runs.dart';
import 'credit_notes.dart';
import 'i18n/i18n.dart';
import 'purchase_policy.dart';
import 'server_run_artifacts.dart';
import 'sheets/credits_sheet.dart';

class ApprovalCostLine extends StatelessWidget {
  const ApprovalCostLine({super.key, required this.cost});

  final ApprovalCost cost;

  static String? _continueLine(BuildContext context) {
    final app = context.dependOnInheritedWidgetOfExactType<AppScope>()?.notifier;
    if (app == null) return null;
    final cap = app.settings.autoContinue;
    if (cap < 0) {
      return t('If it runs out of room, it carries on by itself until your Pro balance runs out. You can change this in Settings.');
    }
    if (cap > 0) {
      return t('If it runs out of room, it carries on by itself for up to {n} more Pro credits. You can change this in Settings.',
          {'n': figure(cap)});
    }
    return t('If it runs out of room, it stops and asks you. You can change this in Settings.');
  }

  static bool _anon(BuildContext context) {
    final scope = context.getElementForInheritedWidgetOfExactType<AppScope>()?.widget;
    return scope is AppScope && scope.notifier.spendingAnon;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final hint = TextStyle(fontSize: NymType.sm, color: theme.hintColor);
    String fmt(double v) => creditAmount(v, cost.metered);
    final low = fmt(cost.low);
    final top = fmt(cost.max);
    final range = low == top
        ? (cost.pro ? t('Estimated cost: about {n} Pro credits', {'n': low}) : t('Estimated cost: about {n} Standard credits', {'n': low}))
        : (cost.pro
            ? t('Estimated cost: {low}–{max} Pro credits', {'low': low, 'max': top})
            : t('Estimated cost: {low}–{max} Standard credits', {'low': low, 'max': top}));
    final have = cost.have;
    String? warn;
    Color? tone;
    if (have != null && have < cost.low) {
      warn = t('Not enough credits to carry on. Top up before you approve.');
      tone = theme.colorScheme.error;
    } else if (have != null && have < cost.max) {
      warn = t('Your balance may run out before this finishes.');
      tone = theme.colorScheme.tertiary;
    }
    final budget = cost.pro ? _continueLine(context) : null;
    return Padding(
      key: const ValueKey('approval-cost'),
      padding: const EdgeInsets.only(top: 4, bottom: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(range, style: const TextStyle(fontSize: NymType.sm, fontWeight: FontWeight.w600)),
          if (have != null)
            Text(
              cost.pro
                  ? t('You have {n} Pro credits', {'n': creditAmount(have, true)})
                  : t('You have {n} Standard credits', {'n': creditAmount(have, true)}),
              style: hint,
            ),
          if (warn != null) Text(warn, key: const ValueKey('approval-cost-warn'), style: TextStyle(fontSize: NymType.sm, color: tone)),
          if (budget != null) Text(budget, key: const ValueKey('approval-cost-budget'), style: hint),
          if (warn != null && !creditPurchasesDisabled && !_anon(context))
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: OutlinedButton(
                key: const ValueKey('approval-add-credits'),
                onPressed: () => showCreditsSheet(context, tier: cost.pro ? 'pro' : 'standard'),
                child: Text(addCreditsLabel(cost.pro ? 'pro' : 'standard')),
              ),
            ),
        ],
      ),
    );
  }
}

class PendingToolCard extends StatefulWidget {
  const PendingToolCard({
    super.key,
    required this.pending,
    this.onAllow,
    this.onDeny,
    this.onAlwaysAllow,
    this.cost,
  });

  static const previewChars = 2000;

  final Map<String, dynamic> pending;
  final ApprovalCost? cost;
  final VoidCallback? onAllow;
  final VoidCallback? onDeny;
  final VoidCallback? onAlwaysAllow;

  @override
  State<PendingToolCard> createState() => _PendingToolCardState();
}

class _PendingToolCardState extends State<PendingToolCard> {
  bool _all = false;

  Widget _frame(BuildContext context, bool settled, List<Widget> children) {
    final theme = Theme.of(context);
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: BoxDecoration(
        border: Border.all(
          color: settled ? theme.dividerColor : theme.colorScheme.primary,
        ),
        borderRadius: BorderRadius.circular(NymRadius.md),
      ),
      child: Opacity(
        opacity: settled ? 0.75 : 1,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
      ),
    );
  }

  Widget? _staged(BuildContext context, Object? raw) {
    if (raw is! Map || raw['files'] is! List) return null;
    final files = [
      for (final f in raw['files'] as List)
        if (f is Map && '${f['path'] ?? ''}'.isNotEmpty) f,
    ];
    if (files.isEmpty) return null;
    final theme = Theme.of(context);
    final hint = TextStyle(fontSize: NymType.sm, color: theme.hintColor);
    const mono = TextStyle(fontSize: NymType.xs, fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback);
    final branch = '${raw['branch'] ?? ''}';
    final shown = files.take(ServerRuns.stagedShown).toList();
    final more = ((raw['more'] as num?)?.toInt() ?? 0) + files.length - shown.length;
    String diff(Map f) {
      if (f['deleted'] == true) return t('deleted');
      final added = (f['added'] as num?)?.toInt() ?? 0;
      final removed = (f['removed'] as num?)?.toInt() ?? 0;
      return [if (added > 0) '+$added', if (removed > 0) '\u2212$removed'].join(' ');
    }

    return Column(
      key: const ValueKey('server-run-staged'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 4),
        Text(
          branch.isNotEmpty ? t('Staged changes on {branch}:', {'branch': branch}) : t('Staged changes:'),
          style: hint,
        ),
        for (final f in shown)
          Text.rich(
            TextSpan(children: [
              TextSpan(text: '${f['path']}'),
              if (diff(f).isNotEmpty) TextSpan(text: '  ${diff(f)}', style: TextStyle(color: theme.hintColor)),
            ]),
            style: mono,
          ),
        if (more > 0) Text(t('+{n} more', {'n': more}), style: hint),
        if (raw['unreviewed'] == true)
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Text(
              t("You haven't reviewed these staged changes. If you allow this run, they go to the server with it."),
              key: const ValueKey('server-run-staged-warn'),
              style: TextStyle(fontSize: NymType.sm, color: theme.colorScheme.error),
            ),
          ),
      ],
    );
  }

  Widget _actions(BuildContext context, String state) {
    final hint = TextStyle(fontSize: NymType.sm, color: Theme.of(context).hintColor);
    if (state == 'allowed') return Text(t('Allowed once.'), style: hint);
    if (state == 'denied') return Text(t('Declined. Nothing was run.'), style: hint);
    if (state == 'expired') return Text(t('Expired. Nothing was run.'), style: hint);
    final cost = widget.cost;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (cost != null) ApprovalCostLine(cost: cost),
        Wrap(
          spacing: 8,
          children: [
            FilledButton(onPressed: widget.onAllow, child: Text(t('Allow once'))),
            OutlinedButton(onPressed: widget.onDeny, child: Text(t('Decline'))),
          ],
        ),
      ],
    );
  }

  Widget _siteCheck(BuildContext context) {
    final theme = Theme.of(context);
    final pending = widget.pending;
    final state = pending['state'] as String? ?? 'waiting';
    final hint = TextStyle(fontSize: NymType.sm, color: theme.hintColor);
    const mono = TextStyle(fontSize: NymType.sm, fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback);
    final steps = pending['steps'] is List ? (pending['steps'] as List).map((s) => '$s').toList() : const <String>[];
    return _frame(context, state != 'waiting', [
      Text(t('Nymbot wants to check a website in a headless browser'),
          style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600)),
      const SizedBox(height: 4),
      SelectableText('${pending['url'] ?? pending['command'] ?? ''}', key: const ValueKey('site-check-url'), style: mono),
      for (var i = 0; i < steps.length; i++)
        Text('${i + 1}. ${steps[i]}', style: mono.copyWith(fontSize: NymType.xs)),
      const SizedBox(height: 4),
      Text(t('Time limit: {time}', {'time': ServerRuns.minutes((pending['timeoutSec'] as num?)?.toInt() ?? 0)}), style: hint),
      if ((pending['surcharge'] as num? ?? 0) > 1)
        ...serverRunSurchargeLines(context, (pending['creditsPerMinute'] as num?)?.toDouble() ?? 0),
      Text(
        t('Up to {credits} Pro credits', {'credits': ServerRuns.credits((pending['maxCredits'] as num?)?.toDouble() ?? 0)}),
        style: const TextStyle(fontSize: NymType.sm, fontWeight: FontWeight.w600),
      ),
      const SizedBox(height: 6),
      _actions(context, state),
    ]);
  }

  Widget _serverRun(BuildContext context) {
    final theme = Theme.of(context);
    final pending = widget.pending;
    final state = pending['state'] as String? ?? 'waiting';
    final image = '${pending['image'] ?? ''}';
    final scope = context.getElementForInheritedWidgetOfExactType<AppScope>();
    final label = scope == null ? image : AppScope.read(context).runnerLabel(image);
    final timeout = (pending['timeoutSec'] as num?)?.toInt() ?? 0;
    final credits = (pending['maxCredits'] as num?)?.toDouble() ?? 0;
    final repo = '${pending['repo'] ?? ''}';
    final hint = TextStyle(fontSize: NymType.sm, color: theme.hintColor);
    final staged = _staged(context, pending['staged']);
    return _frame(context, state != 'waiting', [
      Text(
        pending['team'] == true
            ? t('The team lead wants to run a command on a Nymbot server')
            : t('Nymbot wants to run a command on a Nymbot server'),
        style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600),
      ),
      const SizedBox(height: 4),
      if (repo.isNotEmpty) Text(t('Repository: {repo}', {'repo': repo}), style: hint),
      Text(t('Image: {image}', {'image': label}), style: hint),
      const SizedBox(height: 4),
      Container(
        width: double.infinity,
        constraints: const BoxConstraints(maxHeight: 200),
        padding: const EdgeInsets.all(6),
        decoration: BoxDecoration(
          border: Border.all(color: theme.dividerColor),
          borderRadius: BorderRadius.circular(NymRadius.sm),
        ),
        child: SingleChildScrollView(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: SelectableText(
              '${pending['command'] ?? ''}',
              key: const ValueKey('server-run-command'),
              style: const TextStyle(
                  fontSize: NymType.sm, fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback),
            ),
          ),
        ),
      ),
      const SizedBox(height: 4),
      Text(t('Time limit: {time}', {'time': ServerRuns.minutes(timeout)}), style: hint),
      if ((pending['surcharge'] as num? ?? 0) > 1)
        ...serverRunSurchargeLines(context, (pending['creditsPerMinute'] as num?)?.toDouble() ?? 0),
      Text(
        t('Up to {credits} Pro credits', {'credits': ServerRuns.credits(credits)}),
        style: const TextStyle(fontSize: NymType.sm, fontWeight: FontWeight.w600),
      ),
      if (((pending['keptMinutes'] as num?) ?? 0) > 0)
        Text(
          t('Includes keeping the server ready for the next command, for up to {time}, at its base rate',
              {'time': ServerRuns.minutes((pending['keptMinutes'] as num).toInt() * 60)}),
          key: const ValueKey('server-run-kept'),
          style: hint,
        ),
      ?staged,
      const SizedBox(height: 6),
      _actions(context, state),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    if (widget.pending['kind'] == 'server-run' && widget.pending['check'] == true) return _siteCheck(context);
    if (widget.pending['kind'] == 'server-run') return _serverRun(context);
    final theme = Theme.of(context);
    final pending = widget.pending;
    final args = '${pending['args'] ?? '{}'}';
    final long = args.length > PendingToolCard.previewChars;
    final shown = long && !_all ? cutText(args, PendingToolCard.previewChars) : args;
    final given = pending['argsLength'];
    final total = given is num && given > args.length ? given.toInt() : args.length;
    final hidden = total - shown.length;
    final state = pending['state'] as String? ?? 'waiting';
    final settled = state != 'waiting';
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: BoxDecoration(
        border: Border.all(
          color: settled ? theme.dividerColor : theme.colorScheme.primary,
        ),
        borderRadius: BorderRadius.circular(NymRadius.md),
      ),
      child: Opacity(
        opacity: settled ? 0.75 : 1,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              pending['team'] == true
                  ? t('The team lead wants to run {tool} on {connector}',
                      {'tool': '${pending['tool']}', 'connector': '${pending['connector']}'})
                  : t('Nymbot wants to run {tool} on {connector}',
                      {'tool': '${pending['tool']}', 'connector': '${pending['connector']}'}),
              style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: _all ? 360 : 160),
              child: SingleChildScrollView(
                child: SelectableText(
                  shown,
                  style: TextStyle(
                      fontSize: NymType.sm,
                      fontFamily: kMonoFamily,
                      fontFamilyFallback: kMonoFallback,
                      color: theme.hintColor),
                ),
              ),
            ),
            if (long || hidden > 0)
              Row(
                children: [
                  if (hidden > 0)
                    Expanded(
                      child: Text(
                        t('… {n} more characters', {'n': hidden}),
                        style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
                      ),
                    )
                  else
                    const Spacer(),
                  if (long)
                    TextButton(
                      onPressed: () => setState(() => _all = !_all),
                      child: Text(_all ? t('Show less') : t('Show all')),
                    ),
                ],
              ),
            if (pending['destructive'] == true) ...[
              const SizedBox(height: 4),
              Text(
                t('The connector marks this tool as able to change or delete things.'),
                style: TextStyle(fontSize: NymType.sm, color: theme.colorScheme.error),
              ),
            ],
            if (pending['readOnly'] != true) ...[
              const SizedBox(height: 4),
              Text(
                t('Can\'t be undone from Nymbot'),
                key: const ValueKey('pending-final'),
                style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
              ),
            ],
            const SizedBox(height: 6),
            if (state == 'allowed')
              Text(t('Allowed once.'), style: TextStyle(fontSize: NymType.sm, color: theme.hintColor))
            else if (state == 'denied')
              Text(t('Denied. Nothing was run.'),
                  style: TextStyle(fontSize: NymType.sm, color: theme.hintColor))
            else if (state == 'expired')
              Text(t('Expired. Nothing was run.'),
                  style: TextStyle(fontSize: NymType.sm, color: theme.hintColor))
            else ...[
              if (widget.cost != null) ApprovalCostLine(cost: widget.cost!),
              Wrap(
                spacing: 8,
                children: [
                  FilledButton(
                    onPressed: widget.onAllow,
                    child: Text(t('Allow once')),
                  ),
                  if (widget.onAlwaysAllow != null && pending['destructive'] != true && pending['team'] != true)
                    OutlinedButton(
                      onPressed: widget.onAlwaysAllow,
                      child: Text(t('Always allow this tool')),
                    ),
                  OutlinedButton(
                    onPressed: widget.onDeny,
                    child: Text(t('Deny')),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
