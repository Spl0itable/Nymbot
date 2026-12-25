import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app.dart';
import '../config.dart';
import '../core/crypto/bech32_codec.dart' as bech32;
import '../core/crypto/keys.dart';
import '../core/crypto/pq.dart' as pq;
import '../core/theme/theme.dart';
import '../core/utils/safe_url.dart';
import '../services/key_backup.dart';
import '../services/key_file.dart';
import '../services/nickname.dart';
import '../services/passkey_backup.dart';
import '../services/nostr/event_signer.dart';
import '../services/nostr/nip46.dart';
import '../services/nostr/nip55.dart';
import '../state/app_controller.dart';
import '../state/identity.dart';
import 'i18n/i18n.dart';
import 'brand_buttons.dart';
import 'gate_backdrop.dart';
import 'key_backup_ui.dart';
import 'secret_guard.dart';
import 'nym_glyph.dart';
import 'sheets/sheet.dart';

const String nymbotWordmark = r'''                                  ##\                  ##\
                                  ## |                 ## |
#######\  ##\   ##\ ######\####\  #######\   ######\ ######\
##  __##\ ## |  ## |##  _##  _##\ ##  __##\ ##  __##\\_##  _|
## |  ## |## |  ## |## / ## / ## |## |  ## |## /  ## | ## |
## |  ## |## |  ## |## | ## | ## |## |  ## |## |  ## | ## |##\
## |  ## |\####### |## | ## | ## |#######  |\######  | \####  |
\__|  \__| \____## |\__| \__| \__|\_______/  \______/   \____/
          ##\   ## |
          \######  |
           \______/''';

/// Onboarding, and the one-time reveal of the nsec and recovery code.
class GateScreen extends StatefulWidget {
  const GateScreen({super.key});

  @override
  State<GateScreen> createState() => _GateScreenState();
}

class _GateScreenState extends State<GateScreen> {
  /// How many epochs to scan for the account's announced key.
  static const int _epochScan = 12;

  final _nsec = TextEditingController();
  final _nickname = TextEditingController();
  bool _importing = false;
  bool _nicknameOpen = false;
  bool _revealing = false;
  final _shownKeys = <String>{};
  bool _busy = false;
  String? _error;
  final _bunker = TextEditingController();
  final _relay = TextEditingController(text: nip46DefaultRelay);
  bool _remoteOpen = false;
  Nip46Signer? _offer;
  String? _signerStatus;
  String? _authUrl;
  String? _backupStatus;
  bool _backupSpin = false;
  bool _passkeyReady = false;

  @override
  void initState() {
    super.initState();
    _checkPasskey();
  }

  Future<void> _checkPasskey() async {
    final ok = await AppScope.read(context).passkeys.available();
    if (mounted && ok != _passkeyReady) setState(() => _passkeyReady = ok);
  }

  @override
  void dispose() {
    _nsec.dispose();
    _nickname.dispose();
    _bunker.dispose();
    _relay.dispose();
    _dropOffer();
    super.dispose();
  }

  void _dropOffer() {
    final offer = _offer;
    _offer = null;
    _authUrl = null;
    if (offer != null) unawaited(offer.close());
  }

  void _openAuth(String url) {
    if (!mounted) return;
    setState(() => _authUrl = url);
  }

  void _approveAuth() {
    final url = _authUrl;
    setState(() => _authUrl = null);
    if (url != null) unawaited(launchSafeUrl(url));
  }

  String _signerError(Object e) =>
      e is SignerFailure ? e.message : t('Could not connect to your signer.');

