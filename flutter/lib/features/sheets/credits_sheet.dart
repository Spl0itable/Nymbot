import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app.dart';
import '../../config.dart';
import '../../core/theme/theme.dart';
import '../../state/app_controller.dart';
import '../i18n/i18n.dart';
import '../purchase_policy.dart';
import 'gift_sheet.dart';
import '../wallet/wallet_service.dart';
import 'sheet.dart';
import 'wallet_sheet.dart';
import '../nym_glyph.dart';

Future<void> showCreditsSheet(BuildContext context,
        {int? credits, String? reason, bool toAnon = false, String? tier}) =>
    showNymSheet<void>(
      context,
      (_) => _CreditsSheet(credits: credits, reason: reason, toAnon: toAnon, tier: tier),
    );

const Map<String, List<int>> creditPresets = {
  'standard': [25, 50, 100, 250, 500],
  'pro': [5, 10, 25, 50, 100],
};

class _CreditsSheet extends StatefulWidget {
  const _CreditsSheet({this.credits, this.reason, this.toAnon = false, this.tier});

  final int? credits;
  final String? reason;
  final bool toAnon;
  final String? tier;

  @override
  State<_CreditsSheet> createState() => _CreditsSheetState();
}

class _CreditsSheetState extends State<_CreditsSheet> {
  final _amount = TextEditingController(text: '50');
  String _tier = 'standard';
  int _step = 1;
  bool _other = false;
  bool _byHand = false;
  late bool _toAnon = widget.toAnon;

  @override
  void initState() {
    super.initState();
    final app = AppScope.read(context);
    final held = app.invoice;
    if (held != null) {
      _tier = held.tier;
      _amount.text = '${held.credits}';
      _other = !_presets.contains(held.credits);
      _step = 3;
      return;
    }
    app.invoiceStatus = null;
    if (creditPurchasesDisabled) return;
    final credits = widget.credits != null && widget.credits! > 0 ? widget.credits : null;
    final tier = widget.tier ?? (credits != null ? (app.proTier ? 'pro' : 'standard') : null);
    if (tier != null) _choose(tier, amount: credits);
  }

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  List<int> get _presets => creditPresets[_tier] ?? creditPresets['standard']!;

  int get _credits => int.tryParse(_amount.text) ?? 0;
  int _satsOf(int credits) => credits * (NymbotConfig.satsPerCredit[_tier] ?? 10);

  void _choose(String tier, {int? amount}) {
    _tier = tier;
    _step = 2;
    final n = amount ?? (tier == 'pro' ? 10 : 50);
    _amount.text = '$n';
    _other = !_presets.contains(n);
  }

  String _priceLine(AppController app) {
    final sats = _satsOf(_credits);
    final line = _tier == 'pro'
        ? (_credits == 1
            ? t('1 Pro credit = {sats} sats', {'sats': figure(sats)})
            : t('{n} Pro credits = {sats} sats',
                {'n': figure(_credits), 'sats': figure(sats)}))
        : (_credits == 1
            ? t('1 credit = {sats} sats', {'sats': figure(sats)})
            : t('{n} credits = {sats} sats',
                {'n': figure(_credits), 'sats': figure(sats)}));
    final got = app.creditsCredited(_credits, _tier);
    if (got <= _credits) return line;
    final pct = (app.bulkBonusRate(_credits, _tier) * 100).round();
    return '$line '
        '${t('— you get {n}, with the {pct}% bulk bonus', {'n': figure(got), 'pct': '$pct'})}';
  }

  String _pricingNote() => _tier == 'pro'
      ? t('Every reply is metered on the tokens it uses, so an ordinary '
          'question costs a fraction of a credit. Context you have already '
          'sent is billed at a tenth of the fresh rate.')
      : t('Every reply is metered on the tokens it uses, so a short question '
          'costs a fraction of a credit. Coding and reasoning questions cost '
          'more, because they are routed to bigger models.');

  Future<void> _buy() async {
    final ok = await AppScope.read(context).createInvoice(_credits, _tier, toAnon: _toAnon);
    if (ok && mounted) setState(() => _step = 3);
  }

  Future<void> _checkPaid() =>
      AppScope.read(context).checkInvoice(manual: true);

  String _title() => _tier == 'pro' ? t('Add Pro credits') : t('Add Standard credits');

