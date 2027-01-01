import 'dart:async';

import '../core/crypto/bech32_codec.dart';
import '../core/crypto/schnorr.dart' as schnorr;
import '../features/i18n/i18n.dart';
import '../models/nostr_event.dart';
import '../models/workspace.dart';
import 'relay_pool.dart';

/// Repositories announced on Nostr (NIP-34).
class Ngit {
  const Ngit(this.relays);

  final RelayPool relays;

  static const int kindRepo = 30617;
  static const int kindState = 30618;

  /// Relays used when an address names none.
  static const List<String> fallbackRelays = [
    'wss://relay.ngit.dev',
    'wss://relay.damus.io',
    'wss://nos.lol',
    'wss://relay.primal.net',
  ];

  static const List<String> _blockedSuffixes = [
    '.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa',
    '.corp', '.intranet', '.private', '.localdomain',
  ];

  static const List<String> _rebindDomains = [
    'nip.io', 'sslip.io', 'xip.io', 'nip.direct', 'traefik.me', 'backname.io',
    'localtest.me', 'lvh.me', 'vcap.me', 'lacolhost.com', 'localho.st',
    '1u.ms', 'rbndr.us', 'rebind.it', 'rebind.network',
  ];

  static const Set<String> _blockedHosts = {
    'localhost', 'metadata', 'metadata.google.internal',
    'instance-data', 'ip6-localhost', 'ip6-loopback',
  };

  static bool isPrivateRelayHost(String rawHost) {
    final host = rawHost
        .toLowerCase()
        .replaceAll(RegExp(r'^\[|\]$'), '')
        .replaceAll(RegExp(r'\.+$'), '');
    if (host.isEmpty) return true;
    if (host.contains(':')) {
      if (host.contains('%')) return true;
      if (host == '::' ||
          host == '::1' ||
          RegExp(r'^0*:0*:0*:0*:0*:0*:0*:0*1?$').hasMatch(host)) {
        return true;
      }
      if (RegExp(r'^(?:f[cd]|fe[89a-f]|ff)').hasMatch(host)) return true;
      if (RegExp(r'^(?:0*:){0,5}(?:ffff:)?\d+\.\d+\.\d+\.\d+$').hasMatch(host)) {
        return true;
      }
      if (RegExp(
              r'^(?:0+:){5}(?:0+:0*[0-9a-f]{1,4}:[0-9a-f]{1,4}|ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4})$')
          .hasMatch(host)) {
        return true;
      }
      if (RegExp(r'^0+:').hasMatch(host)) return true;
      if (RegExp(r'^0*100:(?::|(?:0+:)+)').hasMatch(host) ||
          RegExp(r'^2001:(?::|0*:|0*db8:|0*10:|0*20:|0*2:(?:0*:|$))')
              .hasMatch(host)) {
        return true;
      }
      if (RegExp(r'^0*64:ff9b(?::1)?:', caseSensitive: false).hasMatch(host) ||
          host.startsWith('2002:')) {
        return true;
      }
      if (host.startsWith('::')) return true;
      return false;
    }
    if (RegExp(r'^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$',
            caseSensitive: false)
        .hasMatch(host)) {
      final m =
          RegExp(r'^(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})$')
              .firstMatch(host);
      if (m == null) return true;
      final a = int.parse(m.group(1)!);
      final b = int.parse(m.group(2)!);
      final c = int.parse(m.group(3)!);
      final d = int.parse(m.group(4)!);
      if (a > 255 || b > 255 || c > 255 || d > 255) return true;
      if (a == 0 || a == 10 || a == 127 || a >= 224) return true;
      if (a == 169 && b == 254) return true;
      if (a == 172 && b >= 16 && b <= 31) return true;
      if (a == 192 && b == 168) return true;
      if (a == 100 && b >= 64 && b <= 127) return true;
      if (a == 192 && b == 0 && (c == 0 || c == 2)) return true;
      if (a == 198 && (b == 18 || b == 19)) return true;
      if (a == 198 && b == 51 && c == 100) return true;
      if (a == 203 && b == 0 && c == 113) return true;
      return false;
    }
    if (_blockedHosts.contains(host) || !host.contains('.')) return true;
    for (final suf in _blockedSuffixes) {
      if (host.endsWith(suf)) return true;
    }
    for (final dom in _rebindDomains) {
      if (host == dom || host.endsWith('.$dom')) return true;
    }
    return !RegExp(r'^[a-z0-9.-]+$').hasMatch(host);
  }

