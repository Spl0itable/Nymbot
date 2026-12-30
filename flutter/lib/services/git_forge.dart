import 'dart:convert';

import 'package:http/http.dart' as http;

class ForgeRepo {
  const ForgeRepo({
    required this.repo,
    this.branch = '',
    this.private = false,
    this.description = '',
  });

  final String repo;
  final String branch;
  final bool private;
  final String description;
}

enum ForgeFailure { noToken, noHost, unsupported, denied, unreachable, failed }

class ForgeException implements Exception {
  const ForgeException(this.reason);

  final ForgeFailure reason;

  @override
  String toString() => 'ForgeException(${reason.name})';
}

/// Lists repos a token can reach; the token goes straight to the forge, never to the worker or a relay.
class GitForge {
  const GitForge._();

  static const supported = {'github', 'gitlab', 'gitea', 'codeberg'};

  /// Only a self-hosted forge has no default host.
  static bool needsHost(String provider) => provider == 'gitea';

  static final _hostRe =
      RegExp(r'^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$');

  static String cleanHost(String raw, [String fallback = '']) {
    final s = (raw.trim().isEmpty ? fallback : raw.trim())
        .replaceAll(RegExp(r'^https?://', caseSensitive: false), '')
        .replaceAll(RegExp(r'/+$'), '')
        .toLowerCase();
    if (s.isEmpty || !_hostRe.hasMatch(s) || !s.contains('.')) return '';
    final Uri u;
    try {
      u = Uri.parse('https://$s');
    } catch (_) {
      return '';
    }
    if (u.userInfo.isNotEmpty ||
        (u.path.isNotEmpty && u.path != '/') ||
        u.hasQuery ||
        u.hasFragment) {
      return '';
    }
    if (u.hasPort && (u.port < 1 || u.port > 65535)) return '';
    final h = u.host.toLowerCase().replaceAll(RegExp(r'\.+$'), '');
    if (h.isEmpty || !h.contains('.')) return '';
    return u.hasPort ? '$h:${u.port}' : h;
  }

  static Uri _url(String provider, String host) {
    switch (provider) {
      case 'github':
        final h = cleanHost(host, 'github.com');
        if (h.isEmpty) throw const ForgeException(ForgeFailure.noHost);
        final base = h == 'github.com' ? 'https://api.github.com' : 'https://$h/api/v3';
        return Uri.parse('$base/user/repos?per_page=100&sort=updated'
            '&affiliation=owner,collaborator,organization_member');
      case 'gitlab':
        final h = cleanHost(host, 'gitlab.com');
        if (h.isEmpty) throw const ForgeException(ForgeFailure.noHost);
        return Uri.parse('https://$h/api/v4/projects'
            '?membership=true&per_page=100&order_by=last_activity_at');
      case 'codeberg':
        final h = cleanHost(host, 'codeberg.org');
        if (h.isEmpty) throw const ForgeException(ForgeFailure.noHost);
        return Uri.parse('https://$h/api/v1/user/repos?limit=100');
      case 'gitea':
        final h = cleanHost(host);
        if (h.isEmpty) throw const ForgeException(ForgeFailure.noHost);
        return Uri.parse('https://$h/api/v1/user/repos?limit=100');
      default:
        throw const ForgeException(ForgeFailure.unsupported);
    }
  }

  static Map<String, String> _headers(String provider, String token) {
    switch (provider) {
      case 'github':
        return {
          'Authorization': 'Bearer $token',
          'Accept': 'application/vnd.github+json',
        };
      case 'gitlab':
        return {'PRIVATE-TOKEN': token};
      default:
        return {'Authorization': 'token $token'};
    }
  }

  static List<ForgeRepo> parse(String provider, dynamic body) {
    final List<dynamic> rows = body is List ? body : const [];
    final out = <ForgeRepo>[];
    for (final row in rows) {
      if (row is! Map) continue;
      switch (provider) {
        case 'gitlab':
          final name = row['path_with_namespace'];
          if (name is! String || name.isEmpty) continue;
          out.add(ForgeRepo(
            repo: name,
            branch: (row['default_branch'] as String?) ?? '',
            private: row['visibility'] != 'public',
            description: (row['description'] as String?) ?? '',
          ));
        default:
          final name = row['full_name'];
          if (name is! String || name.isEmpty) continue;
          out.add(ForgeRepo(
            repo: name,
            branch: (row['default_branch'] as String?) ?? '',
            private: row['private'] == true,
            description: (row['description'] as String?) ?? '',
          ));
      }
    }
    out.sort((a, b) => a.repo.compareTo(b.repo));
    return out;
  }

  static Future<List<ForgeRepo>> listRepos({
    required String provider,
    required String token,
    String host = '',
    http.Client? client,
  }) async {
    if (!supported.contains(provider)) {
      throw const ForgeException(ForgeFailure.unsupported);
    }
    if (token.isEmpty) throw const ForgeException(ForgeFailure.noToken);
    if (needsHost(provider) && host.trim().isEmpty) {
      throw const ForgeException(ForgeFailure.noHost);
    }
    final uri = _url(provider, host.trim());
    final http.Client c = client ?? http.Client();
    http.Response res;
    try {
      final req = http.Request('GET', uri)
        ..followRedirects = false
        ..headers.addAll(_headers(provider, token));
      res = await http.Response.fromStream(
          await c.send(req).timeout(const Duration(seconds: 20)));
    } catch (_) {
      throw const ForgeException(ForgeFailure.unreachable);
    } finally {
      if (client == null) c.close();
    }
    if (res.statusCode == 401 || res.statusCode == 403) {
      throw const ForgeException(ForgeFailure.denied);
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw const ForgeException(ForgeFailure.failed);
    }
    try {
      return parse(provider, jsonDecode(res.body));
    } catch (_) {
      throw const ForgeException(ForgeFailure.failed);
    }
  }
}
