import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;
import 'package:web_socket_channel/web_socket_channel.dart';

import '../../config.dart';
import '../../state/store.dart';
import '../i18n/i18n.dart';
import 'ecash_pocket.dart';
import 'ln_invoice.dart';
import 'nwc.dart';

String satsLabel(int n) => n == 1 ? t('1 sat') : t('{n} sats', {'n': figure(n)});

String _nwcText(NwcError e) => switch (e.code) {
      'net' || 'lost' => t("Couldn't reach your wallet. Check your connection and try again."),
      'late' => t("Your wallet didn't answer. Check that it is online and try again."),
      'short' => t('Not enough in your Lightning wallet.'),
      'quota' => t('This is over the spending limit you set for this link in your wallet app.'),
      'refused' => t("Your wallet doesn't let Nymbot do this. Change what the link may do in your wallet app."),
      'unlinked' => t('Your wallet no longer accepts this link. Make a new one and link it again.'),
      'slow' => t('Your wallet is busy. Try again in a moment.'),
      'cannot' => t("Your wallet can't do this over the link."),
      'link' => t("This isn't a wallet link. It starts with nostr+walletconnect://"),
      _ => e.reason.isEmpty
          ? t("Your wallet couldn't do that. Try again.")
          : t('Your wallet refused: {reason}', {'reason': e.reason}),
    };

String walletErrorText(Object e) {
  if (e is NwcError) return _nwcText(e);
  if (e is AddressRange) {
    return t('This address takes between {min} and {max} sats.', {'min': figure(e.min), 'max': figure(e.max)});
  }
  if (e is! EcashError) return t("That didn't go through. Try again.");
  return switch (e.code) {
    'net' => t("Couldn't reach the mint. Check your connection and try again."),
    'mint' when e.reason.isNotEmpty => t('The mint refused: {reason}', {'reason': e.reason}),
    'setup' => t('Pick a mint first.'),
    'address' => t("That isn't a mint address. It starts with https://"),
    'amount' => t('Enter an amount in sats.'),
    'full' => t('The pocket holds at most {cap} sats. Cash some out first.', {'cap': figure(kEcashCap)}),
    'short' when e.need > 0 =>
      t('Not enough in the pocket. This needs {need} sats with the fee.', {'need': figure(e.need)}),
    'short' => t('Not enough in the pocket.'),
    'have' => t('This ecash is already in your pocket.'),
    'spent' => t('Someone already claimed this ecash.'),
    'pending' => t("The mint hasn't confirmed yet. The money is safe, and Nymbot checks again by itself."),
    'recount' => t('Some of this money was already spent from another copy of the pocket. The balance is right again now.'),
    'forged' => t("This ecash is fake: the mint didn't sign it."),
    'locked-token' => t('This ecash is locked to one key. Open it in the wallet it was made for.'),
    'unit' => t("This ecash isn't in sats, so the pocket can't hold it. Open it in another wallet."),
    'newer' => t("This mint uses a newer kind of ecash that Nymbot can't read yet."),
    'nosats' => t("This mint doesn't handle sats."),
    'token' => t("This isn't valid ecash."),
    'badmint' => t('The mint sent a wrong answer. Pick another mint.'),
    'small' => t('This amount is smaller than the fee.'),
    'inuse' => t('This mint still holds money or has something in progress.'),
    'words' => t("These 12 words aren't right. Check the spelling and the order."),
    'notempty' => t('Empty the pocket first. Restoring replaces it.'),
    'storage' => t("This device couldn't save the pocket. Free some space and try again."),
    'locked' => t("The pocket can't be opened right now. Reopen Nymbot and try again."),
    'address2' => t('Enter a Lightning invoice or an address like name@example.com.'),
    'invoice' => t('This invoice has expired or has no amount.'),
    'lnurl' => t("That Lightning address didn't answer. Check it and try again."),
    _ => t("That didn't go through. Try again."),
  };
}

String get walletUnsure => t("Your wallet hasn't confirmed yet. The payment may still go through, so check your wallet before you pay again.");

class AddressRange implements Exception {
  const AddressRange(this.min, this.max);
  final int min;
  final int max;
}

class LinkedWallet {
  LinkedWallet(this.uri, this.name, this.client);

  final String uri;
  final String name;
  final NwcClient client;

  String get label => name.isEmpty ? t('Lightning wallet') : name;
}

class WalletService extends ChangeNotifier {
  WalletService(this._store);

  static const String pocketKey = 'ecash';
  static const Duration _tick = Duration(seconds: 20);
  static const int _claimsMs = 5 * 60 * 1000;
  static final RegExp _address = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

  final Store _store;
  NwcDial dial = WebSocketChannel.connect;
  EcashFetch fetch = ecashHttp;
  Future<http.Response> Function(Uri url) get = http.get;
  void Function(String text)? say;

  LinkedWallet? _wallet;
  EcashPocket? _pocket;
  Timer? _timer;
  bool _running = false;
  bool _syncing = false;
  bool _gone = false;
  int _checked = 0;
  Future<void> _writing = Future.value();

  LinkedWallet? get wallet => _wallet;