  /// Must stay a plain statement with no tap target; see purchase_policy.dart.
  Widget _purchasesDisabledNote(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(NymRadius.lg),
        border: Border.all(color: Theme.of(context).dividerColor),
      ),
      child: Text(
        t('Credits you already have work here as usual.'),
        style: TextStyle(fontSize: NymType.sm, height: 1.45, color: Theme.of(context).hintColor),
      ),
    );
  }

  Widget _card(BuildContext context, AppController app, String tier, {bool fill = false}) {
    final theme = Theme.of(context);
    final pro = tier == 'pro';
    final value = pro ? app.proBalance : app.standardBalance;
    final accent = pro ? theme.colorScheme.secondary : theme.colorScheme.primary;
    final buying = !creditPurchasesDisabled;
    final hint = TextStyle(fontSize: NymType.md, height: 1.35, color: theme.hintColor);
    return Container(
      key: ValueKey('credits-card-$tier'),
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.5),
        borderRadius: BorderRadius.circular(NymRadius.lg),
        border: Border.all(color: accent.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: fill ? MainAxisSize.max : MainAxisSize.min,
        children: [
          Text(pro ? t('Pro') : t('Standard'),
              style: TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600, color: accent)),
          const SizedBox(height: 2),
          Text(
            value == null ? '—' : t('{n} credits', {'n': creditFigure(value)}),
            style: const TextStyle(fontSize: NymType.xl, fontWeight: FontWeight.w700, height: 1.2),
          ),
          const SizedBox(height: 6),
          Text(
            pro
                ? t('The model you choose, like Claude, GPT or Gemini, plus repositories, deep research, video and frontier image models.')
                : t('Everyday answers. Nymbot picks a fast model for each question.'),
            style: hint,
          ),
          if (buying) ...[
            if (fill) const Spacer(),
            const SizedBox(height: 4),
            Text(
              t('{n} sats per credit', {'n': figure(NymbotConfig.satsPerCredit[tier] ?? 10)}),
              style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).lightning),
            ),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                key: ValueKey('credits-add-$tier'),
                style: pro ? FilledButton.styleFrom(backgroundColor: theme.colorScheme.secondary) : null,
                onPressed: () => setState(() {
                  app.invoiceStatus = null;
                  _choose(tier);
                }),
                child: Text(pro ? t('Add Pro credits') : t('Add Standard credits')),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Read via [AppScope.of] so a purchase landing while open shows here.
  Widget _balances(BuildContext context, AppController app) {
    final theme = Theme.of(context);
    final free = app.onFreeReplies;
    final left = app.freeLeft;
    final reason = widget.reason;
    return Column(
      key: const ValueKey('credits-step-balances'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(t('Credits'), style: theme.textTheme.titleMedium),
        if (reason != null) ...[
          const SizedBox(height: 8),
          Text(reason,
              key: const ValueKey('credits-reason'),
              style: const TextStyle(fontSize: NymType.md, height: 1.35)),
        ],
        if (free) ...[
          const SizedBox(height: 8),
          Text(
            left == null
                ? t("You're on today's free replies.")
                : t('Free replies left today: {n}.', {'n': figure(left)}),
            key: const ValueKey('credits-free-left'),
            style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600),
          ),
        ],
        const SizedBox(height: 12),
        LayoutBuilder(builder: (context, box) {
          if (box.maxWidth < 560) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [_card(context, app, 'standard'), const SizedBox(height: 10), _card(context, app, 'pro')],
            );
          }
          return IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(child: _card(context, app, 'standard', fill: true)),
                const SizedBox(width: 10),
                Expanded(child: _card(context, app, 'pro', fill: true)),
              ],
            ),
          );
        }),
        const SizedBox(height: 10),
        Text(
          t('The two balances are separate: Standard credits pay for Standard replies, Pro credits for Pro.'),
          style: TextStyle(fontSize: NymType.sm, height: 1.35, color: theme.hintColor),
        ),
        if (creditPurchasesDisabled) ...[
          const SizedBox(height: 10),
          _purchasesDisabledNote(context),
        ],
        const SizedBox(height: 4),
        ListTile(
          key: const ValueKey('credits-redeem'),
          contentPadding: EdgeInsets.zero,
          title: Text(t('Redeem a gift code'), style: const TextStyle(fontSize: NymType.base)),
          trailing: NymGlyph('chevron', size: 18, color: theme.hintColor, quarterTurns: 3),
          onTap: () => showRedeemGiftSheet(context),
        ),
      ],
    );
  }

  Widget _header(BuildContext context, VoidCallback back) {
    final theme = Theme.of(context);
    return Row(
      children: [
        TextButton.icon(
          key: const ValueKey('credits-back'),
          style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8)),
          onPressed: back,
          icon: NymGlyph('chevron', size: 16, color: theme.colorScheme.primary, quarterTurns: 1),
          label: Text(t('Back')),
        ),
        const SizedBox(width: 4),
        Expanded(
          child: Text(_title(), style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis),
        ),
      ],
    );
  }

  Widget _option(BuildContext context, {required Key key, required bool selected, required VoidCallback onTap, required List<Widget> children}) {
    final theme = Theme.of(context);
    final radius = BorderRadius.circular(NymRadius.lg);
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected
            ? Theme.of(context).lightning.withValues(alpha: 0.10)
            : theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.4),
        borderRadius: radius,
        child: InkWell(
          key: key,
          borderRadius: radius,
          mouseCursor: SystemMouseCursors.click,
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              borderRadius: radius,
              border: Border.all(
                color: selected ? Theme.of(context).lightning : theme.dividerColor,
                width: selected ? 1.5 : 1,
              ),
            ),
            child: Row(children: children),
          ),
        ),
      ),
    );
  }

  Widget _amounts(BuildContext context, AppController app) {
    final theme = Theme.of(context);
    final busy = app.invoiceBusy;
    final status = app.invoiceStatus;
    final reason = widget.reason;
    final picked = _other ? null : _credits;
    return Column(
      key: const ValueKey('credits-step-amount'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        _header(context, () => setState(() {
              _step = 1;
              app.invoiceStatus = null;
            })),
        const SizedBox(height: 8),
        for (final n in _presets) ...[
          _option(
            context,
            key: ValueKey('credits-preset-$n'),
            selected: picked == n,
            onTap: () => setState(() {
              _other = false;
              _amount.text = '$n';
            }),
            children: [
              Expanded(
                child: Text(t('{credits} credits · {sats} sats', {'credits': figure(n), 'sats': figure(_satsOf(n))}),
                    style: const TextStyle(fontSize: NymType.base)),
              ),
              if (app.creditsCredited(n, _tier) > n)
                Text(
                  t('+{n} bonus', {'n': figure(app.creditsCredited(n, _tier) - n)}),
                  style: TextStyle(fontSize: NymType.sm, fontWeight: FontWeight.w600, color: Theme.of(context).lightning),
                ),
            ],
          ),
          const SizedBox(height: 6),
        ],
        _option(
          context,
          key: const ValueKey('credits-other'),
          selected: _other,
          onTap: () => setState(() => _other = true),
          children: [Expanded(child: Text(t('Other amount'), style: const TextStyle(fontSize: NymType.base)))],
        ),
        if (_other) ...[
          const SizedBox(height: 6),
          TextField(
            controller: _amount,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: t('Credits')),
            onChanged: (_) => setState(() {}),
          ),
          if (_credits > 0) ...[
            const SizedBox(height: 6),
            Text(_priceLine(app), style: const TextStyle(fontSize: NymType.sm)),
          ],
        ],
        if (!app.spendingAnon)
          Theme(
            data: theme.copyWith(dividerColor: Colors.transparent),
            child: ExpansionTile(
              key: const ValueKey('credits-more'),
              tilePadding: EdgeInsets.zero,
              childrenPadding: EdgeInsets.zero,
              initiallyExpanded: _toAnon,
              title: Text(t('More options'), style: const TextStyle(fontSize: NymType.md)),
              children: [
                SwitchListTile(
                  key: const ValueKey('credits-to-anon'),
                  contentPadding: EdgeInsets.zero,
                  value: _toAnon,
                  onChanged: (on) => setState(() => _toAnon = on),
                  title: Text(t('Put them on a throwaway key, not your nym'),
                      style: const TextStyle(fontSize: NymType.md)),
                  subtitle: Text(
                      t('Your nym never touches the payment. Spend them from an '
                          'anonymous chat.'),
                      style: const TextStyle(fontSize: NymType.xs)),
                ),
              ],
            ),
          )
        else
          const SizedBox(height: 8),
        if (status != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              status,
              style: TextStyle(
                fontSize: NymType.sm,
                color: app.invoiceWarn ? theme.colorScheme.error : null,
              ),
            ),
          )
        else if (reason != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(reason, key: const ValueKey('credits-reason'), style: const TextStyle(fontSize: NymType.sm)),
          ),
        FilledButton(
          key: const ValueKey('credits-create'),
          onPressed: busy ? null : _buy,
          child: Text(t('Create invoice')),
        ),
        const SizedBox(height: 10),
        _finalNote(theme),
        const SizedBox(height: 6),
        Text(_pricingNote(), style: TextStyle(fontSize: NymType.xs, color: theme.hintColor)),
      ],
    );
  }

  Widget _finalNote(ThemeData theme) => Text(
        t('Purchases are final and non-refundable.'),
        key: const ValueKey('credits-final'),
        style: TextStyle(fontSize: NymType.xs, color: theme.hintColor),
      );

  bool _pocketPays(AppController app) =>
      app.wallet.pocket.ready && app.wallet.pocket.balance >= (app.invoice?.sats ?? 0);

  bool _showQr(AppController app) =>
      _byHand || (app.wallet.wallet == null && !_pocketPays(app)) || (app.invoice?.paid ?? false);

  List<Widget> _quickPay(BuildContext context, AppController app) {
    final inv = app.invoice;
    if (inv == null || inv.paid) return const [];
    final linked = app.wallet.wallet;
    final cash = _pocketPays(app);
    final off = app.invoicePaying || app.invoiceSent || app.invoiceBusy;
    void pocket() => unawaited(showWalletSheet(context, pay: inv));
    final cashLabel = Text(t('Pay from ecash pocket ({sats})', {'sats': satsLabel(app.wallet.pocket.balance)}));
    return [
      const SizedBox(height: 12),
      if (linked != null) ...[
        FilledButton(
          key: const ValueKey('credits-pay-linked'),
          onPressed: off ? null : app.payInvoice,
          child: Text(t('Pay {sats} with {wallet}', {'sats': satsLabel(inv.sats), 'wallet': linked.label})),
        ),
        const SizedBox(height: 6),
      ],
      if (cash)
        linked == null
            ? FilledButton(key: const ValueKey('credits-pay-pocket'), onPressed: off ? null : pocket, child: cashLabel)
            : OutlinedButton(key: const ValueKey('credits-pay-pocket'), onPressed: off ? null : pocket, child: cashLabel),
      if ((linked != null || cash) && !_byHand)
        TextButton(
          key: const ValueKey('credits-by-hand'),
          onPressed: () => setState(() => _byHand = true),
          child: Text(t('Pay with another wallet')),
        ),
      if (linked == null)
        TextButton(
          key: const ValueKey('credits-link-wallet'),
          onPressed: () => unawaited(showWalletSheet(context, link: true)),
          child: Text(t('Link your wallet to pay in one tap')),
        ),
    ];
  }

  Widget _invoice(BuildContext context, AppController app, String invoice) {
    final theme = Theme.of(context);
    final paid = app.invoice?.paid ?? false;
    final busy = app.invoiceBusy;
    final status = app.invoiceStatus;
    return Column(
      key: const ValueKey('credits-step-invoice'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        _header(context, () => setState(() {
              _step = 2;
              app.invoiceStatus = null;
            })),
        const SizedBox(height: 4),
        Text(_priceLine(app), style: const TextStyle(fontSize: NymType.sm)),
        const SizedBox(height: 4),
        _finalNote(theme),
        ..._quickPay(context, app),
        if (_showQr(app)) ...[
        const SizedBox(height: 12),
        Center(
          child: Container(
            padding: const EdgeInsets.all(8),
            color: Colors.white,
            child: QrImageView(
              data: invoice.toUpperCase(),
              size: 220,
              backgroundColor: Colors.white,
            ),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                icon: const NymGlyph('copy', size: 16),
                label: Text(t('Copy invoice')),
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: invoice));
                  if (!context.mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: UiText(t('Copied.'))),
                  );
                },
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton.icon(
                icon: const NymGlyph('wallet', size: 16),
                label: Text(t('Open wallet')),
                onPressed: () => launchUrl(
                  Uri.parse('lightning:$invoice'),
                  mode: LaunchMode.externalApplication,
                ),
              ),
            ),
          ],
        ),
        ],
        if (status != null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(
              status,
              style: TextStyle(
                fontSize: NymType.sm,
                color: app.invoiceWarn ? theme.colorScheme.error : null,
              ),
            ),
          ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: busy ? null : _checkPaid,
                child: Text(paid ? t('Add my credits') : t('I’ve paid')),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: busy || paid ? null : _buy,
                child: Text(t('New invoice')),
              ),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    // Subscribed so balances follow a purchase that lands while the sheet is open.
    final app = AppScope.of(context);
    final invoice = app.invoice?.pr;
    final step = creditPurchasesDisabled
        ? 1
        : _step == 3 && invoice == null
            ? 2
            : _step;
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 4,
        bottom: MediaQuery.viewInsetsOf(context).bottom + MediaQuery.paddingOf(context).bottom + 16,
      ),
      child: SingleChildScrollView(
        child: switch (step) {
          2 => _amounts(context, app),
          3 => _invoice(context, app, invoice!),
          _ => _balances(context, app),
        },
      ),
    );
  }
}
