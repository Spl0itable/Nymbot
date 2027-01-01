import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../models/conversation.dart';
import '../command_palette.dart';
import '../desktop_layout.dart';
import '../markdown_body.dart';
import '../i18n/i18n.dart';
import '../purchase_policy.dart';
import '../../core/theme/theme.dart';
import 'sheet.dart';
import '../nym_glyph.dart';

typedef MessageJump = ({String conversationId, String? messageId});

Future<MessageJump?> showSearchSheet(BuildContext context, {String term = ''}) =>
    showNymSheet<MessageJump>(
      context,
      (_) => _SearchSheet(term: term),
    );

class _SearchSheet extends StatefulWidget {
  const _SearchSheet({required this.term});

  final String term;

  @override
  State<_SearchSheet> createState() => _SearchSheetState();
}

class _SearchSheetState extends State<_SearchSheet> {
  late final TextEditingController _field =
      TextEditingController(text: widget.term);
  late String _term = widget.term;
  bool _archived = false;
  ({String term, bool archived})? _asked;
  List<({Conversation conv, ChatMessage? message, String excerpt})> _hits = const [];

  @override
  void dispose() {
    _field.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final asked = (term: _term, archived: _archived);
    if (_asked != asked) {
      _asked = asked;
      _hits = AppScope.read(context).store.searchAll(_term, includeArchived: _archived, limit: 120);
    }
    final hits = _hits;
    final media = MediaQuery.of(context);
    final tight = media.size.height - media.viewInsets.bottom < 520 ||
        media.textScaler.scale(1) > 1.3;
    final head = [
      Text(t('Search everything'),
          style: Theme.of(context).textTheme.titleMedium),
      const SizedBox(height: 10),
      TextField(
        controller: _field,
        autofocus: true,
        decoration: InputDecoration(hintText: t('Search every message')),
        onChanged: (v) => setState(() => _term = v),
      ),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        dense: true,
        value: _archived,
        title: Text(t('Include archived chats'),
            style: const TextStyle(fontSize: NymType.md)),
        onChanged: (v) => setState(() => _archived = v),
      ),
    ];

    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: media.viewInsets.bottom + 16,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (tight)
            ConstrainedBox(
              constraints: BoxConstraints(
                  maxHeight:
                      (media.size.height - media.viewInsets.bottom) * 0.4),
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: head,
                ),
              ),
            )
          else
            ...head,
          Flexible(
            child: _term.trim().isEmpty
                ? Center(
                    child: Text(
                      t('Type to search every message on this device.'),
                      style: TextStyle(color: Theme.of(context).hintColor),
                    ),
                  )
                : hits.isEmpty
                    ? Center(
                        child: Text(t('Nothing matches that.'),
                            style: TextStyle(color: Theme.of(context).hintColor)),
                      )
                    : ListView.builder(
                        key: const ValueKey('search-results'),
                        shrinkWrap: true,
                        itemCount: hits.length,
                        itemBuilder: (context, i) {
                          final hit = hits[i];
                          return ListTile(
                            dense: true,
                            title: Text(
                              hit.conv.title.isEmpty ? t('New chat') : hit.conv.title,
                              overflow: TextOverflow.ellipsis,
                            ),
                            subtitle: Text(
                              hit.excerpt,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: NymType.xs),
                            ),
                            onTap: () => Navigator.pop(context, (
                              conversationId: hit.conv.id,
                              messageId: hit.message?.id,
                            )),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

Future<MessageJump?> showSavedMessagesSheet(BuildContext context) =>
    showNymSheet<MessageJump>(
      context,
      (_) => const _SavedSheet(),
    );

class _SavedSheet extends StatefulWidget {
  const _SavedSheet();

  @override
  State<_SavedSheet> createState() => _SavedSheetState();
}

class _SavedSheetState extends State<_SavedSheet> {
  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final rows = app.store.pinnedMessages();

    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('Saved messages'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 10),
          if (rows.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 20),
              child: Text(
                t('Nothing saved yet. Use the star under any message.'),
                textAlign: TextAlign.center,
                style: TextStyle(color: Theme.of(context).hintColor),
              ),
            ),
          Flexible(
            child: ListView.builder(
              shrinkWrap: true,
              itemCount: rows.length,
              itemBuilder: (context, i) {
                final row = rows[i];
                return ListTile(
                  dense: true,
                  title: Text(
                    row.conv.title.isEmpty ? t('New chat') : row.conv.title,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(
                    MarkdownBody.plain(shownContent(row.message)),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: NymType.xs),
                  ),
                  onTap: () => Navigator.pop(context, (
                    conversationId: row.conv.id,
                    messageId: row.message.id,
                  )),
                  trailing: IconButton(
                    icon: const NymGlyph('copy', size: 17),
                    tooltip: t('Copy'),
                    onPressed: () =>
                        Clipboard.setData(ClipboardData(text: shownContent(row.message))),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

Future<void> showTagsSheet(BuildContext context) => showNymSheet<void>(
      context,
      (_) => const _TagsSheet(),
    );

class _TagsSheet extends StatefulWidget {
  const _TagsSheet();

  @override
  State<_TagsSheet> createState() => _TagsSheetState();
}

class _TagsSheetState extends State<_TagsSheet> {
  late final TextEditingController _tags = TextEditingController(
      text: (AppScope.read(context).current?.tags ?? const []).join(', '));
  final _folder = TextEditingController();
  String? _folderId;

  @override
  void initState() {
    super.initState();
    _folderId = AppScope.read(context).current?.folderId;
  }

  @override
  void dispose() {
    _tags.dispose();
    _folder.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final folders = app.folders;

    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 16,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(t('Tags and folder'), style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            TextField(
              controller: _tags,
              decoration: InputDecoration(
                labelText: t('Tags'),
                hintText: 'work, crypto, draft',
                helperText: t('Comma separated. Tags show in the chat list and are searchable.'),
              ),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              isExpanded: true,
              initialValue: folders.any((f) => f.id == _folderId) ? _folderId : null,
              decoration: InputDecoration(labelText: t('Folder')),
              items: [
                DropdownMenuItem<String?>(value: null, child: Text(t('No folder'))),
                for (final f in folders)
                  DropdownMenuItem<String?>(value: f.id, child: Text(f.name)),
              ],
              onChanged: (v) => setState(() => _folderId = v),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _folder,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                        labelText: t('Or create one'), hintText: 'Projects'),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: () async {
                    if (_folder.text.trim().isEmpty) return;
                    final created = await app.createFolder(_folder.text.trim());
                    if (!mounted) return;
                    _folder.clear();
                    setState(() => _folderId = created.id);
                  },
                  child: Text(t('Create')),
                ),
              ],
            ),
            const SizedBox(height: 14),
            FilledButton(
              onPressed: () async {
                await app.setTagsAndFolder(
                  _tags.text.split(',').map((x) => x.trim()).where((x) => x.isNotEmpty).toList(),
                  _folderId,
                );
                if (context.mounted) Navigator.pop(context);
              },
              child: Text(t('Save')),
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> showStatsSheet(BuildContext context) => showNymSheet<void>(
      context,
      (_) => const _StatsSheet(),
    );

class _StatsSheet extends StatelessWidget {
  const _StatsSheet();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final stats = app.currentStats();
    final device = app.deviceStats();

    Widget cell(String value, String label) => Expanded(
          child: Container(
            margin: const EdgeInsets.all(4),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              border: Border.all(color: Theme.of(context).dividerColor),
              borderRadius: BorderRadius.circular(NymRadius.md),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(value, style: Theme.of(context).textTheme.titleLarge),
                Text(label,
                    style:
                        TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor)),
              ],
            ),
          ),
        );

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('Chat statistics'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 12),
          Row(children: [
            cell('${stats.sent}', t('Messages sent')),
            cell('${stats.replies}', t('Replies')),
          ]),
          Row(children: [
            cell(creditFigure(stats.standard), t('Standard credits spent here')),
            cell(creditFigure(stats.pro), t('Pro credits spent here')),
          ]),
          Row(children: [
            cell('${stats.words}', t('Words exchanged')),
          ]),
          Row(children: [
            cell(creditFigure(device.standard),
                t('Standard credits spent in chats on this device')),
            cell(creditFigure(device.pro),
                t('Pro credits spent in chats on this device')),
          ]),
          Row(children: [
            cell('${device.replies}', t('Replies in chats on this device')),
          ]),
          Text(
            t('Standard and Pro are separate balances, so they are counted '
                'apart. Chats deleted from this device are not counted.'),
            style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
          ),
          if (app.current != null && app.capUsedLineOf(app.current!).isNotEmpty)
            Row(children: [
              cell(app.capUsedLineOf(app.current!), t('Spending cap')),
            ]),
        ],
      ),
    );
  }
}

Future<void> showShortcutsSheet(BuildContext context) => showNymSheet<void>(
      context,
      (_) => const _ShortcutsSheet(),
    );

class _ShortcutsSheet extends StatelessWidget {
  const _ShortcutsSheet();

  @override
  Widget build(BuildContext context) {
    final rows = <(String, String)>[
      ('?', t('Commands, typed at the start of a message')),
      ('!', t('Send a message without this chat\'s history')),
      (t('Tap a message'), t('Copy, quote, branch, rate or save it')),
      (t('Press and hold text'), t('Select part of a message to copy it')),
      (t('Swipe from the left'), t('Open the chat list')),
      (t('The paperclip'), t('Attach a file or a picture')),
      (shortcutLabel('K'), t('Open the command palette')),
      (shortcutLabel('B / I / E'), t('Bold, italic or code in the composer')),
      (shortcutLabel('Shift+E'), t('A fenced code block in the composer')),
      (shortcutLabel('Enter'), t('Send')),
      (t('Shift+Enter'), t('A new line, when Enter sends')),
      (shortcutLabel('F'), t('Find in this chat')),
      (shortcutLabel('Shift+F'), t('Search every chat')),
      (shortcutLabel('N'), t('New chat')),
      (shortcutLabel(r'\'), t('Show or hide the sidebar')),
      (shortcutLabel('Shift+M'), t('Pick a model')),
      (shortcutLabel('Shift+G'), t('Repositories')),
      (shortcutLabel('Shift+P'), t('Prompt library')),
      (shortcutLabel('Shift+S'), t('Ask the last question again')),
      (shortcutLabel('Shift+C'), t('Copy the last reply')),
      (t('Esc'), t('Close a sheet or the find bar')),
      (t('Shift+Esc'), t('Stop the reply being written')),
    ];
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('Getting around'), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 12),
          for (final row in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Flexible(
                    child: Container(
                      padding:
                          const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        border:
                            Border.all(color: Theme.of(context).dividerColor),
                        borderRadius: BorderRadius.circular(NymRadius.xs),
                      ),
                      child: Text(row.$1,
                          style: const TextStyle(
                              fontFamily: kMonoFamily,
                              fontFamilyFallback: kMonoFallback,
                              fontSize: NymType.xs)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                      child: Text(row.$2, style: const TextStyle(fontSize: NymType.md))),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

const Set<String> _botOnlyChoices = {
  'permissions',
  'rename',
  'duplicate',
  'system',
  'tags',
  'stats',
  'caps',
  'share-link',
};

class ChatMenuItem {
  const ChatMenuItem(this.id, this.icon, this.label, {this.danger = false});

  final String id;
  final Widget icon;
  final String label;
  final bool danger;
}

List<List<ChatMenuItem>> chatMenuGroups(Conversation conv) {
  final groups = <List<ChatMenuItem>>[
    [
      ChatMenuItem('find', const NymGlyph('search', size: 19), t('Find in this chat')),
      ChatMenuItem('rename', const NymGlyph('pencil', size: 19), t('Rename')),
      ChatMenuItem('pin', NymGlyph('pin', size: 19, filled: conv.pinned),
          conv.pinned ? t('Unpin') : t('Pin')),
      ChatMenuItem('archive', const Icon(Icons.archive_outlined, size: 19),
          conv.archived ? t('Unarchive') : t('Archive')),
      ChatMenuItem('duplicate', const NymGlyph('branch', size: 19), t('Duplicate')),
    ],
    [
      ChatMenuItem('system', const NymGlyph('person', size: 19), t('Custom instructions')),
      ChatMenuItem('tags', const NymGlyph('workspace', size: 19), t('Tags and folder')),
      ChatMenuItem('stats', const NymGlyph('chart', size: 19), t('Chat statistics')),
      ChatMenuItem('caps', const NymGlyph('wallet', size: 19), t('Spending caps')),
      ChatMenuItem('permissions', const NymGlyph('tools', size: 19), t('Standing permissions')),
    ],
    [
      ChatMenuItem('share-link', const NymGlyph('link', size: 19), t('Share a link')),
      ChatMenuItem('share', const Icon(Icons.ios_share, size: 19), t('Share the transcript')),
      ChatMenuItem('export', const NymGlyph('artifacts', size: 19), t('Export')),
      ChatMenuItem('copy', const NymGlyph('copy', size: 19), t('Copy the transcript')),
    ],
    [
      ChatMenuItem('clear', const Icon(Icons.cleaning_services_outlined, size: 19),
          t('Clear this chat'), danger: true),
      ChatMenuItem('delete', const NymGlyph('trash', size: 19), t('Delete'), danger: true),
    ],
  ];
  return [
    for (final group in groups)
      if ([
        for (final item in group)
          if (!conv.support || !_botOnlyChoices.contains(item.id)) item,
      ]
          case final kept when kept.isNotEmpty)
        kept,
  ];
}

List<ChatMenuItem> chatExportItems() => [
      ChatMenuItem('export-md', const NymGlyph('artifacts', size: 19), t('Export as Markdown')),
      ChatMenuItem('export-txt', const NymGlyph('terse', size: 19), t('Export as plain text')),
      ChatMenuItem('export-json', const NymGlyph('code', size: 19), t('Export as JSON')),
    ];

Offset? chatMenuAnchor(BuildContext button) {
  if (!desktopLayout(button) || !mousePointer()) return null;
  final box = button.findRenderObject();
  if (box is! RenderBox || !box.hasSize) return null;
  return box.localToGlobal(box.size.bottomLeft(Offset.zero));
}

Future<String?> showChatMenu(BuildContext context, Conversation conv, {Offset? at}) async {
  final groups = chatMenuGroups(conv);
  final choice = at == null
      ? await _chatMenuSheet(context, groups)
      : await _chatMenuPopup(context, groups, at);
  if (choice != 'export' || !context.mounted) return choice;
  final exports = [chatExportItems()];
  return at == null
      ? _chatMenuSheet(context, exports)
      : _chatMenuPopup(context, exports, at);
}

Widget _chatMenuIcon(BuildContext context, ChatMenuItem item) => item.danger
    ? IconTheme.merge(
        data: IconThemeData(color: Theme.of(context).danger),
        child: item.icon,
      )
    : item.icon;

TextStyle? _chatMenuText(BuildContext context, ChatMenuItem item) =>
    item.danger ? TextStyle(color: Theme.of(context).danger) : null;

Future<String?> _chatMenuSheet(BuildContext context, List<List<ChatMenuItem>> groups) =>
    showNymSheet<String>(
      context,
      wideWidth: 380,
      (context) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            key: const ValueKey('chat-menu'),
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final (index, group) in groups.indexed) ...[
                if (index > 0) const Divider(height: 9),
                for (final item in group)
                  ListTile(
                    key: ValueKey('chat-menu-${item.id}'),
                    dense: true,
                    leading: _chatMenuIcon(context, item),
                    iconColor: item.danger ? Theme.of(context).danger : null,
                    title: Text(item.label, style: _chatMenuText(context, item)),
                    onTap: () => Navigator.pop(context, item.id),
                  ),
              ],
            ],
          ),
        ),
      ),
    );

Future<String?> _chatMenuPopup(
    BuildContext context, List<List<ChatMenuItem>> groups, Offset at) {
  final overlay = Navigator.of(context).overlay!.context.findRenderObject()! as RenderBox;
  final size = overlay.size;
  return showMenu<String>(
    context: context,
    position: RelativeRect.fromLTRB(at.dx, at.dy, size.width - at.dx, size.height - at.dy),
    items: [
      for (final (index, group) in groups.indexed) ...[
        if (index > 0) const PopupMenuDivider(height: 9),
        for (final item in group)
          PopupMenuItem<String>(
            key: ValueKey('chat-menu-${item.id}'),
            value: item.id,
            height: 36,
            child: Row(
              children: [
                _chatMenuIcon(context, item),
                const SizedBox(width: 12),
                Flexible(
                  child: Text(item.label,
                      overflow: TextOverflow.ellipsis,
                      style: (_chatMenuText(context, item) ?? const TextStyle())
                          .copyWith(fontSize: NymType.base)),
                ),
              ],
            ),
          ),
      ],
    ],
  );
}
