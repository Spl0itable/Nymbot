import 'package:flutter/material.dart';

import '../../app.dart';
import '../../services/ngit.dart';
import '../../core/crypto/keys.dart';
import '../../models/workspace.dart';
import '../../services/git_forge.dart';
import '../../services/git_review.dart';
import '../../services/pr_watch.dart';
import '../../state/app_controller.dart';
import '../i18n/i18n.dart';
import 'sheet.dart';
import '../nym_glyph.dart';
import '../../core/theme/theme.dart';

Future<void> showReposSheet(BuildContext context) => showNymSheet<void>(
      context,
      (_) => const _ReposSheet(),
    );

class _ReposSheet extends StatefulWidget {
  const _ReposSheet();

  @override
  State<_ReposSheet> createState() => _ReposSheetState();
}

class _ReposSheetState extends State<_ReposSheet> {
  final _host = TextEditingController();
  final _token = TextEditingController();
  final _repo = TextEditingController();
  final _branch = TextEditingController();
  final _paths = TextEditingController();
  final _label = TextEditingController();
  String _provider = 'github';
  bool _writes = true;
  bool _approve = false;
  bool _jobBranches = true;
  String _whenDone = '';
  String _prWatch = '';
  String? _editingId;
  String? _error;
  List<ForgeRepo>? _found;
  final _picked = <String>{};
  final _filter = TextEditingController();
  final _ngit = TextEditingController();
  bool _asking = false;
  bool _looking = false;
  NgitRepo? _announced;

  @override
  void dispose() {
    _host.dispose();
    _token.dispose();
    _repo.dispose();
    _branch.dispose();
    _paths.dispose();
    _label.dispose();
    _filter.dispose();
    _ngit.dispose();
    super.dispose();
  }

  void _reset() {
    setState(() {
      _editingId = null;
      _provider = 'github';
      _writes = true;
      _approve = false;
      _jobBranches = true;
      _whenDone = '';
      _prWatch = '';
      _error = null;
      _host.clear();
      _token.clear();
      _repo.clear();
      _branch.clear();
      _paths.clear();
      _label.clear();
      _found = null;
      _picked.clear();
      _filter.clear();
      _ngit.clear();
      _announced = null;
    });
  }

