import 'package:flutter/material.dart';

import '../../config.dart';
import '../../models/conversation.dart';
import '../../services/server_runs.dart';
import '../../services/team.dart';
import '../i18n/i18n.dart';
import '../credit_notes.dart';
import '../purchase_policy.dart';
import 'credits_sheet.dart';
import 'sheet.dart';
import '../../core/theme/theme.dart';

/// What the worker actually charged for one reply, not a re-run estimate.
List<(String, String)> costRows(BuildContext context, ChatMessage m,
    {Map<String, dynamic>? catalog}) {
  final pro = chargedPro(m);
  final credits = ServerRuns.totalCost(m.cost, m.serverRunCredits);
  final sats = credits * (NymbotConfig.satsPerCredit[pro ? 'pro' : 'standard'] ?? 1);
  final charged = {'n': ServerRuns.credits(credits)};
  final rows = <(String, String)>[
    (t('Charged'), pro ? t('{n} Pro credits', charged) : t('{n} Standard credits', charged)),
    (t('Tier'), pro ? t('Pro') : t('Standard')),
    (t('Model'), m.model ?? t('Auto-routed')),
    if (!creditPurchasesDisabled && sats > 0)
      (t("At today's price"), sats < 1 ? t('under 1 sat') : t('{n} sats', {'n': figure(sats)})),
  ];
  if (m.calls > 1) rows.add((t('Model calls'), '${m.calls}'));
  if (m.task != null) rows.add((t('Routed as'), m.task!));
  if (m.repos.isNotEmpty) {
    rows.add((t('Repositories read'), m.repos.join(', ')));
  }
  if (m.sources.isNotEmpty) {
    rows.add((t('Sources read'), '${m.sources.length}'));
  }
  if (m.serverRunCredits > 0) {
    rows.add((t('Server runs'),
        t('{n} Pro credits', {'n': ServerRuns.credits(m.serverRunCredits)})));
  }
  rows.addAll(Team.costRows(m.team, catalog));
  final at = m.at.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  rows.add((t('When'), '${at.year}-${two(at.month)}-${two(at.day)} '
      '${two(at.hour)}:${two(at.minute)}'));
  return rows;
}

Future<void> showCostSheet(BuildContext context, ChatMessage m,
        {Map<String, dynamic>? catalog}) =>
    showNymSheet<void>(
      context,
      (_) => _CostSheet(message: m, catalog: catalog),
    );

class _CostSheet extends StatelessWidget {
  const _CostSheet({required this.message, this.catalog});

  final ChatMessage message;
  final Map<String, dynamic>? catalog;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final rows = costRows(context, message, catalog: catalog);

    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 16,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(t('What this reply cost'),
                style: theme.textTheme.titleMedium),
            const SizedBox(height: 10),
            for (final row in rows)
              Container(
                padding: const EdgeInsets.symmetric(vertical: 7),
                decoration: BoxDecoration(
                  border:
                      Border(bottom: BorderSide(color: theme.dividerColor)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text(row.$1,
                          style: TextStyle(
                              fontSize: NymType.md, color: theme.hintColor)),
                    ),
                    const SizedBox(width: 12),
                    Flexible(
                      child: Text(
                        row.$2,
                        textAlign: TextAlign.right,
                        style: const TextStyle(
                            fontSize: NymType.md, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: 10),
            Text(
              chargedPro(message)
                  ? t("A Pro reply costs the model's base and then scales with the "
                      'length of the answer, up to that model\'s cap. The cap is '
                      'held when you send and only the real cost is taken.')
                  : t('A Standard reply is metered on the tokens it used, at the rates '
                      'of the model the router picked for it.'),
              style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
            ),
            if (!creditPurchasesDisabled) ...[
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () {
                  Navigator.of(context).pop();
                  showCreditsSheet(context, tier: chargedPro(message) ? 'pro' : 'standard');
                },
                child: Text(addCreditsLabel(chargedPro(message) ? 'pro' : 'standard')),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