  Future<void> _connectBunker() async {
    if (_busy) return;
    final app = AppScope.read(context);
    _dropOffer();
    setState(() {
      _error = null;
      _busy = true;
      _signerStatus = t('Waiting for your signer…');
    });
    Nip46Signer signer;
    try {
      signer = await Nip46Signer.bunker(_bunker.text,
          sockets: app.signerSockets, onAuthUrl: _openAuth);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _signerStatus = null;
          _error = _signerError(e);
        });
      }
      return;
    }
    if (!mounted) {
      unawaited(signer.close());
      return;
    }
    await _useSigner(signer);
  }

  Future<void> _showConnectCode() async {
    final app = AppScope.read(context);
    _dropOffer();
    Nip46Signer offer;
    try {
      offer = Nip46Signer.offer(
          relays: [_relay.text], sockets: app.signerSockets);
    } catch (e) {
      setState(() => _error = _signerError(e));
      return;
    }
    offer.onAuthUrl = _openAuth;
    setState(() {
      _offer = offer;
      _error = null;
      _signerStatus = t('Waiting for your signer…');
    });
    try {
      await offer.waitForSigner();
    } catch (e) {
      if (!mounted || !identical(_offer, offer)) return;
      _dropOffer();
      setState(() {
        _signerStatus = null;
        _error = _signerError(e);
      });
      return;
    }
    if (!mounted || !identical(_offer, offer)) return;
    _offer = null;
    setState(() => _busy = true);
    await _useSigner(offer);
  }

  Future<void> _connectApp() async {
    if (_busy) return;
    _dropOffer();
    setState(() {
      _error = null;
      _busy = true;
      _signerStatus = t('Waiting for your signer…');
    });
    Nip55Signer signer;
    try {
      final apps = await Nip55Signer.apps();
      if (apps.isEmpty) {
        throw SignerFailure(t('No signer app is installed. Install one such as Amber, then try again.'));
      }
      final chosen = apps.length == 1 ? apps.single : await _pickApp(apps);
      if (chosen == null) {
        if (mounted) {
          setState(() {
            _busy = false;
            _signerStatus = null;
          });
        }
        return;
      }
      signer = await Nip55Signer.connect(package: chosen.package);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _signerStatus = null;
          _error = _signerError(e);
        });
      }
      return;
    }
    if (!mounted) return;
    await _useSigner(signer);
  }

  Future<SignerApp?> _pickApp(List<SignerApp> apps) => showDialog<SignerApp>(
        context: context,
        builder: (context) => SimpleDialog(
          title: Text(t('Choose a signer app')),
          children: [
            for (final app in apps)
              SimpleDialogOption(
                onPressed: () => Navigator.of(context).pop(app),
                child: Text(app.name),
              ),
          ],
        ),
      );

  void _cancelSigner() {
    _dropOffer();
    setState(() {
      _signerStatus = null;
      _busy = false;
    });
  }

  Future<void> _useSigner(RemoteSigner remote) async {
    final app = AppScope.read(context);
    setState(() {
      _busy = true;
      _signerStatus = null;
    });
    final AccountRoot probe;
    try {
      probe = await app.probeAccountRoot(
          QueuedSigner(remote, waiting: app.identity.waiting));
    } catch (e) {
      unawaited(remote.close());
      if (mounted) {
        setState(() {
          _busy = false;
          _error = _signerError(e);
        });
      }
      return;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) {
      unawaited(remote.close());
      return;
    }
    if (!probe.present && probe.announced == null) {
      await app.identity.useSigner(remote);
      await _takeNickname(app);
      if (!mounted) return;
      if (!probe.read) {
        app.identity.rootLocked = false;
        app.signIn();
        return;
      }
      await app.mintAndRecordRoot();
      if (!mounted) return;
      setState(() => _revealing = true);
      return;
    }
    final linked = await _askForCode(probe);
    if (!mounted) {
      unawaited(remote.close());
      return;
    }
    await app.identity.useSigner(remote,
        root: linked?.root, epoch: linked?.epoch ?? 0);
    await _takeNickname(app);
    app.signIn();
  }

  Future<void> _takeNickname(AppController app) async {
    final value = Nickname.clean(_nickname.text);
    _nickname.clear();
    if (value.isNotEmpty) await app.setNickname(value);
  }

  Future<void> _generate({Uint8List? secret, Uint8List? pqRoot}) async {
    if (_busy) return;
    final app = AppScope.read(context);
    setState(() => _busy = true);
    try {
      await app.identity.generate(secret: secret, root: pqRoot);
      await _takeNickname(app);
      // A brand-new key cannot have a root yet, so just write the row for later devices.
      final root = app.identity.root;
      if (root != null) {
        unawaited(app.storage
            .publishPqRootRecord(app.identity.signer, root)
            .catchError((_) => false));
      }
      await app.carryNewKey();
      if (mounted) setState(() => _revealing = true);
    } catch (e) {
      if (mounted) setState(() => _error = t('Could not create a key.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Asks the account what it holds before choosing a PQ root, since publishing a second root strands the first.
  Future<void> _import() => _importKey(_nsec.text);

  void _notice(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: UiText(text, key: const ValueKey('backup-notice')),
      duration: const Duration(seconds: 12),
    ));
  }

  Future<void> _importKey(String input, {String? pq, bool fresh = false}) async {
    final app = AppScope.read(context);
    final carried = pq == null ? null : Identity.rootFromCode(pq);
    if (pq != null && carried == null) {
      _notice(t('The backup held a post-quantum recovery code that could not be '
          'read, so it was skipped.'));
    }
    Uint8List sk;
    try {
      sk = app.identity.readSecret(input);
    } catch (e) {
      setState(() => _error =
          e is FormatException ? e.message : t('That key could not be read.'));
      return;
    }

    setState(() {
      _error = null;
      _busy = true;
    });
    final AccountRoot probe;
    try {
      probe = await app.probeAccountRoot(LocalSigner(sk));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;

    if (!probe.present && probe.announced == null) {
      try {
        await app.identity.import(input);
      } catch (e) {
        setState(() => _error = t('That key could not be read.'));
        return;
      }
      await _takeNickname(app);
      if (!mounted) return;
      // Neither source answered: sign in without minting, and without locking.
      if (!probe.read) {
        if (carried != null) await app.identity.adoptRootCode(pq!);
        if (!mounted) return;
        app.identity.rootLocked = false;
        if (fresh) {
          await app.carryNewKey();
          if (!mounted) return;
          setState(() => _revealing = true);
        } else {
          app.signIn();
        }
        return;
      }
      // D1 and relays both hold nothing, so mint and reveal a root as for a new key.
      await app.mintAndRecordRoot(existing: carried == null ? null : pq);
      if (fresh) await app.carryNewKey();
      if (!mounted) return;
      if (carried != null && !fresh) {
        app.signIn();
      } else {
        setState(() => _revealing = true);
      }
      return;
    }

    var linked =
        pq != null && carried != null ? _checkCode(pq, probe) : null;
    if (linked == null && carried != null) {
      linked = await _askForCode(probe,
          note: t('The post-quantum recovery code in the backup does not match '
              'this account, so it was not used.'));
    } else {
      linked ??= await _askForCode(probe);
    }
    if (!mounted) return;
    try {
      await app.identity.import(
        input,
        root: linked?.root,
        epoch: linked?.epoch ?? 0,
      );
    } catch (e) {
      setState(() => _error = t('That key could not be read.'));
      return;
    }
    await _takeNickname(app);
    app.signIn();
  }

  void _backupNote(String? text, {bool spin = false}) {
    if (!mounted) return;
    setState(() {
      _backupStatus = text;
      _backupSpin = spin;
    });
  }

  Future<void> _continueWith(BackupStore store) async {
    if (_busy) return;
    final app = AppScope.read(context);
    final provider = store.provider;
    setState(() {
      _error = null;
      _busy = true;
    });
    _backupNote(signingInWith(provider), spin: true);
    var found = <BackupCandidate>[];
    String? chosenHex;
    String? chosenPq;
    ({Uint8List secret, Uint8List root})? fresh;
    try {
      final accountId = await store.signIn();
      if (!mounted) return;
      _backupNote(t('Looking for a backup…'), spin: true);
      final files = await store.readAll();
      if (!mounted) return;
      if (files.isEmpty) {
        fresh = await _createBackedUp(app.keyBackups, store, accountId);
      } else {
        found = await unlockBackups(
              context,
              backups: app.keyBackups,
              provider: provider,
              accountId: accountId,
              files: files,
              status: _backupNote,
              legacyAccount: legacyAccountFor(store),
              migrateTo: store,
            ) ??
            [];
        if (found.isEmpty || !mounted) return;
        final chosen = found.length == 1
            ? found.single
            : await pickBackupKey(context, provider, found);
        if (chosen != null) {
          chosenHex = bytesToHex(chosen.secret);
          chosenPq = chosen.pq;
        }
      }
    } on BackupCancelled {
      return;
    } catch (e) {
      if (mounted) setState(() => _error = backupErrorMessage(e));
      return;
    } finally {
      for (final candidate in found) {
        candidate.wipe();
      }
      if (mounted) {
        setState(() {
          _busy = false;
          _backupStatus = null;
          _backupSpin = false;
        });
      }
    }
    if (!mounted) return;
    if (fresh != null) {
      await _generate(secret: fresh.secret, pqRoot: fresh.root);
    } else if (chosenHex != null) {
      await _importKey(chosenHex, pq: chosenPq);
    }
  }

  Future<({Uint8List secret, Uint8List root})?> _createBackedUp(
      KeyBackups backups, BackupStore store, String accountId) async {
    final provider = store.provider;
    _backupNote(null);
    final pin = await chooseBackupPin(
      context,
      provider,
      intro: t('There is no key backed up in this {provider} account yet. '
          'Choose a PIN to create a new key and back it up.',
          {'provider': provider.label}),
    );
    if (pin == null || !mounted) return null;
    _backupNote(t('Encrypting…'), spin: true);
    final secret = generatePrivateKey();
    final root = pq.pqGenerateRoot();
    Uint8List? key;
    try {
      key = await backups.derive(provider, accountId, pin);
      final payload = encryptBackup(secret, key, pq: bech32.encodeNymPq(root));
      _backupNote(t('Saving the backup to {provider}…',
          {'provider': provider.label}), spin: true);
      await store.write(payload);
    } catch (_) {
      wipeBytes(secret);
      rethrow;
    } finally {
      wipeBytes(key);
    }
    return (secret: secret, root: root);
  }

  Future<void> _continueWithPasskey() async {
    if (_busy) return;
    final app = AppScope.read(context);
    setState(() {
      _error = null;
      _busy = true;
    });
    _backupNote(t('Waiting for your passkey…'), spin: true);
    BackupBundle? bundle;
    String? missing;
    try {
      bundle = await app.passkeys
          .restore(progress: (text) => _backupNote(text, spin: true));
    } on BackupCancelled {
      missing = t('No passkey was chosen.');
    } on PasskeyNone {
      missing = t('There is no Nymbot passkey on this device.');
    } on PasskeyNotFound {
      missing = t('No key backup is linked to this passkey.');
    } catch (e) {
      if (mounted) setState(() => _error = backupErrorMessage(e));
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _backupStatus = null;
          _backupSpin = false;
        });
      }
    }
    if (!mounted) {
      bundle?.wipe();
      return;
    }
    if (bundle != null) {
      final hex = bytesToHex(bundle.secret);
      bundle.wipe();
      await _importKey(hex, pq: bundle.pq);
      return;
    }
    if (missing == null) return;
    final create = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(t('No key backup found')),
        content: Text(missing!),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(t('Cancel')),
          ),
          FilledButton(
            key: const ValueKey('passkey-offer-create'),
            onPressed: () => Navigator.pop(context, true),
            child: Text(t('Create a new key and back it up with a passkey')),
          ),
        ],
      ),
    );
    if (create == true && mounted) await _createWithPasskey();
  }

  Future<void> _createWithPasskey() async {
    if (_busy) return;
    final app = AppScope.read(context);
    setState(() {
      _error = null;
      _busy = true;
    });
    _backupNote(t('Creating a passkey…'), spin: true);
    final secret = generatePrivateKey();
    final code = bech32.encodeNymPq(pq.pqGenerateRoot());
    String? notice;
    try {
      await app.passkeys.backUp(secret,
          pq: code, progress: (text) => _backupNote(text, spin: true));
    } on BackupCancelled {
      wipeBytes(secret);
      return;
    } catch (e) {
      notice = t('Your new key is not backed up: {reason} You can try again in '
          'Settings → Identity → Back up with a passkey.', {
        'reason': passkeyErrorMessage(e, google: app.keyBackups.google != null),
      });
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _backupStatus = null;
          _backupSpin = false;
        });
      }
    }
    if (!mounted) {
      wipeBytes(secret);
      return;
    }
    final hex = bytesToHex(secret);
    wipeBytes(secret);
    if (notice != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: UiText(notice, key: const ValueKey('passkey-notice')),
        duration: const Duration(seconds: 12),
      ));
    }
    await _importKey(hex, pq: code, fresh: true);
  }

  /// Null when the user continued without the code; it can be pasted in Identity later.
  Future<({Uint8List root, int epoch})?> _askForCode(AccountRoot probe,
      {String? note}) async {
    var entered = '';
    String? error;
    final result = await showNymDialog<({Uint8List root, int epoch})?>(
      context: context,
      barrierDismissible: false,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => AlertDialog(
          scrollable: true,
          title: Text(t('This key already has a post-quantum root')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (note != null) ...[
                Text(note,
                    key: const ValueKey('gate-code-note'),
                    style: TextStyle(color: Theme.of(context).danger)),
                const SizedBox(height: 10),
              ],
              Text(t('Your settings and conversations are sealed to it, and '
                  'so are your replies. Paste the recovery code from the '
                  'device that made it — Identity → Post-quantum root, in '
                  'Nymbot or Nymchat.\n\nWithout it this device can still '
                  'chat, but it cannot open anything the other one saved.')),
              const SizedBox(height: 14),
              TextField(
                onChanged: (value) => entered = value,
                autocorrect: false,
                decoration: InputDecoration(
                  labelText: t('Recovery code'),
                  hintText: 'nympq1…',
                  errorText: error,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(null),
              child: Text(t('Carry on without it')),
            ),
            FilledButton(
              onPressed: () {
                final typed = entered.trim();
                if (typed.isEmpty) {
                  Navigator.of(context).pop(null);
                  return;
                }
                final checked = _checkCode(typed, probe);
                if (checked == null) {
                  setSheet(() => error = _codeError(typed, probe));
                  return;
                }
                Navigator.of(context).pop(checked);
              },
              child: Text(t('Link this device')),
            ),
          ],
        ),
      ),
    );
    return result;
  }

  /// The root a pasted code carries, if it is this account's, with the currently advertised epoch.
  ({Uint8List root, int epoch})? _checkCode(String typed, AccountRoot probe) {
    final root = Identity.rootFromCode(typed);
    if (root == null) return null;
    // The record states the account's root exactly, without an epoch.
    final recorded = probe.fingerprint;
    if (recorded != null && Identity.fingerprintOfCode(typed) != recorded) {
      return null;
    }
    final announced = probe.announced;
    if (announced != null) {
      for (var epoch = 0; epoch <= _epochScan; epoch++) {
        final derived = Identity.kemForCode(typed, epoch);
        if (derived != null && _sameBytes(derived, announced)) {
          return (root: root, epoch: epoch);
        }
      }
      if (recorded == null) return null;
    }
    return (root: root, epoch: 0);
  }

  String _codeError(String typed, AccountRoot probe) {
    if (Identity.rootFromCode(typed) == null) {
      return t('That is not a recovery code. It starts with nympq1.');
    }
    if (probe.fingerprint != null) {
      return t('That code does not match the root this account recorded. '
          'Check you copied it from the right account.');
    }
    return t('That code does not match the key this account advertises. '
        'Check you copied it from the right account.');
  }

  static bool _sameBytes(Uint8List a, Uint8List b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Scaffold(
      body: GateBackdrop(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 520),
                child: _revealing ? _reveal(app) : _welcome(),
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _nicknameField() => [
        const SizedBox(height: 4),
        Semantics(
          expanded: _nicknameOpen,
          child: TextButton(
            key: const ValueKey('gate-nickname-toggle'),
            onPressed: () => setState(() => _nicknameOpen = !_nicknameOpen),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(child: Text(t('Nickname (optional)'))),
                const SizedBox(width: 4),
                NymGlyph('chevron',
                    size: 16,
                    color: Theme.of(context).colorScheme.primary,
                    quarterTurns: _nicknameOpen ? 2 : 0),
              ],
            ),
          ),
        ),
        if (_nicknameOpen) ...[
          TextField(
            key: const ValueKey('gate-nickname'),
            controller: _nickname,
            maxLength: Nickname.max,
            autocorrect: false,
            enableSuggestions: false,
            decoration: InputDecoration(
              hintText: t('Nickname'),
              counterText: '',
            ),
          ),
          const SizedBox(height: 4),
          Text(
            t('The name you see for yourself in the app. It stays private: it syncs between your devices encrypted, and is never published or sent to the model.'),
            style: const TextStyle(fontSize: NymType.sm),
          ),
        ],
      ];

  Widget _welcome() => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const GateWordmark(),
          const SizedBox(height: 20),
          if (AppScope.of(context).deletedElsewhere) ...[
            Semantics(
              liveRegion: true,
              child: Container(
                key: const ValueKey('gate-deleted-notice'),
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(NymRadius.md),
                  border: Border.all(
                      color: Theme.of(context)
                          .colorScheme
                          .primary
                          .withValues(alpha: 0.35)),
                ),
                child: Text(
                  t('This identity was deleted from another device.'),
                  textAlign: TextAlign.center,
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
          const SizedBox(height: 8),
          if (!_importing) ...[
            FilledButton(
                onPressed: _busy ? null : _generate,
                child: Text(t('Create a key'))),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () => setState(() => _importing = true),
              child: Text(t('I already have one')),
            ),
            ..._backupButtons(),
          ] else ...[
            TextField(
              controller: _nsec,
              obscureText: true,
              autocorrect: false,
              decoration: InputDecoration(
                labelText: t('Your private key'),
                hintText: 'nsec1…',
              ),
              onSubmitted: (_) => _import(),
            ),
            const SizedBox(height: 6),
            Text(
              t('The same key you use in Nymchat, or any other Nostr app. It stays '
              'on this device.'),
              style: TextStyle(fontSize: NymType.sm),
            ),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: _busy ? null : _import,
              child: Text(t('Sign in')),
            ),
            const SizedBox(height: 16),
            Text(
              t('Or keep your key in a signer and let Nymbot ask it:'),
              style: const TextStyle(fontSize: NymType.sm),
            ),
            const SizedBox(height: 8),
            if (Nip55Signer.supported) ...[
              OutlinedButton(
                key: const ValueKey('gate-signer-app'),
                onPressed: _busy ? null : _connectApp,
                child: Text(t('Connect a signer app')),
              ),
              const SizedBox(height: 8),
            ],
            OutlinedButton(
              key: const ValueKey('gate-remote'),
              onPressed: _busy
                  ? null
                  : () => setState(() => _remoteOpen = !_remoteOpen),
              child: Text(t('Remote signer')),
            ),
            if (_remoteOpen) ..._remotePane(),
            TextButton(
              onPressed: _busy
                  ? null
                  : () {
                      _dropOffer();
                      setState(() {
                        _importing = false;
                        _remoteOpen = false;
                        _signerStatus = null;
                      });
                    },
              child: Text(t('Back')),
            ),
          ],
          ..._nicknameField(),
          if (_backupStatus != null) ...[
            const SizedBox(height: 12),
            BackupStatusLine(_backupStatus!, spin: _backupSpin),
          ] else if (_busy) ...[
            const SizedBox(height: 12),
            Text(
              t('Checking whether this key already has a post-quantum root…'),
              style: const TextStyle(fontSize: NymType.sm),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 12),
            UiText(_error!, style: TextStyle(color: Theme.of(context).danger)),
          ],
          const SizedBox(height: 20),
          _agreement(context),
        ],
      );

  List<Widget> _backupButtons() {
    final stores = AppScope.of(context).keyBackups.stores;
    if (stores.isEmpty && !_passkeyReady) return const [];
    return [
      const SizedBox(height: brandGroupGap),
      for (final store in stores) ...[
        if (store != stores.first) const SizedBox(height: 8),
        ProviderButton(
          key: ValueKey('gate-${store.provider.name}'),
          provider: store.provider,
          onPressed: _busy ? null : () => _continueWith(store),
        ),
      ],
      if (stores.isNotEmpty) ...[
        const SizedBox(height: 6),
        Text(
          t('Your key stays yours. Google or Apple only keeps an encrypted copy, '
              'locked with a PIN they never see, so you can sign in again on '
              'another device.'),
          style: const TextStyle(fontSize: NymType.sm),
        ),
      ],
      if (_passkeyReady) ...[
        if (stores.isNotEmpty) const SizedBox(height: brandPasskeyGap),
        PasskeyButton(
          key: const ValueKey('gate-passkey'),
          label: t('Continue with a passkey'),
          onPressed: _busy ? null : _continueWithPasskey,
        ),
        const SizedBox(height: 6),
        Text(
          stores.isEmpty
              ? t('A passkey can hold an encrypted copy of your key, with no '
                  'PIN. It syncs through your passkey provider.')
              : t('A passkey can hold an encrypted copy of your key too, with '
                  'no PIN. It syncs through your passkey provider.'),
          style: const TextStyle(fontSize: NymType.sm),
        ),
      ],
    ];
  }

  List<Widget> _remotePane() {
    final link = _offer?.connectUri;
    return [
      const SizedBox(height: 12),
      TextField(
        key: const ValueKey('gate-bunker'),
        controller: _bunker,
        autocorrect: false,
        enableSuggestions: false,
        decoration: InputDecoration(
          labelText: t('Connection link from your signer'),
          hintText: 'bunker://…',
        ),
        onSubmitted: (_) => _connectBunker(),
      ),
      const SizedBox(height: 8),
      FilledButton.tonal(
        key: const ValueKey('gate-bunker-connect'),
        onPressed: _busy || link != null ? null : _connectBunker,
        child: Text(t('Connect')),
      ),
      const SizedBox(height: 14),
      Text(
        t('Or show a code for your signer to scan:'),
        style: const TextStyle(fontSize: NymType.sm),
      ),
      const SizedBox(height: 6),
      TextField(
        key: const ValueKey('gate-relay'),
        controller: _relay,
        autocorrect: false,
        enableSuggestions: false,
        enabled: link == null && !_busy,
        decoration: InputDecoration(labelText: t('Relay')),
      ),
      const SizedBox(height: 8),
      if (link == null)
        OutlinedButton(
          key: const ValueKey('gate-show-code'),
          onPressed: _busy ? null : _showConnectCode,
          child: Text(t('Show a connection code')),
        )
      else ...[
        Center(
          child: Container(
            padding: const EdgeInsets.all(10),
            color: Colors.white,
            child: QrImageView(
              data: link,
              size: 220,
              backgroundColor: Colors.white,
            ),
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: SelectableText(
                link,
                key: const ValueKey('gate-connect-link'),
                maxLines: 3,
                style: const TextStyle(
                    fontFamily: kMonoFamily,
                    fontFamilyFallback: kMonoFallback,
                    fontSize: NymType.xs),
              ),
            ),
            IconButton(
              icon: const NymGlyph('copy', size: 18),
              tooltip: t('Copy the link'),
              onPressed: () async {
                await SecretScreen.copy(link);
                if (!mounted) return;
                ScaffoldMessenger.of(context)
                    .showSnackBar(SnackBar(content: UiText(t('Copied.'))));
              },
            ),
          ],
        ),
      ],
      if (_signerStatus != null) ...[
        const SizedBox(height: 8),
        Row(
          children: [
            const SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: UiText(_signerStatus!,
                  key: const ValueKey('gate-signer-status'),
                  style: const TextStyle(fontSize: NymType.sm)),
            ),
            if (link != null)
              TextButton(
                key: const ValueKey('gate-signer-cancel'),
                onPressed: _cancelSigner,
                child: Text(t('Cancel')),
              ),
          ],
        ),
        if (_authUrl != null) ...[
          const SizedBox(height: 8),
          FilledButton.tonal(
            key: const ValueKey('gate-signer-auth'),
            onPressed: _approveAuth,
            child: Text(t('Open the approval page')),
          ),
        ],
      ],
      const SizedBox(height: 8),
    ];
  }

  Widget _agreement(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final faint = scheme.onSurface.withValues(alpha: 0.6);
    final style = TextStyle(fontSize: NymType.sm, color: faint);
    final link = style.copyWith(
      color: scheme.secondary,
      decoration: TextDecoration.underline,
      decorationColor: scheme.secondary,
    );
    Widget linkTo(String label, String path) => Semantics(
          link: true,
          child: MouseRegion(
            cursor: SystemMouseCursors.click,
            child: GestureDetector(
              onTap: () => launchUrl(Uri.parse('https://${NymbotConfig.apiHost}$path'),
                  mode: LaunchMode.externalApplication),
              child: Text(label, style: link),
            ),
          ),
        );
    final spans = <InlineSpan>[];
    final template = t('By continuing you agree to the {terms} and {privacy}.');
    final parts = template.split(RegExp(r'(\{terms\}|\{privacy\})'));
    final marks = RegExp(r'\{terms\}|\{privacy\}').allMatches(template).map((m) => m.group(0)).toList();
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].isNotEmpty) spans.add(TextSpan(text: parts[i]));
      if (i < marks.length) {
        spans.add(WidgetSpan(
          alignment: PlaceholderAlignment.baseline,
          baseline: TextBaseline.alphabetic,
          child: marks[i] == '{terms}'
              ? linkTo(t('Terms'), '/terms/')
              : linkTo(t('Privacy Policy'), '/privacy/'),
        ));
      }
    }
    return Text.rich(TextSpan(style: style, children: spans), textAlign: TextAlign.center);
  }

  Widget _reveal(AppController app) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_shownKeys.isNotEmpty) const SecretGuard(),
          Text(app.identity.hasNsec ? t('Back these up now') : t('Back this up now'),
              style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text(
            app.identity.hasNsec
                ? t('Nobody can reissue either of these — not even us. Without them, this '
                    'identity, its history and any credits on it are gone.')
                : t('Nobody can reissue this — not even us. Your private key stays in your signer, so there is no nsec to back up here.'),
          ),
          const SizedBox(height: 18),
          if (app.identity.hasNsec) ...[
            _copyRow(t('Private key (nsec)'), app.identity.nsec),
            const SizedBox(height: 14),
          ],
          _copyRow(t('Post-quantum recovery code'), app.identity.rootCode),
          const SizedBox(height: 6),
          Text(
            t('The second one seeds the key that makes your messages '
            'quantum-resistant. Paste it into another device — or into Nymchat — '
            'to link it to this account.'),
            style: TextStyle(fontSize: NymType.sm),
          ),
          const SizedBox(height: 20),
          OutlinedButton(
            key: const ValueKey('reveal-save'),
            onPressed: () => _saveKeys(app),
            child: Text(t('Save to a file')),
          ),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: app.signIn,
            child: Text(t('I have saved them')),
          ),
        ],
      );

  Future<void> _saveKeys(AppController app) async {
    final lines = [
      t('Nymbot recovery keys'),
      '',
      t('Anyone who has this file can open your account. Keep it somewhere safe and never share it.'),
      '',
      if (app.identity.hasNsec) ...[t('Private key (nsec)'), app.identity.nsec, ''],
      t('Post-quantum recovery code'),
      app.identity.rootCode,
      '',
    ];
    var saved = false;
    String? failed;
    try {
      saved = await KeyFile.save(lines.join('\n'));
    } catch (_) {
      failed = t('Could not save the file.');
    }
    if (!mounted || (!saved && failed == null)) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: UiText(failed ?? t('Saved.'))),
    );
  }

  Widget _copyRow(String label, String value) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: NymType.sm)),
          const SizedBox(height: 4),
          Row(
            children: [
              Expanded(
                child: SelectableText(
                  _shownKeys.contains(label) ? value : '•' * 24,
                  style: const TextStyle(fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback, fontSize: NymType.sm),
                ),
              ),
              IconButton(
                icon: Icon(_shownKeys.contains(label) ? Icons.visibility_off : Icons.visibility,
                    size: 18),
                tooltip: _shownKeys.contains(label) ? t('Hide') : t('Show'),
                onPressed: () => setState(() =>
                    _shownKeys.contains(label) ? _shownKeys.remove(label) : _shownKeys.add(label)),
              ),
              IconButton(
                icon: const NymGlyph('copy', size: 18),
                tooltip: t('Copy'),
                onPressed: () async {
                  await SecretScreen.copy(value);
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: UiText(t('Copied.'))),
                  );
                },
              ),
            ],
          ),
        ],
      );
}
