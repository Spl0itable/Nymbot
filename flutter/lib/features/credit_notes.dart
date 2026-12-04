import 'dart:async';

import 'package:flutter/material.dart';

import '../app.dart';
import '../models/conversation.dart';
import 'i18n/i18n.dart';
import 'purchase_policy.dart';
import 'sheets/credits_sheet.dart';
import 'sheets/models_sheet.dart';

class CreditNote {
  const CreditNote(this.kind, {this.pro = false, this.need, this.have});

  final String kind;
  final bool pro;
  final double? need;
  final double? have;

  String get tier => pro ? 'pro' : 'standard';

  static const _kinds = {'low', 'out', 'free', 'empty', 'pick'};

  static final RegExp _out = RegExp(
      r'^You are out of (?:Pro )?credits\.'
      r'|^Not enough (?:Pro )?credits — your balance changed\.'
      r'|credits and you have \d[\d,]*(?:\.\d+)?\. Type \?buy for more\.'
      r'|Type \?buy and switch to Pro to top up');
  static final RegExp _held = RegExp(r'^Another reply is still using part of your');
  static final RegExp _proWord = RegExp(r'\bPro\b');
  static final RegExp _need = RegExp(
      r'(?:needs?(?: at least| up to)?|costs(?: up to)?|reserve(?: up to)?) (\d[\d,]*(?:\.\d+)?) (?:Pro )?credits');
  static final RegExp _have = RegExp(r'[Yy]ou have (\d[\d,]*(?:\.\d+)?)');
  static final RegExp _low = RegExp(
      r'^(Pro |Standard )?[Cc]redits running low: (\d[\d,]*(?:\.\d+)?) left\.(?: Tap Buy to top up\.)?$');
  static final RegExp _empty = RegExp(r'^@\S+ answers from your Pro balance, which is empty[.,]');
  static final RegExp _free = RegExp(r"^(?:That is today's free replies used\.|This address has used today's free replies)");

  Map<String, dynamic> toJson() => {
        'kind': kind,
        if (kind == 'low' || kind == 'out' || kind == 'empty') 'tier': tier,
        'need': ?need,
        'have': ?have,
      };

  static CreditNote? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final kind = raw['kind'];
    if (kind is! String || !_kinds.contains(kind)) return null;
    return CreditNote(kind,
        pro: raw['tier'] == 'pro',
        need: (raw['need'] as num?)?.toDouble(),
        have: (raw['have'] as num?)?.toDouble());
  }

  static CreditNote? outOf(String text, {bool? pro, double? need, double? have, bool known = false}) {
    if (_held.hasMatch(text)) return null;
    if (!known && !_out.hasMatch(text)) return null;
    double? read(RegExp re) {
      final m = re.firstMatch(text);
      return m == null ? null : double.tryParse(m[1]!.replaceAll(',', ''));
    }

    final needed = read(_need) ?? ((need ?? 0) > 0 ? need : null);
    return CreditNote('out',
        pro: (pro ?? false) || _proWord.hasMatch(text),
        need: needed,
        have: read(_have) ?? (needed == null ? null : have));
  }

  static CreditNote? of(ChatMessage m) {
    if (m.role != ChatRole.note && m.role != ChatRole.error) return null;
    return fromJson(m.credit) ?? outOf(m.content) ?? _stored(m.content);
  }

  static CreditNote? _stored(String text) {
    final low = _low.firstMatch(text);
    if (low != null) {
      return CreditNote('low', pro: low[1] == 'Pro ', have: double.tryParse(low[2]!.replaceAll(',', '')));
    }
    if (_empty.hasMatch(text)) return const CreditNote('empty', pro: true);
    if (_free.hasMatch(text)) return const CreditNote('free');
    return null;
  }

  String? get text {
    final left = have;
    if (kind == 'low' && left != null) {
      final n = {'n': creditFigure(left)};
      return pro ? t('Pro credits running low: {n} left.', n) : t('Standard credits running low: {n} left.', n);
    }
    if (kind != 'out') return null;
    final head = pro ? t("You're out of Pro credits.") : t("You're out of Standard credits.");
    final n = need, m = have;
    if (n == null || m == null) return head;
    return '$head ${t('This needs about {n}; you have {m}.', {'n': creditFigure(n), 'm': creditFigure(m)})}';
  }
}

String noteText(ChatMessage m) {
  final note = CreditNote.of(m);
  if (note == null || m.support) return shownContent(m);
  final own = note.text;
  if (own != null) return own;
  if (creditPurchasesDisabled) return withoutBuyHints(m.content);
  return kIosClientBuyRewrites.fold(m.content, (s, r) => s.replaceAll(r.$1, r.$2));
}

bool chargedPro(ChatMessage m) => m.pro ?? (m.model != null || m.serverRunCredits > 0);

String addCreditsLabel(String tier) => tier == 'pro' ? t('Add Pro credits') : t('Add Standard credits');

class CreditActions extends StatelessWidget {
  const CreditActions({super.key, required this.message, required this.note});

  final ChatMessage message;
  final CreditNote note;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, (a) => [a.proTier]);
    final id = message.id;
    final buying = !creditPurchasesDisabled;
    final buttons = <Widget>[
      if (buying && const {'low', 'out', 'empty'}.contains(note.kind))
        OutlinedButton(
          key: ValueKey('credit-add-$id'),
          onPressed: () => unawaited(showCreditsSheet(context, tier: note.tier)),
          child: Text(addCreditsLabel(note.tier)),
        ),
      if (buying && note.kind == 'free')
        OutlinedButton(
          key: ValueKey('credit-get-$id'),
          onPressed: () => unawaited(showCreditsSheet(context)),
          child: Text(t('Get credits')),
        ),
      if (note.kind == 'out' && note.pro && app.proTier)
        TextButton(
          key: ValueKey('credit-standard-$id'),
          onPressed: () => unawaited(app.useStandard()),
          child: Text(t('Use Standard instead')),
        ),
      if (note.kind == 'pick')
        OutlinedButton(
          key: ValueKey('credit-pick-$id'),
          onPressed: () => unawaited(showModelsSheet(context)),
          child: Text(t('Pick a Pro model')),
        ),
    ];
    if (buttons.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      child: Wrap(spacing: 6, runSpacing: 4, children: buttons),
    );
  }
}
