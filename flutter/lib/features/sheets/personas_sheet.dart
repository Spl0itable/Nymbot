import 'package:flutter/material.dart';

import '../../app.dart';
import '../../core/crypto/keys.dart';
import '../../models/workspace.dart';
import '../i18n/i18n.dart';
import '../nym_glyph.dart';
import '../nym_glyphs.dart';
import 'sheet.dart';
import '../../core/theme/theme.dart';

String personaIconName(String name) => switch (name) {
      'tools' => t('Tools'),
      'code' => t('Code'),
      'search' => t('Magnifying glass'),
      'pen' => t('Pen'),
      'graduation' => t('Graduation cap'),
      'chart' => t('Chart'),
      'flask' => t('Flask'),
      'scale' => t('Scales'),
      'compass' => t('Compass'),
      'lightbulb' => t('Light bulb'),
      'globe' => t('Globe'),
      'terse' => t('Short lines'),
      'robot' => t('Robot'),
      'model' => t('Model'),
      'person' => t('Person'),
      'bolt' => t('Lightning bolt'),
      _ => name,
    };

Future<void> showPersonasSheet(BuildContext context) => showNymSheet<void>(
      context,
      (_) => const _PersonasSheet(),
    );

class _PersonasSheet extends StatefulWidget {
  const _PersonasSheet();

  @override
  State<_PersonasSheet> createState() => _PersonasSheetState();
}

class _PersonasSheetState extends State<_PersonasSheet> {
  final _name = TextEditingController();
  final _body = TextEditingController();
  String? _editingId;
  String? _error;
  String _icon = 'robot';

  @override
  void dispose() {
    _name.dispose();
    _body.dispose();
    super.dispose();
  }

  void _reset() => setState(() {
        _editingId = null;
        _error = null;
        _icon = 'robot';
        _name.clear();
        _body.clear();
      });

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final active = app.current?.personaId;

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
            Text(t('Personas'), style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Text(
              t('A persona is a standing instruction sent with every message of '
                  'a chat. It never leaves your device except inside those '
                  'messages.'),
              style: const TextStyle(fontSize: NymType.sm),
            ),
            const SizedBox(height: 12),
            for (final p in app.personas)
              Card(
                margin: const EdgeInsets.only(bottom: 6),
                color: p.id == active
                    ? Theme.of(context).colorScheme.primary.withValues(alpha: 0.10)
                    : null,
                child: ListTile(
                  dense: true,
                  leading: NymGlyph(p.icon, size: 20),
                  title: Text(p.name),
                  subtitle: Text(
                    p.instructions,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: NymType.xs),
                  ),
                  onTap: () => app.setPersona(p.id == active ? null : p.id),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        icon: const NymGlyph('copy', size: 17),
                        tooltip: t('Copy'),
                        onPressed: () => setState(() {
                          _editingId = null;
                          _icon = p.icon;
                          _name.text = '${p.name} ${t('(copy)')}';
                          _body.text = p.instructions;
                        }),
                      ),
                      if (!p.builtin)
                        IconButton(
                          icon: const NymGlyph('pencil', size: 17),
                          tooltip: t('Edit'),
                          onPressed: () => setState(() {
                            _editingId = p.id;
                            _icon = p.icon;
                            _name.text = p.name;
                            _body.text = p.instructions;
                          }),
                        ),
                      if (!p.builtin)
                        IconButton(
                          icon: const NymGlyph('close', size: 17),
                          tooltip: t('Delete'),
                          onPressed: () => app.deletePersona(p.id),
                        ),
                    ],
                  ),
                ),
              ),
            if (active != null)
              TextButton(
                onPressed: () => app.setPersona(null),
                child: Text(t('No persona in this chat')),
              ),
            const Divider(height: 24),
            Text(
              _editingId == null ? t('New persona') : t('Edit persona'),
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.sentences,
              decoration:
                  InputDecoration(labelText: t('Name'), hintText: 'Staff engineer'),
            ),
            const SizedBox(height: 10),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(t('Icon'),
                  style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).hintColor)),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final name in kNymPersonaGlyphs)
                  Tooltip(
                    message: personaIconName(name),
                    excludeFromSemantics: true,
                    child: Semantics(
                      key: ValueKey('persona-icon-$name'),
                      button: true,
                      inMutuallyExclusiveGroup: true,
                      selected: name == _icon,
                      label: personaIconName(name),
                      excludeSemantics: true,
                      onTap: () => setState(() => _icon = name),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(NymRadius.md),
                        onTap: () => setState(() => _icon = name),
                        child: Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            border: Border.all(
                              color: name == _icon
                                  ? Theme.of(context).colorScheme.primary
                                  : Theme.of(context).dividerColor,
                            ),
                            borderRadius: BorderRadius.circular(NymRadius.md),
                          ),
                          child: NymGlyph(
                            name,
                            size: 19,
                            color: name == _icon
                                ? Theme.of(context).colorScheme.primary
                                : Theme.of(context).hintColor,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _body,
              textCapitalization: TextCapitalization.sentences,
              minLines: 4,
              scrollPadding: textAreaScrollPadding(context, 4),
              maxLines: 8,
              decoration: InputDecoration(
                  labelText: t('Instructions'), hintText: 'Answer as…'),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(_error!,
                    style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: () async {
                if (_name.text.trim().isEmpty || _body.text.trim().isEmpty) {
                  setState(() => _error =
                      t('A name and some instructions are both needed.'));
                  return;
                }
                await app.savePersona(Persona(
                  id: _editingId ?? bytesToHex(randomBytes(8)),
                  name: _name.text.trim(),
                  instructions: _body.text.trim(),
                  icon: _icon,
                ));
                _reset();
              },
              child: Text(_editingId == null ? t('Save persona') : t('Save changes')),
            ),
            if (_editingId != null)
              TextButton(onPressed: _reset, child: Text(t('Cancel'))),
          ],
        ),
      ),
    );
  }
}

Future<void> showSystemPromptSheet(BuildContext context) =>
    showNymSheet<void>(
      context,
      (_) => const _SystemSheet(),
    );

class _SystemSheet extends StatefulWidget {
  const _SystemSheet();

  @override
  State<_SystemSheet> createState() => _SystemSheetState();
}

class _SystemSheetState extends State<_SystemSheet> {
  late final TextEditingController _body =
      TextEditingController(text: AppScope.read(context).current?.systemPrompt ?? '');

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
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
            Text(t('Custom instructions'),
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Text(
              t('Sent with every message of this chat, on top of any persona.'),
              style: const TextStyle(fontSize: NymType.sm),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _body,
              textCapitalization: TextCapitalization.sentences,
              minLines: 5,
              scrollPadding: textAreaScrollPadding(context, 5),
              maxLines: 10,
              decoration: InputDecoration(
                hintText: t('Always answer in British English, and show the diff before '
                    'the explanation.'),
              ),
            ),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () async {
                await app.setSystemPrompt(_body.text);
                if (context.mounted) Navigator.pop(context);
              },
              child: Text(t('Save')),
            ),
            TextButton(
              onPressed: () async {
                await app.setSystemPrompt('');
                if (context.mounted) Navigator.pop(context);
              },
              child: Text(t('Clear')),
            ),
          ],
        ),
      ),
    );
  }
}