  EcashPocket get pocket => _pocket ??= EcashPocket(
        load: () => _store.secret(pocketKey),
        save: (json) {
          if (_gone || !_running) return Future.error(StateError('closed'));
          final next = _writing.then((_) =>
              json == null ? _store.dropSecret(pocketKey) : _store.setSecret(pocketKey, json));
          _writing = next.then((_) {}, onError: (_) {});
          return next;
        },
        fetch: (url, post, wait) => fetch(url, post, wait),
        changed: () {
          _watch();
          if (!_gone) notifyListeners();
        },
      );

  Future<void> start() async {
    if (_running || _gone) return;
    _running = true;
    await reload();
    await pocket.open();
    await turn();
  }

  Future<void> stop() async {
    _running = false;
    _timer?.cancel();
    _timer = null;
    _wallet?.client.close();
    _wallet = null;
    _pocket = null;
    await _writing;
  }

  static bool get _visible {
    final s = WidgetsBinding.instance.lifecycleState;
    return s == null || s == AppLifecycleState.resumed;
  }

  void _watch() {
    final p = _pocket;
    final want = _running && !_gone && p != null && (p.busy || p.openSent.isNotEmpty);
    if (!want) {
      _timer?.cancel();
      _timer = null;
    } else {
      _timer ??= Timer.periodic(_tick, (_) => unawaited(turn()));
    }
  }

  Future<void> turn() async {
    final p = pocket;
    if (!_running || !_visible) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    if (!p.busy && !(p.openSent.isNotEmpty && now - _checked > _claimsMs)) return;
    await sync();
  }

  Future<void> sync() async {
    final p = pocket;
    if (!_running || _syncing || (!p.ready && !p.busy)) return;
    _syncing = true;
    _checked = DateTime.now().millisecondsSinceEpoch;
    try {
      final got = await p.sync();
      if (got > 0 && _running) say?.call(t('{sats} arrived in your ecash pocket.', {'sats': satsLabel(got)}));
    } catch (_) {
    } finally {
      _syncing = false;
    }
  }

  Future<void> reload() async {
    Map<String, dynamic>? row;
    try {
      row = await _store.walletLink();
    } catch (_) {}
    if (!_running || _gone) return;
    final uri = '${row?['uri'] ?? ''}';
    if (_wallet != null && _wallet!.uri == uri) return;
    _wallet?.client.close();
    final link = NwcLink.parse(uri);
    _wallet = link == null ? null : LinkedWallet(uri, '${row?['name'] ?? ''}', _client(link));
    notifyListeners();
  }

  NwcClient _client(NwcLink link) => NwcClient(link, dial: (url) => dial(url));

  Future<int> _next() async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final last = (await _store.walletLink())?['at'];
    return last is int && last >= now ? last + 1 : now;
  }

  Future<LinkedWallet> link(String raw) async {
    final uri = raw.trim();
    final parsed = NwcLink.parse(uri);
    if (parsed == null) throw const NwcError('link');
    final client = _client(parsed);
    final String name;
    try {
      name = await client.name();
    } finally {
      client.close();
    }
    try {
      await _store.saveWalletLink({'uri': uri, 'name': name, 'at': await _next()});
    } catch (_) {
      throw const EcashError('storage');
    }
    await reload();
    return _wallet ?? (throw const NwcError('failed'));
  }

  Future<void> unlink() async {
    await _store.saveWalletLink({'uri': '', 'name': '', 'at': await _next()});
    await reload();
  }

  Future<String> leaveLine() async {
    if (!_running) return '';
    try {
      await pocket.open().timeout(const Duration(seconds: 4));
    } catch (_) {}
    final held = pocket.worth;
    return held == 0
        ? ''
        : t('Your ecash pocket holds {sats}. It is deleted too. Without its 12 words that money is lost.',
            {'sats': satsLabel(held)});
  }

  static bool isAddress(String text) => _address.hasMatch(text.trim());

  Future<Map<String, dynamic>> _json(Uri url) async {
    try {
      final r = await get(Uri.https(
          NymbotConfig.apiHost, '/api/proxy', {'action': 'json', 'url': '$url'})).timeout(const Duration(seconds: 15));
      if (r.statusCode != 200) throw const EcashError('lnurl');
      return Map<String, dynamic>.from(jsonDecode(utf8.decode(r.bodyBytes)) as Map);
    } catch (_) {
      throw const EcashError('lnurl');
    }
  }

  Future<String> invoiceFor(String address, int sats) async {
    final at = address.trim().split('@');
    final url = Uri.tryParse('https://${at.last}');
    if (url == null || url.host.isEmpty) throw const EcashError('lnurl');
    final info = await _json(url.replace(path: '/.well-known/lnurlp/${at.first}'));
    final back = Uri.tryParse('${info['callback'] ?? ''}');
    final min = info['minSendable'], max = info['maxSendable'];
    if (back == null || back.scheme != 'https' || min is! num || max is! num) throw const EcashError('lnurl');
    if (sats * 1000 < min || sats * 1000 > max) {
      throw AddressRange((min / 1000).ceil(), (max / 1000).floor());
    }
    final got = await _json(back.replace(queryParameters: {...back.queryParametersAll, 'amount': '${sats * 1000}'}));
    final inv = decodeLnInvoice('${got['pr'] ?? ''}');
    if (inv == null || inv.sats != sats) throw const EcashError('lnurl');
    return inv.pr;
  }

  @override
  void dispose() {
    _gone = true;
    _running = false;
    _timer?.cancel();
    _wallet?.client.close();
    super.dispose();
  }
}
