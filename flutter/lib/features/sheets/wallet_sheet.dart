import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app.dart';
import '../../core/theme/theme.dart';
import '../../models/invoice.dart';
import '../../state/app_controller.dart';
import '../i18n/i18n.dart';
import '../nym_glyph.dart';
import '../secret_guard.dart';
import '../wallet/cashu_token.dart';
import '../wallet/ecash_pocket.dart';
import '../wallet/ln_invoice.dart';
import '../wallet/nwc.dart';
import '../wallet/wallet_service.dart';
import 'sheet.dart';

Future<void> showWalletSheet(BuildContext context, {bool link = false, PendingInvoice? pay}) =>
    showNymSheet<void>(context, (_) => WalletSheet(link: link, pay: pay));

enum _Page {
  home, link, lnPay, lnReview, lnReceive, lnInvoice, setup, pocket, send, made,
  claim, token, topUp, topUpWait, cashOut, review, mints, words, restore
}

class WalletSheet extends StatefulWidget {
  const WalletSheet({super.key, this.link = false, this.pay});

  final bool link;
  final PendingInvoice? pay;

  @override
  State<WalletSheet> createState() => _WalletSheetState();
}

class _WalletSheetState extends State<WalletSheet> {
  static const List<int> _topAmounts = [500, 1000, 5000, 10000];

  late final AppController _app = AppScope.read(context);
  late final WalletService _w = _app.wallet;
  EcashPocket get _p => _w.pocket;

  final _to = TextEditingController();
  final _amount = TextEditingController();
  final _text = TextEditingController();
  final _mint = TextEditingController();

  _Page _page = _Page.home;
  bool _loaded = false;
  bool _busy = false;
  String? _status;
  bool _warn = false;
  int? _balance;
  bool _balanceFailed = false;
  String _pick = kEcashMints.first.url;
  bool _mine = true;
  bool _byHand = false;
  LnInvoiceInfo? _invoice;
  String _toName = '';
  EcashQuote? _quote;
  ({String token, int amount, String mint})? _made;
  EcashLook? _look;
  EcashOp? _top;
  Timer? _poll;
  bool _checking = false;
  bool _secret = false;

  @override
  void initState() {
    super.initState();
    if (widget.link) _page = _Page.link;
    _to.addListener(_redraw);
    unawaited(_open());
  }

  @override
  void dispose() {
    _poll?.cancel();
    if (_secret) unawaited(SecretScreen.release());
    for (final c in [_to, _amount, _text, _mint]) {
      c.dispose();
    }
    super.dispose();
  }

  void _redraw() {
    if (mounted) setState(() {});
  }

  Future<void> _open() async {
    await _w.start();
    await _p.open();
    if (!mounted) return;
    setState(() => _loaded = true);
    if (_p.ready) unawaited(_w.sync());
    final pay = widget.pay;
    if (pay != null) {
      await _run(() async {
        _quote = await _p.quote(pay.pr);
        _go(_Page.review);
      });
    } else if (!widget.link) {
      unawaited(_fetchBalance());
    }
  }

  Future<void> _fetchBalance() async {
    final w = _w.wallet;
    if (w == null) return;
    _balanceFailed = false;
    try {
      final n = await w.client.balance();
      if (mounted) setState(() => _balance = n);
    } catch (e) {
      if (!mounted) return;
      setState(() => _balanceFailed = true);
      if (e is NwcError && e.code != 'cannot' && e.code != 'refused' && _page == _Page.home) {
        _say(walletErrorText(e), warn: true);
      }
    }
  }

  void _say(String? text, {bool warn = false}) {
    if (!mounted) return;
    setState(() {
      _status = text;
      _warn = warn;
    });
  }

  void _go(_Page page, {String? note}) {
    if (!mounted) return;
    _poll?.cancel();
    _poll = null;
    final secret = page == _Page.words || page == _Page.restore;
    if (secret != _secret) {
      _secret = secret;
      unawaited(secret ? SecretScreen.hold() : SecretScreen.release());
    }
    for (final c in [_to, _amount, _text, _mint]) {
      c.clear();
    }
    if (page == _Page.restore) {
      final main = _p.state?.main ?? '';
      _mint.text = main.isEmpty ? kEcashMints.first.url : main;
    }
    setState(() {
      _page = page;
      _status = note;
      _warn = false;
      _byHand = false;
    });
    if (page == _Page.home) unawaited(_fetchBalance());
  }