  static String secureRelayUrl(String raw) {
    final s = raw.trim();
    if (s.isEmpty || s.length > 512 || !s.toLowerCase().startsWith('wss://')) {
      return '';
    }
    final Uri u;
    try {
      u = Uri.parse(s);
    } catch (_) {
      return '';
    }
    if (u.scheme.toLowerCase() != 'wss' ||
        u.userInfo.isNotEmpty ||
        u.hasQuery ||
        u.hasFragment) {
      return '';
    }
    if (u.hasPort && u.port != 443) return '';
    if (isPrivateRelayHost(u.host)) return '';
    final cleanHost = u.host.toLowerCase().replaceAll(RegExp(r'\.+$'), '');
    final path = u.path == '/' ? '' : u.path;
    return 'wss://$cleanHost$path';
  }

  static String _withScheme(String host) {
    final s = host.trim();
    if (s.isEmpty) return '';
    if (RegExp(r'^[a-z][a-z0-9+.-]*://', caseSensitive: false).hasMatch(s)) {
      return s.toLowerCase().startsWith('wss://') ? s : '';
    }
    return 'wss://$s';
  }

  static String? _toPubkey(String who) {
    if (RegExp(r'^[0-9a-f]{64}$', caseSensitive: false).hasMatch(who)) {
      return who.toLowerCase();
    }
    if (who.toLowerCase().startsWith('npub1')) {
      try {
        return decodeNpub(who);
      } catch (_) {
        return null;
      }
    }
    // NIP-05 names need a lookup this service does not do.
    return null;
  }

  /// Accepts an naddr, a `nostr://` clone URL, or its npub-and-identifier parts.
  static NgitAddress? parseAddress(String input) {
    final text = input.trim();
    if (text.isEmpty) return null;

    final bare = RegExp(r'^(?:nostr:)?(naddr1[0-9a-z]+)$', caseSensitive: false)
        .firstMatch(text);
    if (bare != null) return _fromNaddr(bare.group(1)!);

    final wrapped =
        RegExp(r'^nostr://(naddr1[0-9a-z]+)/?$', caseSensitive: false)
            .firstMatch(text);
    if (wrapped != null) return _fromNaddr(wrapped.group(1)!);

    final url = RegExp(r'^nostr://(.+)$', caseSensitive: false).firstMatch(text);
    if (url != null) {
      final parts = url
          .group(1)!
          .split('/')
          .where((p) => p.isNotEmpty)
          .map(Uri.decodeComponent)
          .toList();
      if (parts.length < 2) return null;
      final pubkey = _toPubkey(parts.first);
      if (pubkey == null) return null;
      return NgitAddress(
        pubkey: pubkey,
        identifier: parts.last,
        relays: parts.length > 2 ? secureRelays([_withScheme(parts[1])]) : const [],
      );
    }
    return null;
  }

  static NgitAddress? _fromNaddr(String naddr) {
    final ref = decodeNostrRef(naddr);
    if (ref == null || ref.kind != NostrRefKind.addr) return null;
    if (ref.eventKind != kindRepo) return null;
    return NgitAddress(
      pubkey: ref.pubkey,
      identifier: ref.identifier,
      relays: secureRelays(ref.relays.map(_withScheme)),
    );
  }