  /// Reads a NIP-34 announcement and fills the form from it.
  Future<void> _disconnect(AppController app, GitRepo r) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(t('Disconnect this repository')),
        content: Text(t(
            'Forget the access token for {repo}? The repository stays listed, and with sync on your other devices forget the token too.',
            {'repo': r.repo})),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(t('Cancel'))),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(t('Disconnect')),
          ),
        ],
      ),
    );
    if (ok == true) await app.disconnectRepo(r.id);
  }

  Future<void> _lookUp(AppController app) async {
    final typed = _ngit.text.trim();
    if (typed.isEmpty) {
      setState(() =>
          _error = t('Paste an naddr or a nostr:// address first.'));
      return;
    }
    setState(() {
      _looking = true;
      _error = null;
    });
    NgitRepo found;
    try {
      found = await Ngit(app.relays).resolve(typed);
    } on NgitFailure catch (e) {
      if (!mounted) return;
      setState(() {
        _looking = false;
        _error = e.message;
      });
      return;
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _looking = false;
        _error = t('That could not be looked up.');
      });
      return;
    }
    if (!mounted) return;
    final forge = found.forge;
    if (forge == null) {
      setState(() {
        _looking = false;
        _announced = null;
        _error = found.clone.isEmpty
            ? t('“{name}” is announced but lists no clone URL, so there is nowhere to read it from.',
                {'name': found.name})
            : t('“{name}” is announced, but it is cloned from {where}, which has no API Nymbot can read files through.',
                {'name': found.name, 'where': found.clone.first});
      });
      return;
    }
    final wasWhere = _where(_provider, _host.text);
    final nowWhere = _where(forge.provider, forge.host);
    final tokenDropped = _token.text.trim().isNotEmpty && wasWhere != nowWhere;
    setState(() {
      _looking = false;
      _announced = found;
      if (tokenDropped) _token.clear();
      _provider = forge.provider;
      _host.text = forge.host;
      _repo.text = forge.repo;
      if (found.head.isNotEmpty) _branch.text = found.head;
      if (_label.text.trim().isEmpty) _label.text = found.name;
      final parts = <String>[t('Found “{name}”.', {'name': found.name})];
      if (found.head.isNotEmpty) {
        parts.add(t('It says {branch} is current.', {'branch': found.head}));
      }
      if (forge.guessed) {
        parts.add(t('The host is self-hosted, so the provider is a guess — change it if that is wrong.'));
        parts.add(t('Only paste a token that was created on {host}.', {'host': forge.host}));
      }
      parts.add(tokenDropped
          ? t('The token you had was for {was}, so it was cleared. Enter a token for {host}.',
              {'was': wasWhere, 'host': forge.host})
          : t('Add a token for {host} to read it.', {'host': forge.host}));
      _error = parts.join(' ');
    });
  }

  static String _where(String provider, String host) {
    const fallback = {'github': 'github.com', 'gitlab': 'gitlab.com', 'gitea': 'codeberg.org'};
    final typed = host.trim();
    return (typed.isNotEmpty ? typed : (fallback[provider] ?? '')).toLowerCase();
  }

  /// The announcement only applies while the form still points at what it resolved to.
  NgitOrigin? _originFor(String repo, String host) {
    final found = _announced;
    if (found == null || found.forge == null) return null;
    if (found.forge!.repo != repo || found.forge!.host != host) return null;
    return found.origin;
  }

  /// Asks the forge directly from this device which repos the form's token can reach.
  Future<void> _browse(AppController app) async {
    final token = _token.text.trim();
    if (token.isEmpty) {
      setState(() => _error =
          t('Paste a token first, and this will list what it can reach.'));
      return;
    }
    setState(() {
      _asking = true;
      _error = null;
    });
    try {
      final found = await GitForge.listRepos(
        provider: _provider,
        token: token,
        host: _host.text.trim(),
      );
      if (!mounted) return;
      setState(() {
        _found = found;
        _picked.clear();
        _filter.clear();
        _error = found.isEmpty ? t('That token reaches no repositories.') : null;
      });
    } on ForgeException catch (e) {
      if (!mounted) return;
      setState(() => _error = switch (e.reason) {
            ForgeFailure.denied => t(
                'That token was refused. Check it has read access to repositories.'),
            ForgeFailure.noHost =>
              t('A self-hosted forge needs its host before it can be asked.'),
            ForgeFailure.unsupported => t(
                'This provider has no list to ask for. Type the repository in below.'),
            ForgeFailure.unreachable => t(
                'Could not reach that host from this device. Type the repository in below instead.'),
            _ => t('The forge answered with an error. Type the repository in below instead.'),
          });
    } finally {
      if (mounted) setState(() => _asking = false);
    }
  }

  /// Connects every ticked repo with the form's token, provider, host and writes flag.
  Future<void> _link(AppController app) async {
    final found = _found;
    if (found == null) return;
    final picked = found.where((r) => _picked.contains(r.repo)).toList();
    if (picked.isEmpty) {
      setState(() => _error = t('Tick at least one.'));
      return;
    }
    for (final r in picked) {
      await app.saveRepo(
        GitRepo(
          id: bytesToHex(randomBytes(8)),
          repo: r.repo,
          token: _token.text.trim(),
          provider: _provider,
          host: _host.text.trim(),
          branch: r.branch,
          allowWrites: _writes,
          approve: _approve,
          jobBranches: _jobBranches,
          whenDone: _whenDone,
          prWatch: _prWatch,
        ),
        useHere: true,
      );
    }
    _reset();
  }

  Widget _browseList(AppController app, ThemeData theme) {
    final found = _found;
    if (found == null) return const SizedBox.shrink();
    final where = _where(_provider, _host.text);
    final known = {
      for (final r in app.repos)
        if (_where(r.provider, r.host) == where) r.repo.toLowerCase(),
    };
    final needle = _filter.text.trim().toLowerCase();
    final rows = found
        .where((r) =>
            needle.isEmpty ||
            r.repo.toLowerCase().contains(needle) ||
            r.description.toLowerCase().contains(needle))
        .toList();

    return Container(
      margin: const EdgeInsets.only(top: 8, bottom: 4),
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        border: Border.all(color: theme.dividerColor),
        borderRadius: BorderRadius.circular(NymRadius.lg),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: _filter,
            decoration: InputDecoration(
              isDense: true,
              labelText: t('Filter'),
              prefixIcon: const NymGlyph('search', size: 18),
            ),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 6),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 260),
            child: rows.isEmpty
                ? Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text(t('Nothing matches that.'),
                        style: TextStyle(fontSize: NymType.sm, color: theme.hintColor)),
                  )
                : ListView(
                    shrinkWrap: true,
                    children: [
                      for (final r in rows)
                        CheckboxListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: _picked.contains(r.repo),
                          // An already connected repo shows as connected rather than being duplicated.
                          onChanged: known.contains(r.repo.toLowerCase())
                              ? null
                              : (on) => setState(() {
                                    if (on == true) {
                                      _picked.add(r.repo);
                                    } else {
                                      _picked.remove(r.repo);
                                    }
                                  }),
                          title: Text(r.repo,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: NymType.md)),
                          subtitle: Text(
                            [
                              if (r.branch.isNotEmpty) r.branch,
                              r.private ? t('private') : t('public'),
                              if (known.contains(r.repo.toLowerCase()))
                                t('already connected'),
                              if (r.description.isNotEmpty) r.description,
                            ].join(' · '),
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: NymType.xs, color: theme.hintColor),
                          ),
                        ),
                    ],
                  ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              FilledButton(
                onPressed: () => _link(app),
                child: Text(t('Link the ticked ones')),
              ),
              const SizedBox(width: 8),
              TextButton(
                onPressed: () => setState(() {
                  _found = null;
                  _picked.clear();
                }),
                child: Text(t('Close the list')),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _cleanup(AppController app, GitRepo r) async {
    final messenger = ScaffoldMessenger.maybeOf(context);
    final said = await app.cleanupRepoBranches(r);
    if (!mounted) return;
    messenger?.showSnackBar(SnackBar(content: UiText(said)));
    setState(() {});
  }

  void _edit(GitRepo r) {
    setState(() {
      _editingId = r.id;
      _provider = r.provider;
      _writes = r.allowWrites;
      _approve = r.approve;
      _jobBranches = r.jobBranches;
      _whenDone = whenDoneOf(r.whenDone);
      _prWatch = PrWatch.repoChoice(r.prWatch);
      _error = null;
      _host.text = r.host;
      _token.text = r.token;
      _repo.text = r.repo;
      _branch.text = r.branch;
      _paths.text = r.paths;
      _label.text = r.label;
      _ngit.text = r.ngit?.naddr ?? '';
      _announced = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final scoped = app.current?.repoIds ?? const <String>[];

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
            Text(t('Repositories'), style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Text(
              t('Connect as many repositories as you like and tick the ones this chat '
                  'can see. Pro replies read their code and, with writes on, commit, '
                  'branch and open pull requests. Access tokens are sent to the Nymbot '
                  'worker per request and never stored server-side or published to '
                  'relays. With sync on they travel to your other devices sealed to your '
                  'own key, and disconnecting one on any device disconnects it everywhere.'),
              style: const TextStyle(fontSize: NymType.sm),
            ),
            const SizedBox(height: 12),
            if (app.repos.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(
                  t('No repositories yet. Add one below and it becomes available to '
                      'every chat.'),
                  style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).hintColor),
                ),
              ),
            for (final r in app.repos)
              Card(
                margin: const EdgeInsets.only(bottom: 6),
                child: ListTile(
                  dense: true,
                  leading: Checkbox(
                    value: scoped.contains(r.id),
                    onChanged: (_) => app.toggleRepoHere(r.id),
                  ),
                  title: Text(r.display, overflow: TextOverflow.ellipsis),
                  subtitle: Text(
                    [
                      r.allowWrites ? '${r.subtitle} · ${t('writes')}' : r.subtitle,
                      if (r.allowWrites)
                        r.jobBranches
                            ? t('Each job gets its own branch · when done: {choice}', {
                                'choice': whenDoneLabel(
                                    whenDoneFor(r.whenDone, app.settings.whenDone))
                              })
                            : t('Commits straight to the working branch, one job at a time'),
                      if (r.token.isEmpty)
                        t('No access token on this device. Edit it to add one.'),
                    ].join('\n'),
                    style: const TextStyle(fontSize: NymType.xs),
                    overflow: TextOverflow.ellipsis,
                    maxLines: 4,
                  ),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (r.token.isNotEmpty &&
                          r.allowWrites &&
                          r.nymBranches.isNotEmpty)
                        IconButton(
                          key: ValueKey('repo-cleanup-${r.id}'),
                          icon: const Icon(Icons.cleaning_services_outlined, size: 18),
                          tooltip: t('Clean up Nymbot branches'),
                          onPressed: () => _cleanup(app, r),
                        ),
                      IconButton(
                        icon: const NymGlyph('pencil', size: 18),
                        tooltip: t('Edit'),
                        onPressed: () => _edit(r),
                      ),
                      if (r.token.isNotEmpty)
                        IconButton(
                          key: ValueKey('repo-disconnect-${r.id}'),
                          icon: const Icon(Icons.link_off, size: 18),
                          tooltip: t('Disconnect'),
                          onPressed: () => _disconnect(app, r),
                        ),
                      IconButton(
                        icon: const NymGlyph('close', size: 18),
                        tooltip: t('Remove'),
                        onPressed: () => app.deleteRepo(r.id),
                      ),
                    ],
                  ),
                ),
              ),
            if (app.repos.isNotEmpty)
              Wrap(
                children: [
                  TextButton(
                    onPressed: () => app.setReposHere(const []),
                    child: Text(t('Use none here')),
                  ),
                  TextButton(
                    onPressed: () =>
                        app.setReposHere(app.repos.map((r) => r.id).toList()),
                    child: Text(t('Use all here')),
                  ),
                ],
              ),
            const Divider(height: 24),
            Text(
              _editingId == null ? t('Add a repository') : t('Edit repository'),
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 10),
            // A NIP-34 announcement fills in the rest of this form.
            TextField(
              controller: _ngit,
              decoration: InputDecoration(
                labelText: t('Announced on Nostr (ngit)'),
                hintText: 'naddr1… or nostr://npub…/repo',
              ),
              autocorrect: false,
              onSubmitted: (_) => _lookUp(app),
            ),
            const SizedBox(height: 6),
            OutlinedButton.icon(
              icon: _looking
                  ? const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const NymGlyph('search', size: 18),
              label: Text(_looking ? t('Looking…') : t('Look it up')),
              onPressed: _looking ? null : () => _lookUp(app),
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: _provider,
              decoration: InputDecoration(labelText: t('Provider')),
              items: [
                const DropdownMenuItem(value: 'github', child: Text('GitHub')),
                const DropdownMenuItem(value: 'gitlab', child: Text('GitLab')),
                DropdownMenuItem(value: 'gitea', child: Text(t('Gitea / Forgejo'))),
                const DropdownMenuItem(value: 'codeberg', child: Text('Codeberg')),
              ],
              onChanged: (v) => setState(() => _provider = v ?? 'github'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _host,
              decoration:
                  InputDecoration(labelText: t('Host'), hintText: 'github.com'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _token,
              obscureText: true,
              decoration: InputDecoration(labelText: t('Access token')),
            ),
            const SizedBox(height: 6),
            OutlinedButton.icon(
              icon: _asking
                  ? const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const NymGlyph('branch', size: 18),
              label: Text(t('List what this token can reach')),
              onPressed: _asking ? null : () => _browse(app),
            ),
            _browseList(app, Theme.of(context)),
            const SizedBox(height: 10),
            TextField(
              controller: _repo,
              decoration:
                  InputDecoration(labelText: t('Repository'), hintText: 'owner/repo'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _branch,
              decoration: InputDecoration(labelText: t('Branch'), hintText: 'main'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _paths,
              decoration: InputDecoration(
                labelText: t('Only these paths (optional)'),
                hintText: 'src/, docs/README.md',
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _label,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                  labelText: t('Label (optional)'), hintText: 'Frontend'),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _writes,
              title: Text(t('Allow commits, branches and pull requests'),
                  style: const TextStyle(fontSize: NymType.md)),
              onChanged: (v) => setState(() => _writes = v),
            ),
            SwitchListTile(
              key: const ValueKey('repo-approve'),
              contentPadding: EdgeInsets.zero,
              value: _approve,
              title: Text(t('Ask before committing: show the changes for review first'),
                  style: const TextStyle(fontSize: NymType.md)),
              onChanged: (v) => setState(() => _approve = v),
            ),
            SwitchListTile(
              key: const ValueKey('repo-job-branches'),
              contentPadding: EdgeInsets.zero,
              value: _jobBranches,
              title: Text(t('Each job gets its own branch'),
                  style: const TextStyle(fontSize: NymType.md)),
              subtitle: Text(
                  t('Off commits straight to the working branch, for example main, one job at a time.'),
                  style: const TextStyle(fontSize: NymType.xs)),
              onChanged: (v) => setState(() => _jobBranches = v),
            ),
            if (_jobBranches)
              DropdownButtonFormField<String>(
                key: ValueKey('repo-when-done-$_editingId'),
                initialValue: _whenDone,
                isExpanded: true,
                decoration: InputDecoration(labelText: t('When done')),
                items: [
                  DropdownMenuItem(
                    value: '',
                    child: Text(t('Use the default in Settings ({choice})', {
                      'choice': whenDoneLabel(whenDoneFor('', app.settings.whenDone))
                    })),
                  ),
                  for (final choice in whenDoneOptions)
                    DropdownMenuItem(
                        value: choice, child: Text(whenDoneLabel(choice))),
                ],
                onChanged: (v) => setState(() => _whenDone = whenDoneOf(v)),
              ),
            DropdownButtonFormField<String>(
              key: ValueKey('repo-pr-watch-$_editingId'),
              initialValue: _prWatch,
              isExpanded: true,
              decoration: InputDecoration(labelText: t('Watch the pull requests tasks open')),
              items: [
                DropdownMenuItem(
                  value: '',
                  child: Text(t('Use the default in Settings ({choice})', {
                    'choice': app.settings.prWatch ? t('Watch them') : t("Don't watch them")
                  })),
                ),
                DropdownMenuItem(value: 'on', child: Text(t('Watch them'))),
                DropdownMenuItem(value: 'off', child: Text(t("Don't watch them"))),
              ],
              onChanged: (v) => setState(() => _prWatch = PrWatch.repoChoice(v)),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: UiText(_error!,
                    style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: () async {
                if (_token.text.trim().isEmpty || _repo.text.trim().isEmpty) {
                  setState(() =>
                      _error = t('A token and a repository are both needed.'));
                  return;
                }
                final before = _editingId == null
                    ? null
                    : app.repos.where((r) => r.id == _editingId).firstOrNull;
                final nowWhere = _where(_provider, _host.text);
                if (before != null &&
                    before.token.isNotEmpty &&
                    _token.text.trim() == before.token &&
                    nowWhere != _where(before.provider, before.host)) {
                  setState(() {
                    _token.clear();
                    _error = t(
                        'Enter the token for {host} again. A saved token is only sent to the host it was added for.',
                        {'host': nowWhere});
                  });
                  return;
                }
                await app.saveRepo(
                  GitRepo(
                    id: _editingId ?? bytesToHex(randomBytes(8)),
                    repo: _repo.text.trim(),
                    token: _token.text.trim(),
                    provider: _provider,
                    host: _host.text.trim(),
                    branch: _branch.text.trim(),
                    paths: _paths.text.trim(),
                    label: _label.text.trim(),
                    allowWrites: _writes,
                    approve: _approve,
                    jobBranches: _jobBranches,
                    whenDone: _whenDone,
                    prWatch: _prWatch,
                    nymBranches: before?.nymBranches,
                    ngit: _originFor(_repo.text.trim(), _host.text.trim()),
                  ),
                  useHere: _editingId == null,
                );
                _reset();
              },
              child: Text(_editingId == null ? t('Add repository') : t('Save changes')),
            ),
            if (_editingId != null)
              TextButton(onPressed: _reset, child: Text(t('Cancel'))),
          ],
        ),
      ),
    );
  }
}
