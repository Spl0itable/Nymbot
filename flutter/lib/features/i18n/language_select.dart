import 'package:flutter/material.dart';

import '../../state/app_controller.dart';
import '../../app.dart';
import 'i18n.dart';
import '../gate_backdrop.dart';
import '../nym_glyph.dart';
import '../sheets/sheet.dart';
import '../../core/theme/theme.dart';

class LanguageSelectScreen extends StatelessWidget {
  const LanguageSelectScreen({super.key, required this.onDone});

  final VoidCallback onDone;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final short = MediaQuery.sizeOf(context).height < 480;
    return Scaffold(
      body: GateBackdrop(
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520, maxHeight: 760),
              child: Padding(
                padding: EdgeInsets.all(short ? 14 : 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (!short) ...[
                      const GateWordmark(),
                      const SizedBox(height: 20),
                    ],
                    Text(
                      'Choose your language',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'You can change this anytime in Settings.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color:
                              Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                    const SizedBox(height: 18),
                    Expanded(
                      child: LanguagePickerList(
                        gate: true,
                        selected: I18n.lang,
                        onSelected: (code) async {
                          await app.setLanguage(code);
                          await app.markLanguageChosen();
                          onDone();
                        },
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

Color _gateChip(bool light) =>
    Colors.white.withValues(alpha: light ? 0.7 : 0.04);

Color _gateEdge(bool light) =>
    light ? const Color(0x290F172A) : const Color(0x24FFFFFF);

class LanguagePickerList extends StatefulWidget {
  const LanguagePickerList({
    super.key,
    required this.selected,
    required this.onSelected,
    this.gate = false,
  });

  final String selected;
  final ValueChanged<String> onSelected;
  final bool gate;

  @override
  State<LanguagePickerList> createState() => _LanguagePickerListState();
}

class _LanguagePickerListState extends State<LanguagePickerList> {
  final _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  List<LanguageOption> get _options => [
        const LanguageOption(code: 'en', name: 'English'),
        ...I18n.available.where((l) => l.code != 'en'),
      ];

  @override
  Widget build(BuildContext context) {
    final light = Theme.of(context).brightness == Brightness.light;
    final edge = OutlineInputBorder(
      borderRadius: BorderRadius.circular(NymRadius.lg),
      borderSide: BorderSide(color: _gateEdge(light)),
    );
    final q = _query.trim().toLowerCase();
    final items = q.isEmpty
        ? _options
        : _options
            .where((o) =>
                o.name.toLowerCase().contains(q) ||
                (o.native ?? '').toLowerCase().contains(q) ||
                o.code.toLowerCase().contains(q))
            .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _search,
          decoration: InputDecoration(
            isDense: true,
            filled: widget.gate ? true : null,
            fillColor: widget.gate ? _gateChip(light) : null,
            border: widget.gate ? edge : null,
            enabledBorder: widget.gate ? edge : null,
            prefixIcon: const NymGlyph('search', size: 18),
            hintText: t('Search languages'),
          ),
          onChanged: (v) => setState(() => _query = v),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: items.isEmpty
              ? Center(child: Text(t('No language by that name.')))
              : ListView.builder(
                  itemCount: items.length,
                  itemBuilder: (_, i) {
                    final o = items[i];
                    return _LanguageRow(
                      label: o.label,
                      subtitle: o.label == o.name ? '' : o.name,
                      selected: o.code == widget.selected,
                      gate: widget.gate,
                      onTap: () => widget.onSelected(o.code),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _LanguageRow extends StatelessWidget {
  const _LanguageRow({
    required this.label,
    required this.subtitle,
    required this.selected,
    required this.onTap,
    this.gate = false,
  });

  final String label;
  final String subtitle;
  final bool selected;
  final bool gate;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final light = Theme.of(context).brightness == Brightness.light;
    final radius = BorderRadius.circular(gate ? NymRadius.lg : NymRadius.md);
    return Padding(
      padding: EdgeInsets.symmetric(vertical: gate ? 4 : 2),
      child: InkWell(
        onTap: onTap,
        borderRadius: radius,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: selected
                ? scheme.primary.withValues(alpha: 0.12)
                : gate
                    ? _gateChip(light)
                    : null,
            borderRadius: radius,
            border: Border.all(
              color: selected
                  ? scheme.primary
                  : gate
                      ? _gateEdge(light)
                      : scheme.outlineVariant,
              width: selected ? 1.5 : 1,
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        fontWeight: selected || gate
                            ? FontWeight.w600
                            : FontWeight.w400,
                      ),
                    ),
                    if (subtitle.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          subtitle,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ),
                  ],
                ),
              ),
              if (selected) NymGlyph('check', size: 18, color: scheme.primary),
            ],
          ),
        ),
      ),
    );
  }
}

Future<void> showLanguagePicker(BuildContext context, AppController app) {
  return showNymDialog<void>(
    context: context,
    builder: (dialogContext) => Dialog(
      insetPadding: const EdgeInsets.all(24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 460, maxHeight: 560),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(t('Language'),
                        style: Theme.of(context).textTheme.titleMedium),
                  ),
                  IconButton(
                    icon: const NymGlyph('close', size: 20),
                    tooltip: t('Close'),
                    onPressed: () => Navigator.of(dialogContext).pop(),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Expanded(
                child: LanguagePickerList(
                  selected: I18n.lang,
                  onSelected: (code) {
                    Navigator.of(dialogContext).pop();
                    app.setLanguage(code);
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}