  static NgitForge? forgeFor(String cloneUrl) {
    Uri parsed;
    try {
      parsed = Uri.parse(cloneUrl.replaceFirst(RegExp(r'^git\+'), ''));
    } catch (_) {
      return null;
    }
    if (parsed.scheme != 'http' && parsed.scheme != 'https') return null;
    if (parsed.userInfo.isNotEmpty) return null;
    if (parsed.hasPort && parsed.port != 80 && parsed.port != 443 && parsed.port != 8443) {
      return null;
    }
    final host = parsed.host.toLowerCase().replaceAll(RegExp(r'\.+$'), '');
    if (host.isEmpty) return null;
    final path = parsed.path
        .replaceAll(RegExp(r'^/+|/+$'), '')
        .replaceFirst(RegExp(r'\.git$', caseSensitive: false), '');
    final segments = path.split('/').where((s) => s.isNotEmpty).toList();
    if (segments.length < 2) return null;

    if (host == 'github.com' || host == 'www.github.com') {
      return NgitForge(
          provider: 'github', host: 'github.com', repo: segments.take(2).join('/'));
    }
    if (host == 'gitlab.com' || host == 'www.gitlab.com') {
      // GitLab allows nested groups; the worker accepts up to four.
      return NgitForge(
          provider: 'gitlab', host: 'gitlab.com', repo: segments.take(4).join('/'));
    }
    if (host == 'codeberg.org') {
      return NgitForge(
          provider: 'gitea', host: 'codeberg.org', repo: segments.take(2).join('/'));
    }
    if (isPrivateRelayHost(host)) return null;
    final provider = host.contains('gitlab') ? 'gitlab' : 'gitea';
    return NgitForge(
      provider: provider,
      host: parsed.hasPort && parsed.port != 443 && parsed.port != 80
          ? '$host:${parsed.port}'
          : host,
      repo: segments.take(provider == 'gitlab' ? 4 : 2).join('/'),
      guessed: true,
    );
  }

  static List<String> _tagValues(NostrEvent event, String name) {
    final out = <String>[];
    for (final tag in event.tags) {
      if (tag.isEmpty || tag[0] != name) continue;
      for (var i = 1; i < tag.length; i++) {
        if (tag[i].isNotEmpty) out.add(tag[i]);
      }
    }
    return out;
  }

  static String _firstTag(NostrEvent event, String name) {
    final all = _tagValues(event, name);
    return all.isEmpty ? '' : all.first;
  }

  static NostrEvent? newestFrom(
      List<NostrEvent> events, NgitAddress address, int kind) {
    NostrEvent? best;
    for (final ev in events) {
      if (ev.pubkey != address.pubkey || ev.kind != kind) continue;
      if (_firstTag(ev, 'd') != address.identifier) continue;
      if (best != null && ev.createdAt <= best.createdAt) continue;
      if (!schnorr.verifyEvent(ev)) continue;
      best = ev;
    }
    return best;
  }

  static List<String> secureRelays(Iterable<String> urls) {
    final out = <String>[];
    final seen = <String>{};
    for (final u in urls) {
      final ok = secureRelayUrl(u);
      if (ok.isNotEmpty && seen.add(ok)) out.add(ok);
    }
    return out;
  }

  /// Throws with an actionable reason when it cannot resolve.
  Future<NgitRepo> resolve(String input) async {
    final address = parseAddress(input);
    if (address == null) {
      throw NgitFailure(t('That is not a repository address. Paste an naddr, or a nostr:// URL from the repository page.'));
    }
    final where = secureRelays([...address.relays, ...fallbackRelays]);
    final filter = {
      'kinds': [kindRepo],
      'authors': [address.pubkey],
      '#d': [address.identifier],
      'limit': 4,
    };
    // Both the pool and the announcement's own relays.
    final events = [
      for (final part in await Future.wait([
        relays.fetch(filter, timeout: const Duration(seconds: 5)),
        relays.fetchFrom(where, filter, timeout: const Duration(seconds: 6)),
      ]))
        ...part,
    ];
    final announcement = newestFrom(events, address, kindRepo);
    if (announcement == null) {
      throw NgitFailure(t('No repository announcement was found at that address. It may be on relays this app is not connected to.'));
    }

    final clone = _tagValues(announcement, 'clone');
    final announcedRelays = _tagValues(announcement, 'relays');
    NgitForge? forge;
    for (final url in clone) {
      final got = forgeFor(url);
      if (got == null) continue;
      forge = got;
      if (!got.guessed) break;
    }

    final state = await _state(address, announcedRelays);
    return NgitRepo(
      address: address,
      naddr: naddrFor(address),
      repoId: address.identifier,
      owner: address.pubkey,
      name: _firstTag(announcement, 'name').isNotEmpty
          ? _firstTag(announcement, 'name')
          : address.identifier,
      description: _firstTag(announcement, 'description'),
      web: _tagValues(announcement, 'web'),
      clone: clone,
      relays: announcedRelays,
      maintainers: _tagValues(announcement, 'maintainers'),
      euc: announcement.tags
              .where((tag) => tag.length > 2 && tag[0] == 'r' && tag[2] == 'euc')
              .map((tag) => tag[1])
              .firstOrNull ??
          '',
      forge: forge,
      head: state.head,
      refs: state.refs,
    );
  }