  Future<void> _run(Future<void> Function() body) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      await body();
    } catch (e) {
      _say(walletErrorText(e), warn: true);
      if (!mounted) _w.say?.call(walletErrorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  int _sats() {
    final n = int.tryParse(_amount.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
    if (n < 1) throw const EcashError('amount');
    return n;
  }

  LnInvoiceInfo _checked(String pr) {
    final inv = decodeLnInvoice(pr);
    if (inv == null) throw const EcashError('address2');
    if (inv.sats == null || inv.expired()) throw const EcashError('invoice');
    return inv;
  }

  void _every(Future<bool> Function() done, VoidCallback then) {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 3), (timer) async {
      if (_checking) return;
      _checking = true;
      var ok = false;
      try {
        ok = await done();
      } catch (_) {}
      _checking = false;
      if (!ok || !mounted || _poll != timer) return;
      timer.cancel();
      then();
    });
  }

  Future<bool> _ask(String title, String body, String yes) async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(title),
          content: Text(body),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: Text(t('Cancel'))),
            FilledButton(
              key: const ValueKey('wallet-ask-yes'),
              style: FilledButton.styleFrom(backgroundColor: Theme.of(context).danger),
              onPressed: () => Navigator.pop(context, true),
              child: Text(yes),
            ),
          ],
        ),
      ) ==
      true;

  void _shut() {
    if (mounted) Navigator.of(context).pop();
  }

  String _mintName(String url) => _p.nameOf(url);

  TextStyle get _hint =>
      TextStyle(fontSize: NymType.sm, height: 1.4, color: Theme.of(context).hintColor);

  Widget _p1(String text) => Text(text, style: const TextStyle(fontSize: NymType.md, height: 1.4));

  Widget _big(String value, String under) => Column(
        children: [
          Text(value,
              key: const ValueKey('wallet-big'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w700, height: 1.2)),
          if (under.isNotEmpty) Text(under, textAlign: TextAlign.center, style: _hint),
        ],
      );

  Widget _field(TextEditingController c, String label,
          {required String id, String? hint, int lines = 1, bool number = false, int? max}) =>
      TextField(
        key: ValueKey(id),
        controller: c,
        minLines: 1,
        maxLines: lines,
        maxLength: max,
        autocorrect: false,
        enableSuggestions: false,
        textCapitalization: TextCapitalization.none,
        keyboardType: number ? TextInputType.number : null,
        inputFormatters: number ? [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(7)] : null,
        decoration: InputDecoration(labelText: label, hintText: hint, counterText: ''),
      );

  Widget _amountField() => _field(_amount, t('Amount in sats'), id: 'wallet-amount', number: true);

  Widget _button(String id, String label, VoidCallback? run, {bool main = false, bool quiet = false}) {
    final on = _busy ? null : run;
    final child = Text(label, textAlign: TextAlign.center);
    final key = ValueKey(id);
    return main
        ? FilledButton(key: key, onPressed: on, child: child)
        : quiet
            ? TextButton(key: key, onPressed: on, child: child)
            : OutlinedButton(key: key, onPressed: on, child: child);
  }

  Widget _pair(Widget a, Widget b) => Row(
        children: [Expanded(child: a), const SizedBox(width: 8), Expanded(child: b)],
      );

  Widget _copy(String id, String value, String label, {bool main = false}) =>
      _button(id, label, () async {
        await SecretScreen.copy(value);
        _say(t('Copied.'));
      }, main: main);

  Widget _openIn(String url) => _button('wallet-open-in', t('Open wallet'),
      () => unawaited(launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication)));

  Widget _qr(String pr) => Center(
        child: Container(
          padding: const EdgeInsets.all(8),
          color: Colors.white,
          child: QrImageView(
            data: pr.toUpperCase(),
            size: 220,
            backgroundColor: Colors.white,
            semanticsLabel: t('Invoice as a QR code'),
          ),
        ),
      );

  Widget _box(Widget child, {Key? key, Color? color}) => Container(
        key: key,
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
        decoration: BoxDecoration(
          color: (color ?? Theme.of(context).colorScheme.surfaceContainerHighest)
              .withValues(alpha: color == null ? 0.5 : 0.08),
          borderRadius: BorderRadius.circular(NymRadius.lg),
          border: Border.all(color: color?.withValues(alpha: 0.45) ?? Theme.of(context).dividerColor),
        ),
        child: child,
      );

  Widget _code(String value) => _box(
        SelectableText(
          value,
          key: const ValueKey('wallet-code'),
          maxLines: 4,
          style: const TextStyle(
              fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback, fontSize: NymType.xs),
        ),
      );

  Widget _row(String main, String under, {String? tail, List<Widget> acts = const []}) => Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          border: Border.all(color: Theme.of(context).dividerColor),
          borderRadius: BorderRadius.circular(NymRadius.md),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(main, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text(under, style: _hint),
                ],
              ),
            ),
            if (tail != null) Text(tail),
            ...acts,
          ],
        ),
      );

  Widget _group(String title, List<Widget> rows) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: const TextStyle(fontSize: NymType.md, fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          ...rows,
        ],
      );

  Widget _shell(String title, List<Widget?> parts, {VoidCallback? back}) => Column(
        key: ValueKey('wallet-${_page.name}'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              if (back != null) ...[
                TextButton.icon(
                  key: const ValueKey('wallet-back'),
                  style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8)),
                  onPressed: _busy ? null : back,
                  icon: NymGlyph('chevron',
                      size: 16, color: Theme.of(context).colorScheme.primary, quarterTurns: 1),
                  label: Text(t('Back')),
                ),
                const SizedBox(width: 4),
              ],
              Expanded(
                child: Text(title,
                    style: Theme.of(context).textTheme.titleMedium, overflow: TextOverflow.ellipsis),
              ),
            ],
          ),
          for (final w in parts)
            if (w != null) ...[const SizedBox(height: 12), w],
          if (_status != null) ...[
            const SizedBox(height: 10),
            Semantics(
              liveRegion: true,
              child: Text(_status!,
                  key: const ValueKey('wallet-status'),
                  style: TextStyle(
                      fontSize: NymType.sm, color: _warn ? Theme.of(context).colorScheme.error : null)),
            ),
          ],
        ],
      );

  Widget _card(String id, String title, String? amount, String what, List<Widget> acts) => _box(
        key: ValueKey(id),
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title,
                style: TextStyle(
                    fontSize: NymType.md,
                    fontWeight: FontWeight.w600,
                    color: Theme.of(context).colorScheme.primary)),
            if (amount != null)
              Text(amount,
                  style: const TextStyle(fontSize: NymType.xl, fontWeight: FontWeight.w700, height: 1.3)),
            const SizedBox(height: 4),
            Text(what, style: _hint),
            if (acts.isNotEmpty) const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 6, children: acts),
          ],
        ),
      );

  Widget _home() {
    final w = _w.wallet;
    return _shell(t('Wallet'), [
      w == null
          ? _card('wallet-ln', t('Lightning wallet'), null,
              t('Link your own wallet to buy credits and pay invoices in one tap, with no code to scan.'), [
              _button('wallet-link', t('Link a wallet'), () => _go(_Page.link), main: true),
            ])
          : _card(
              'wallet-ln',
              w.label,
              _balance == null ? (_balanceFailed ? null : '…') : satsLabel(_balance!),
              t('Your linked Lightning wallet'), [
              _button('wallet-pay', t('Pay'), () => _go(_Page.lnPay)),
              _button('wallet-receive', t('Receive'), () => _go(_Page.lnReceive)),
              _button('wallet-unlink', t('Unlink'), _unlink, quiet: true),
            ]),
      _p.ready
          ? _card('wallet-cash', t('Ecash pocket'), satsLabel(_p.balance),
              t('Digital cash on this device, for credits or to hand to someone.'), [
              _button('wallet-pocket', t('Open'), () => _go(_Page.pocket)),
            ])
          : _card(
              'wallet-cash',
              t('Ecash pocket'),
              null,
              _p.broken
                  ? walletErrorText(const EcashError('locked'))
                  : t('Keep a little digital cash on this device, for credits or to hand to someone.'),
              _p.broken ? const [] : [_button('wallet-pocket', t('Set up'), () => _go(_Page.setup))]),
      Text(t('This is your own money. Your Nymbot credits are separate, and nothing is paid until you tap a pay button.'),
          style: _hint),
    ]);
  }

  Future<void> _unlink() async {
    if (!await _ask(
        t('Unlink wallet'),
        t('Nymbot can no longer pay from this wallet on any of your devices. Your money stays in it. Remove the link in your wallet app too.'),
        t('Unlink'))) {
      return;
    }
    await _run(() async {
      await _w.unlink();
      _balance = null;
    });
  }

  Widget _linkPage() => _shell(t('Link a Lightning wallet'), [
        _p1(t('In your wallet app, make a Nostr Wallet Connect (NWC) link and paste it here. Alby Hub, Coinos, Primal, Zeus and others have it.')),
        _field(_text, t('Wallet link'), id: 'wallet-uri', hint: 'nostr+walletconnect://…', lines: 3),
        Text(t('Give the link a spending limit in your wallet app. The link syncs to your other devices, encrypted with your key, and Nymbot only pays when you tap a pay button.'),
            style: _hint),
        _button('wallet-link-go', t('Link'), () => _run(() async {
              _say(t('Asking your wallet…'));
              await _w.link(_text.text);
              _balance = null;
              if (widget.link) {
                _shut();
              } else {
                _go(_Page.home, note: t('Wallet linked.'));
              }
            }), main: true),
      ], back: widget.link ? _shut : () => _go(_Page.home));

  Widget _lnPay() => _shell(t('Pay'), [
        _field(_to, t('Lightning invoice or address'), id: 'wallet-to', lines: 3),
        if (WalletService.isAddress(_to.text)) _amountField(),
        _button('wallet-next', t('Next'), () => _run(() async {
              final to = _to.text.trim();
              final address = WalletService.isAddress(to);
              _invoice = _checked(address ? await _w.invoiceFor(to, _sats()) : to);
              _toName = address ? to : _invoice!.note;
              _go(_Page.lnReview);
            }), main: true),
      ], back: () => _go(_Page.home));

  Widget _lnReview() {
    final inv = _invoice!;
    final w = _w.wallet;
    final sats = satsLabel(inv.sats!.ceil());
    return _shell(t('Pay'), [
      _big(sats, _toName.isEmpty ? t('Lightning invoice') : _toName),
      _p1(t('From {wallet}', {'wallet': w?.label ?? ''})),
      _button('wallet-pay-go', t('Pay'), w == null ? null : () => _run(() async {
            _say(t('Paying…'));
            if (await w.client.pay(inv.pr)) {
              _go(_Page.home, note: t('Paid {sats} from {wallet}.', {'sats': sats, 'wallet': w.label}));
            } else {
              _say(walletUnsure, warn: true);
            }
          }), main: true),
    ], back: () => _go(_Page.lnPay));
  }

  Widget _lnReceive() => _shell(t('Receive'), [
        _amountField(),
        _button('wallet-next', t('Next'), () => _run(() async {
              final w = _w.wallet;
              if (w == null) return;
              final n = _sats();
              _invoice = _checked(await w.client.invoice(n));
              _go(_Page.lnInvoice);
              final pr = _invoice!.pr;
              _every(() => w.client.settled(pr),
                  () => _go(_Page.home, note: t('{sats} arrived in {wallet}.', {'sats': satsLabel(n), 'wallet': w.label})));
            }), main: true),
      ], back: () => _go(_Page.home));

  Widget _lnInvoice() {
    final inv = _invoice!;
    return _shell(t('Receive'), [
      _big(satsLabel(inv.sats!.ceil()), t('To {name}', {'name': _w.wallet?.label ?? ''})),
      _qr(inv.pr),
      _code(inv.pr),
      _copy('wallet-copy', inv.pr, t('Copy invoice'), main: true),
    ], back: () => _go(_Page.home));
  }

  Widget _mintChoice(String value, String name, String under) {
    final on = _pick == value;
    final radius = BorderRadius.circular(NymRadius.lg);
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Semantics(
        inMutuallyExclusiveGroup: true,
        checked: on,
        child: InkWell(
          key: ValueKey('wallet-mint-$value'),
          borderRadius: radius,
          onTap: () => setState(() => _pick = value),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              borderRadius: radius,
              border: Border.all(
                  color: on ? theme.colorScheme.primary : theme.dividerColor, width: on ? 1.5 : 1),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text(under, style: _hint),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _setup() => _shell(t('Ecash pocket'), [
        _p1(t('A small pocket of digital cash. Buy credits with it, or hand sats to anyone as a line of text.')),
        _p1(t('Ecash is issued by a mint. The mint holds the real bitcoin and you hold its coins, so only keep what you would carry in cash. If the mint shuts down, the money is gone. Nymbot does not run any mint and cannot get money back.')),
        _group(t('Choose who holds your money'), [
          for (final m in kEcashMints) _mintChoice(m.url, m.name, mintLabelOf(m.url)),
          _mintChoice('own', t('Another mint'), t('Type its address')),
          if (_pick == 'own') _field(_mint, t('Mint address'), id: 'wallet-mint-url', hint: 'https://'),
        ]),
        Text(t('The pocket stays on this device and holds up to {cap} sats.', {'cap': figure(kEcashCap)}), style: _hint),
        _pair(
          _button('wallet-restore', t('Restore'), () => _go(_Page.restore)),
          _button('wallet-start', t('Start'), () => _run(() async {
                await _p.addMint(_pick == 'own' ? _mint.text : _pick);
                _go(_Page.pocket);
              }), main: true),
        ),
      ], back: () => _go(_Page.home));

  Widget _pocketPage() {
    final s = _p.state;
    if (!_p.ready || s == null) return _setup();
    final held = s.mints.values.where((m) => m.balance > 0).length;
    final from = s.mints.entries.where((e) => e.value.balance > 0).map((e) => e.key).firstOrNull ?? s.main;
    final names = {
      'top': t('Topped up'), 'in': t('Received'), 'out': t('Sent'), 'back': t('Taken back'),
      'late': t('Too late, already claimed'), 'pay': t('Paid'), 'found': t('Restored'),
    };
    final doing = [
      for (final o in _p.pending)
        if (o.kind == 'mint')
          _row(t('Top up {sats}', {'sats': satsLabel(o.amount)}), t('Waiting for your payment'), acts: [
            _button('wallet-show-${o.id}', t('Show'), () => _wait(o), quiet: true),
            _button('wallet-cancel-${o.id}', t('Cancel'), () => _run(() => _p.cancelTopUp(o.id)), quiet: true),
          ])
        else
          _row(
              o.kind == 'melt'
                  ? t('Paying {sats}', {'sats': satsLabel(o.amount)})
                  : t('Exchanging {sats}', {'sats': satsLabel(sumProofs(o.ins))}),
              t('Waiting for the mint')),
      for (final x in _p.waiting)
        _row(t('Receiving {sats}', {'sats': satsLabel(x.amount)}),
            x.ok ? t('Not confirmed yet, signature checked') : t('Not confirmed yet'), acts: [
          if (!x.busy)
            _button('wallet-forget-${x.id}', t('Remove'), () async {
              if (await _ask(t('Remove ecash'),
                  t('Remove this ecash? If nobody claimed it yet, you lose it.'), t('Remove'))) {
                await _run(() => _p.forget(x.id));
              }
            }, quiet: true),
        ]),
    ];
    return _shell(t('Ecash pocket'), [
      _big(satsLabel(_p.balance),
          held > 1 ? t('Held by {n} mints', {'n': figure(held)}) : t('Held by {mint}', {'mint': _mintName(from)})),
      _pair(_button('wallet-top-up', t('Top up'), () => _go(_Page.topUp)),
          _button('wallet-cash-out', t('Cash out'), _p.balance == 0 ? null : () {
        _mine = _w.wallet != null;
        _go(_Page.cashOut);
      })),
      _pair(_button('wallet-send', t('Make ecash'), _p.balance == 0 ? null : () => _go(_Page.send)),
          _button('wallet-claim', t('Claim ecash'), () => _go(_Page.claim))),
      if (_p.balance > 0 && !s.backedUp)
        _box(
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('If this device is lost, only 12 words can bring this money back.')),
              const SizedBox(height: 6),
              _button('wallet-back-up', t('Write them down'), () => _go(_Page.words)),
            ],
          ),
          color: Theme.of(context).lightning,
        ),
      if (doing.isNotEmpty) _group(t('In progress'), doing),
      if (_p.openSent.isNotEmpty)
        _group(t('Not claimed yet'), [
          for (final x in _p.openSent)
            _row(satsLabel(x.amount), _when(x.at), acts: [
              _copy('wallet-copy-${x.id}', x.token, t('Copy')),
              _button('wallet-take-${x.id}', t('Take back'), () => _takeBack(x.id), quiet: true),
            ]),
        ]),
      if (s.log.isNotEmpty)
        _group(t('Activity'), [
          for (final l in s.log.take(8))
            _row(
              [names[l.kind] ?? t('Received'), if (l.kind == 'pay' && l.to.isNotEmpty) l.to].join(' · '),
              [_when(l.at), if (l.fee > 0) t('fee {sats}', {'sats': satsLabel(l.fee)})].join(' · '),
              tail: '${l.kind == 'out' || l.kind == 'pay' ? '−' : l.kind == 'late' ? '' : '+'}${satsLabel(l.amount)}',
            ),
        ]),
      Wrap(alignment: WrapAlignment.center, spacing: 4, children: [
        _button('wallet-mints', t('Mints'), () => _go(_Page.mints), quiet: true),
        _button('wallet-words', t('12 words'), () => _go(_Page.words), quiet: true),
        _button('wallet-restore', t('Restore'), () => _go(_Page.restore), quiet: true),
      ]),
    ], back: () => _go(_Page.home));
  }

  String _when(int ms) {
    final at = DateTime.fromMillisecondsSinceEpoch(ms);
    final l = MaterialLocalizations.of(context);
    return '${l.formatMediumDate(at)}, ${l.formatTimeOfDay(TimeOfDay.fromDateTime(at))}';
  }

  Future<void> _takeBack(String id) => _run(() async {
        final r = await _p.takeBack(id);
        _go(_Page.pocket,
            note: r == null
                ? null
                : r.waiting
                    ? t("You're offline. Nymbot takes it back when you're online, unless someone claims it first.")
                    : t('You took back {sats}.', {'sats': satsLabel(r.amount)}));
      });

  Widget _send() => _shell(t('Make ecash'), [
        _big(satsLabel(_p.balance), t('In your pocket')),
        _amountField(),
        _field(_text, t('Note (optional)'), id: 'wallet-note', max: kEcashNoteMax),
        Text(t('You get a line of text to copy. Whoever claims it first has the money.'), style: _hint),
        _button('wallet-send-go', t('Make ecash'), () => _run(() async {
              final n = _sats();
              if (n > _p.balance) throw const EcashError('short');
              try {
                _made = await _p.send(n, note: _text.text.trim());
              } on EcashError catch (e) {
                if (e.code == 'net' && _p.pending.any((o) => o.kind == 'swap')) throw const EcashError('pending');
                rethrow;
              }
              _go(_Page.made);
            }), main: true),
      ], back: () => _go(_Page.pocket));

  Widget _madePage() {
    final m = _made!;
    return _shell(t('Ecash'), [
      _big(satsLabel(m.amount), _mintName(m.mint)),
      _code(m.token),
      Text(t('Send this text to anyone. They can claim it in Nymbot, in Nymchat or in any Cashu wallet.'), style: _hint),
      _copy('wallet-copy', m.token, t('Copy'), main: true),
    ], back: () => _go(_Page.pocket));
  }

  Widget _claim() => _shell(t('Claim ecash'), [
        _field(_text, t('Paste ecash here'), id: 'wallet-paste', hint: 'cashuB…', lines: 4),
        _button('wallet-paste-go', t('Next'), () => _run(() async {
              final got = decodeCashuToken(_text.text.trim());
              if (got == null) throw const EcashError('token');
              _look = _p.look(got);
              _go(_Page.token);
            }), main: true),
      ], back: () => _go(_Page.pocket));

  Widget _token() {
    final look = _look!;
    final tk = look.token;
    final state = switch (look.status) {
      'sent' => t('Not claimed yet'),
      'claimed' => t('Claimed'),
      'back' => t('You took it back'),
      'added' => t('In your pocket'),
      'spent' => t('Already claimed'),
      'waiting' => t('Waiting for internet'),
      _ => '',
    };
    final bad = tk.unit != 'sat' ? 'unit' : tk.locked ? 'locked-token' : tk.newer ? 'newer' : '';
    final fresh = state.isEmpty;
    return _shell(fresh && bad.isEmpty ? t('Claim ecash?') : t('Ecash'), [
      _big(tk.unit == 'sat' ? satsLabel(tk.amount) : '${figure(tk.amount)} ${tk.unit}', mintLabelOf(tk.mint)),
      if (tk.note.isNotEmpty) Text(tk.note, textAlign: TextAlign.center),
      if (!fresh)
        _p1(state)
      else if (bad.isNotEmpty)
        _p1(walletErrorText(EcashError(bad)))
      else if (!look.known)
        _p1(t('This money is held by {mint}. Nymbot has not checked this mint. If it shuts down or refuses to pay, the money is gone.',
            {'mint': mintLabelOf(tk.mint)})),
      if (fresh && bad.isEmpty)
        _button('wallet-claim-go', t('Claim'), () => _run(() async {
              final got = await _p.receive(tk, trust: true);
              final sats = {'sats': satsLabel(got.amount)};
              _go(_Page.pocket,
                  note: !got.waiting
                      ? t('{sats} added to your ecash pocket.', sats)
                      : got.checked
                          ? t("{sats} kept for when you're online. The mint's signature is real, but until the mint confirms it, the sender could still spend it first.", sats)
                          : t("{sats} kept for when you're online. It isn't yours until the mint confirms it.", sats));
            }), main: true),
      if (look.status == 'sent') _button('wallet-take', t('Take back'), () => _takeBack(look.key), main: true),
      if (fresh) _pair(_copy('wallet-copy', tk.token, t('Copy')), _openIn('cashu:${tk.token}')),
    ], back: () => _go(_Page.pocket));
  }

  Widget _topUpPage() => _shell(t('Top up'), [
        _p1(t('You pay a Lightning invoice, and {mint} gives you ecash for it.', {'mint': _mintName(_p.state?.main ?? '')})),
        _amountField(),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final n in _topAmounts)
            ActionChip(label: Text(figure(n)), onPressed: () => setState(() => _amount.text = '$n')),
        ]),
        _button('wallet-top-up-go', t('Next'), () => _run(() async => _wait(await _p.topUp(_sats()))), main: true),
      ], back: () => _go(_Page.pocket));

  void _wait(EcashOp op) {
    _top = op;
    _go(_Page.topUpWait);
    _every(() => _p.checkTopUp(op.id),
        () => _go(_Page.pocket, note: t('{sats} added to your ecash pocket.', {'sats': satsLabel(op.amount)})));
  }

  Widget _topUpWait() {
    final op = _top!;
    final w = _w.wallet;
    final hand = w == null || _byHand;
    return _shell(t('Top up'), [
      _big(satsLabel(op.amount), hand ? t('Pay this invoice from your wallet') : t('To your ecash pocket')),
      if (w != null)
        _button('wallet-linked-pay', t('Pay with {wallet}', {'wallet': w.label}), () => _run(() async {
              _say(t('Paying…'));
              final ok = await w.client.pay(op.pr);
              if (_page == _Page.topUpWait) _say(ok ? t('Paid. Waiting for confirmation…') : walletUnsure, warn: !ok);
            }), main: true),
      if (!hand)
        _button('wallet-by-hand', t('Pay with another wallet'), () => setState(() => _byHand = true), quiet: true)
      else ...[
        _qr(op.pr),
        _code(op.pr),
        _pair(_copy('wallet-copy', op.pr, t('Copy invoice')), _openIn('lightning:${op.pr}')),
      ],
    ], back: () => _go(_Page.pocket));
  }

  Future<String> _outInvoice(int sats) {
    final w = _w.wallet;
    return _mine && w != null
        ? w.client.invoice(sats, t('From my ecash pocket'))
        : _w.invoiceFor(_to.text, sats);
  }

  Future<void> _review(EcashQuote q) async {
    _toName = _mine && _w.wallet != null
        ? _w.wallet!.label
        : WalletService.isAddress(_to.text) ? _to.text.trim() : '';
    _quote = q;
    _go(_Page.review);
  }

  Widget _cashOut() {
    final w = _w.wallet;
    final mine = _mine && w != null;
    final needs = mine || WalletService.isAddress(_to.text);
    return _shell(t('Cash out'), [
      _big(satsLabel(_p.balance), t('In your pocket')),
      if (mine) _p1(t('To {name}', {'name': w.label})) else _field(_to, t('Lightning invoice or address'), id: 'wallet-to', lines: 3),
      if (needs) ...[
        _amountField(),
        _button('wallet-all', t('Everything'), () => _run(() async {
              final best = _p.state!.mints.entries.reduce((a, b) => b.value.balance > a.value.balance ? b : a);
              var n = best.value.balance;
              for (var i = 0; i < 5 && n > 0; i++) {
                try {
                  final q = await _p.quote(await _outInvoice(n), mint: best.key);
                  return await _review(q);
                } on EcashError catch (e) {
                  if (e.code != 'short') rethrow;
                  final over = (e.need > 0 ? e.need : n) - best.value.balance;
                  n -= over < 1 ? 1 : over;
                }
              }
              throw const EcashError('small');
            })),
      ],
      if (w != null)
        _button('wallet-other-way', mine ? t('Send it somewhere else') : t('Send it to {wallet}', {'wallet': w.label}),
            () => setState(() => _mine = !_mine), quiet: true),
      _button('wallet-cash-out-go', t('Next'), () => _run(() async {
            final String pr;
            if (needs) {
              final n = _sats();
              if (n > _p.balance) throw const EcashError('short');
              pr = await _outInvoice(n);
            } else {
              pr = _checked(_to.text).pr;
            }
            await _review(await _p.quote(pr));
          }), main: true),
    ], back: () => _go(_Page.pocket));
  }

  Widget _reviewPage() {
    final q = _quote!;
    final buying = widget.pay;
    final to = buying != null ? t('Nymbot credits') : _toName;
    return _shell(t('Pay from pocket'), [
      _big(satsLabel(q.amount), to.isEmpty ? t('Lightning invoice') : to),
      _p1(t('Fee: up to {sats}. What the payment does not use comes back to your pocket.',
          {'sats': satsLabel(q.reserve + q.inFee)})),
      if (buying != null) Text(t('Purchases are final and non-refundable.'), style: _hint),
      _button('wallet-pay-go', t('Pay'), () => _run(() async {
            _say(t('Paying…'));
            final r = await _p.pay(q, to: to);
            if (r.result == EcashPaid.failed) throw const EcashError('retry');
            if (buying != null) {
              _app.invoicePaid(buying);
              _shut();
              return;
            }
            _go(_Page.pocket,
                note: r.result == EcashPaid.paid
                    ? t('Paid {sats} from your ecash pocket.', {'sats': satsLabel(q.amount)})
                    : t('The payment is on its way. The pocket shows when it arrives.'));
          }), main: true),
    ], back: buying != null ? _shut : () => _go(_Page.pocket));
  }

  Widget _mintsPage() {
    final s = _p.state!;
    return _shell(t('Mints'), [
      _p1(t('Each mint holds the money for its own coins. A mint can see your internet address and the amounts, but not who you give ecash to. Use Tor or a VPN to hide your address.')),
      Column(children: [
        for (final e in s.mints.entries)
          _row(
            _mintName(e.key),
            [mintLabelOf(e.key), satsLabel(e.value.balance), if (e.key == s.main) t('Used for top-ups')].join(' · '),
            acts: e.key == s.main
                ? const []
                : [
                    _button('wallet-mint-use', t('Use'), () => _run(() => _p.setMain(e.key)), quiet: true),
                    _button('wallet-mint-remove', t('Remove'), () => _run(() => _p.removeMint(e.key)), quiet: true),
                  ],
          ),
      ]),
      _field(_mint, t('Add a mint'), id: 'wallet-mint-url', hint: 'https://'),
      _button('wallet-mint-add', t('Add'), () => _run(() async {
            await _p.addMint(_mint.text, main: false);
            _mint.clear();
          }), main: true),
    ], back: () => _go(_Page.pocket));
  }

  Widget _wordsPage() {
    final s = _p.state!;
    final words = s.words.split(' ');
    return _shell(t('Your 12 words'), [
      _p1(t('Write these on paper, in this order. Anyone who sees them can take the money.')),
      _box(
        Wrap(
          key: const ValueKey('wallet-phrase'),
          spacing: 16,
          runSpacing: 6,
          children: [
            for (var i = 0; i < words.length; i++)
              SizedBox(
                width: 118,
                child: Text('${i + 1}. ${words[i]}',
                    style: const TextStyle(fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback)),
              ),
          ],
        ),
      ),
      _p1(t('Write down the mint address too. You need both to get the money back.')),
      SelectableText(s.mints.keys.join('\n'), style: _hint),
      _button('wallet-words-done', t('I wrote them down'), () => _run(() async {
            await _p.markBackedUp();
            _go(_Page.pocket);
          }), main: true),
    ], back: () => _go(_Page.pocket));
  }

  Widget _restore() => _shell(t('Restore pocket'), [
      _field(_text, t('Your 12 words'), id: 'wallet-phrase-in', lines: 3),
      _field(_mint, t('Mint address'), id: 'wallet-mint-url'),
      Text(t("Do not use the same 12 words on two devices at once. The two pockets would get in each other's way."), style: _hint),
      _button('wallet-restore-go', t('Restore'), () => _run(() async {
            _say(t('Looking for your money…'));
            final got = await _p.restore(_text.text, _mint.text);
            _go(_Page.pocket, note: t('Found {sats}.', {'sats': satsLabel(got)}));
          }), main: true),
      ], back: () => _go(_p.ready ? _Page.pocket : _Page.setup));

  @override
  Widget build(BuildContext context) {
    AppScope.of(context);
    final waiting = widget.pay != null && _page != _Page.review;
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 4,
        bottom: MediaQuery.viewInsetsOf(context).bottom + MediaQuery.paddingOf(context).bottom + 16,
      ),
      child: SingleChildScrollView(
        child: !_loaded || waiting
            ? _shell(widget.pay == null ? t('Wallet') : t('Pay from pocket'),
                [if (widget.pay != null && _status == null) _p1(t('Asking the mint…'))])
            : switch (_page) {
                _Page.home => _home(),
                _Page.link => _linkPage(),
                _Page.lnPay => _lnPay(),
                _Page.lnReview => _lnReview(),
                _Page.lnReceive => _lnReceive(),
                _Page.lnInvoice => _lnInvoice(),
                _Page.setup => _setup(),
                _Page.pocket => _pocketPage(),
                _Page.send => _send(),
                _Page.made => _madePage(),
                _Page.claim => _claim(),
                _Page.token => _token(),
                _Page.topUp => _topUpPage(),
                _Page.topUpWait => _topUpWait(),
                _Page.cashOut => _cashOut(),
                _Page.review => _reviewPage(),
                _Page.mints => _mintsPage(),
                _Page.words => _wordsPage(),
                _Page.restore => _restore(),
              },
      ),
    );
  }
}