  /// The current branch per the repo's kind-30618.
  Future<({String head, Map<String, String> refs})> _state(
      NgitAddress address, List<String> extraRelays) async {
    final where = secureRelays([...address.relays, ...extraRelays, ...fallbackRelays]);
    final filter = {
      'kinds': [kindState],
      'authors': [address.pubkey],
      '#d': [address.identifier],
      'limit': 4,
    };
    List<NostrEvent> events;
    try {
      events = [
        for (final part in await Future.wait([
          relays.fetch(filter, timeout: const Duration(seconds: 4)),
          relays.fetchFrom(where, filter, timeout: const Duration(seconds: 5)),
        ]))
          ...part,
      ];
    } catch (_) {
      events = const [];
    }
    final state = newestFrom(events, address, kindState);
    if (state == null) return (head: '', refs: <String, String>{});
    final refs = <String, String>{};
    for (final tag in state.tags) {
      if (tag.length > 1 && tag[0].startsWith('refs/') && tag[1].isNotEmpty) {
        refs[tag[0]] = tag[1];
      }
    }
    final named = RegExp(r'^ref:\s*refs/heads/(.+)$')
        .firstMatch(_firstTag(state, 'HEAD'));
    return (head: named?.group(1)?.trim() ?? '', refs: refs);
  }

  static String naddrFor(NgitAddress address) {
    try {
      return encodeNaddr(
        identifier: address.identifier,
        pubkey: address.pubkey,
        kind: kindRepo,
        relays: address.relays.take(3).toList(),
      );
    } catch (_) {
      return '';
    }
  }
}

class NgitAddress {
  const NgitAddress({
    required this.pubkey,
    required this.identifier,
    this.relays = const [],
  });

  final String pubkey;
  final String identifier;
  final List<String> relays;
}

class NgitForge {
  const NgitForge({
    required this.provider,
    required this.host,
    required this.repo,
    this.guessed = false,
  });

  final String provider;
  final String host;
  final String repo;

  /// True when the provider was inferred from a self-hosted hostname.
  final bool guessed;
}

class NgitRepo {
  const NgitRepo({
    required this.address,
    required this.naddr,
    required this.repoId,
    required this.owner,
    required this.name,
    required this.description,
    required this.web,
    required this.clone,
    required this.relays,
    required this.maintainers,
    required this.euc,
    required this.forge,
    required this.head,
    required this.refs,
  });

  final NgitAddress address;
  final String naddr;
  final String repoId;
  final String owner;
  final String name;
  final String description;
  final List<String> web;
  final List<String> clone;
  final List<String> relays;
  final List<String> maintainers;
  final String euc;
  final NgitForge? forge;
  final String head;
  final Map<String, String> refs;

  NgitOrigin get origin => NgitOrigin(
        naddr: naddr,
        repoId: repoId,
        name: name,
        web: web.isEmpty ? '' : web.first,
        relays: relays.take(6).toList(),
        maintainers: maintainers.take(8).toList(),
        euc: euc,
      );
}

class NgitFailure implements Exception {
  NgitFailure(this.message);
  final String message;
  @override
  String toString() => message;
}
