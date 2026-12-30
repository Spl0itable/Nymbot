import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../app.dart';
import '../../core/theme/theme.dart';
import '../../services/chat_engine.dart';
import '../../state/app_controller.dart';
import '../brand_tile.dart';
import '../desktop_layout.dart';
import '../../models/model_maker.dart';
import '../i18n/i18n.dart';
import '../purchase_policy.dart';
import '../nym_glyph.dart';
import 'credits_sheet.dart';
import 'sheet.dart';

Future<void> showModelsSheet(BuildContext context, {String filter = ''}) =>
    showNymSheet<void>(
      context,
      (_) => _ModelsSheet(initialFilter: filter),
    );

class ModelPicker {
  static final RegExp _reasoning = RegExp(r'reason|think|o\d|r1|deep');
  static final RegExp _vision =
      RegExp(r'vision|image|multimodal|omni|4o|gemini|claude|gpt-4');
  static final RegExp _code =
      RegExp(r'code|coder|dev|engineer|sonnet|opus|qwen|kimi');
  static final RegExp _space = RegExp(r'\s+');

  static String kindOf(Map<String, dynamic> m) =>
      (m['kind'] as String?) ?? 'chat';

  static bool matches(
      Map<String, dynamic> m, String filter, List<String> favourites) {
    final kind = kindOf(m);
    final text =
        '${m['key']} ${m['label']} ${m['description'] ?? ''}'.toLowerCase();
    switch (filter) {
      case 'image':
      case 'video':
      case 'speech':
        return kind == filter;
      case 'reasoning':
        return kind == 'chat' &&
            (m['reasoning'] == true || _reasoning.hasMatch(text));
      case 'vision':
        return kind == 'chat' && (m['vision'] == true || _vision.hasMatch(text));
      case 'code':
        return kind == 'chat' && _code.hasMatch(text);
      case 'favourites':
        return favourites.contains(m['key']);
      default:
        return true;
    }
  }

  static bool matchesTerm(Map<String, dynamic> m, String term) {
    final words =
        term.toLowerCase().split(_space).where((w) => w.isNotEmpty).toList();
    if (words.isEmpty) return true;
    final haystack = '${m['key']} ${m['label']} ${m['description'] ?? ''} '
            '${m['author'] ?? ''} ${kindOf(m)}'
        .toLowerCase();
    return words.every(haystack.contains);
  }

  static double price(Map<String, dynamic> m, Map<String, dynamic>? catalog) =>
      ChatEngine.nominalTurnRange(m, catalog)?.$1 ??
      ((m['credits'] as num?)?.toDouble() ?? 0);

  static String? resolutionFor(Map<String, dynamic> m, String? stored) =>
      AppController.resolutionEntry(m, stored) != null
          ? stored
          : AppController.defaultResolution(m);

  static Map<String, dynamic> atResolution(
      Map<String, dynamic> m, String? res) {
    final r = AppController.resolutionEntry(m, res);
    if (r == null || res == AppController.defaultResolution(m)) return m;
    return {
      ...m,
      'credits': r['credits'],
      'max': r['credits'],
      if (r['usd'] != null) 'usd': r['usd'],
    };
  }

  static double _ceiling(Map<String, dynamic> m) =>
      ((m['max'] ?? m['credits']) as num?)?.toDouble() ?? 0;

  static String _name(Map<String, dynamic> m) =>
      '${m['label'] ?? m['key'] ?? ''}'.toLowerCase();

  static List<Map<String, dynamic>> sorted(Iterable<Map<String, dynamic>> models,
      String sort, Map<String, dynamic>? catalog) {
    final out = [...models];
    int byName(Map<String, dynamic> a, Map<String, dynamic> b) =>
        _name(a).compareTo(_name(b));
    switch (sort) {
      case 'name':
        out.sort(byName);
      case 'price-low':
      case 'price-high':
        final sign = sort == 'price-high' ? -1 : 1;
        out.sort((a, b) {
          var c = price(a, catalog).compareTo(price(b, catalog));
          if (c == 0) c = _ceiling(a).compareTo(_ceiling(b));
          return c != 0 ? sign * c : byName(a, b);
        });
    }
    return out;
  }

  static const List<String> chatFilters = [
    'all',
    'reasoning',
    'vision',
    'code',
    'favourites',
  ];

  static const List<String> popularMakers = [
    'anthropic',
    'openai',
    'google',
    'xai',
    'deepseek',
    'meta',
    'mistralai',
    'qwen',
    'moonshotai',
  ];

  static List<Map<String, dynamic>> modelsOf(Map<String, dynamic>? catalog) =>
      (catalog?['models'] as List?)?.cast<Map<String, dynamic>>() ?? const [];

  static bool isChat(Map<String, dynamic> m) =>
      kindOf(m) == 'chat' && m['command'] == null;

  static int credits(Map<String, dynamic> m) =>
      (m['credits'] as num?)?.toInt() ?? 0;

  static int ceiling(Map<String, dynamic> m) =>
      (m['max'] as num?)?.toInt() ?? credits(m);

  static String slugOf(Map<String, dynamic> m, Map<String, dynamic> group) =>
      (m['authorSlug'] as String?) ?? (group['authorSlug'] as String? ?? '');

  static (double, double) turnRange(
          Map<String, dynamic> m, Map<String, dynamic>? catalog) =>
      ChatEngine.nominalTurnRange(m, catalog) ??
      (credits(m).toDouble(), ceiling(m).toDouble());

  static String creditsLabel(int credits, int max) {
    final span = max > credits;
    final n = span ? '${figure(credits)}–${figure(max)}' : figure(credits);
    return (!span && credits == 1)
        ? t('{n} Pro credit', {'n': n})
        : t('{n} Pro credits', {'n': n});
  }

  static String turnLabel(
      Map<String, dynamic> m, Map<String, dynamic>? catalog) {
    if (m['credits'] == null && m['metered'] == true) return '—';
    final span = ChatEngine.nominalTurnRange(m, catalog);
    if (span == null) return creditsLabel(credits(m), ceiling(m));
    final (low, high) = span;
    final lo = creditFigure(low);
    final hi = creditFigure(high);
    if (lo == hi) {
      return lo == '1'
          ? t('~{n} Pro credit a reply', {'n': lo})
          : t('~{n} Pro credits a reply', {'n': lo});
    }
    return t('~{low}–{high} Pro credits a reply', {'low': lo, 'high': hi});
  }

  static String pairLabel(Map<String, dynamic> a, Map<String, dynamic> b,
      Map<String, dynamic>? catalog) {
    final (aLow, aHigh) = turnRange(a, catalog);
    final (bLow, bHigh) = turnRange(b, catalog);
    final lo = creditFigure(aLow + bLow);
    final hi = creditFigure(aHigh + bHigh);
    return lo == hi
        ? t('Both replies together: ~{n} Pro credits', {'n': lo})
        : t('Both replies together: ~{low}–{high} Pro credits',
            {'low': lo, 'high': hi});
  }

  static String? rates(Map<String, dynamic> m, Map<String, dynamic>? catalog) {
    if (ChatEngine.nominalTurnCredits(m, catalog) == null || creditPurchasesDisabled) return null;
    final pin = m['inUsdPerMTok'];
    final pout = m['outUsdPerMTok'];
    final cached = (m['cacheReadUsdPerMTok'] as num?)?.toDouble() ?? 0;
    return cached > 0
        ? t('{in}/M in · {out}/M out · {cached}/M cached',
            {'in': '\$$pin', 'out': '\$$pout', 'cached': '\$$cached'})
        : t('{in}/M in · {out}/M out', {'in': '\$$pin', 'out': '\$$pout'});
  }

  static (String?, String?) compareDefaults(Map<String, dynamic>? catalog,
      {String? pinned, List<String> favourites = const []}) {
    final chats = [
      for (final m in modelsOf(catalog))
        if (isChat(m) && m['key'] is String) m,
    ];
    if (chats.isEmpty) return (null, null);
    String maker(Map<String, dynamic> m) => BrandMarks.canonical(
        ModelMaker.of(m, catalog)?.slug ?? '${m['author'] ?? ''}');
    int rank(Map<String, dynamic> m) {
      final starred = favourites.contains(m['key']) ? 0 : 1;
      final at = popularMakers.indexOf(maker(m));
      return starred * 100 + (at < 0 ? popularMakers.length : at);
    }

    final order = {for (var i = 0; i < chats.length; i++) chats[i]['key']: i};
    final ranked = [...chats]..sort((x, y) {
        final c = rank(x).compareTo(rank(y));
        return c != 0 ? c : order[x['key']]!.compareTo(order[y['key']]!);
      });
    final a = chats.firstWhere((m) => m['key'] == pinned,
        orElse: () => ranked.first);
    final others = ranked.where((m) => m['key'] != a['key']);
    final b = others.where((m) => maker(m) != maker(a)).firstOrNull ??
        others.firstOrNull;
    return (a['key'] as String, b?['key'] as String?);
  }
}

Future<Map<String, dynamic>?> showModelChoice(
  BuildContext context, {
  required String title,
  required Map<String, dynamic>? catalog,
  String? current,
  Map<String, String> unavailable = const {},
  String? noneLabel,
  bool includeMedia = false,
  String Function(Map<String, dynamic> model)? price,
}) =>
    showNymSheet<Map<String, dynamic>>(
      context,
      (_) => _ModelChoice(
        title: title,
        catalog: catalog,
        current: current,
        unavailable: unavailable,
        noneLabel: noneLabel,
        includeMedia: includeMedia,
        price: price,
      ),
    );

class ModelSlot extends StatelessWidget {
  const ModelSlot({
    super.key,
    required this.title,
    required this.model,
    required this.catalog,
    required this.onTap,
    this.emptyLabel,
    this.emptyNote,
  });

  final String title;
  final Map<String, dynamic>? model;
  final Map<String, dynamic>? catalog;
  final VoidCallback? onTap;
  final String? emptyLabel;
  final String? emptyNote;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final m = model;
    final maker = ModelMaker.of(m, catalog);
    final name = m == null
        ? (emptyLabel ?? t('Pick a model'))
        : '${m['label'] ?? m['key']}';
    final priced = m != null &&
        (m['credits'] != null ||
            ChatEngine.nominalTurnRange(m, catalog) != null);
    return Semantics(
      button: true,
      label: '$title: $name',
      excludeSemantics: true,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(NymRadius.lg),
          child: Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              border: Border.all(color: theme.dividerColor),
              borderRadius: BorderRadius.circular(NymRadius.lg),
            ),
            child: Row(
              children: [
                maker == null
                    ? const SizedBox(
                        width: 32,
                        height: 32,
                        child: Center(child: NymGlyph('model', size: 20)),
                      )
                    : BrandTile(slug: maker.slug, size: 32),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        maker == null
                            ? title.toUpperCase()
                            : '${title.toUpperCase()} · ${maker.name}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                            fontSize: NymType.xs,
                            letterSpacing: 1,
                            color: theme.hintColor),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontSize: NymType.base, fontWeight: FontWeight.w600),
                      ),
                      if (m != null && priced)
                        Text(
                          ModelPicker.turnLabel(m, catalog),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: NymType.sm, color: Theme.of(context).lightning),
                        )
                      else if (m == null && emptyNote != null)
                        Text(
                          emptyNote!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style:
                              TextStyle(fontSize: NymType.sm, color: theme.hintColor),
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                Text(t('Change'),
                    style: TextStyle(
                        fontSize: NymType.md, color: theme.colorScheme.primary)),
                NymGlyph('chevron',
                    size: 18,
                    color: theme.colorScheme.primary,
                    quarterTurns: 3),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ModelChoice extends StatelessWidget {
  const _ModelChoice({
    required this.title,
    required this.catalog,
    required this.current,
    required this.unavailable,
    required this.noneLabel,
    required this.includeMedia,
    this.price,
  });

  final String title;
  final Map<String, dynamic>? catalog;
  final String? current;
  final Map<String, String> unavailable;
  final String? noneLabel;
  final bool includeMedia;
  final String Function(Map<String, dynamic> model)? price;

  @override
  Widget build(BuildContext context) {
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.95,
      minChildSize: 0.5,
      maxChildSize: 0.95,
      builder: (context, controller) => Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 10),
            Expanded(
              child: ModelList(
                catalog: catalog,
                loading: false,
                chatOnly: !includeMedia && price == null,
                filters: price != null
                    ? const []
                    : includeMedia
                        ? ModelList.everyFilter
                        : ModelPicker.chatFilters,
                price: price,
                selectedKeys: {?current},
                unavailable: unavailable,
                scrollController: controller,
                onPick: (m, _) => Navigator.pop(context, m),
                footer: [
                  if (noneLabel != null) ...[
                    const SizedBox(height: 8),
                    OutlinedButton(
                      key: const ValueKey('model-choice-none'),
                      style: current == null
                          ? OutlinedButton.styleFrom(
                              side: BorderSide(
                                  color:
                                      Theme.of(context).colorScheme.primary))
                          : null,
                      onPressed: () =>
                          Navigator.pop(context, const <String, dynamic>{}),
                      child: Text(noneLabel!),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ModelList extends StatefulWidget {
  const ModelList({
    super.key,
    required this.catalog,
    required this.loading,
    required this.onPick,
    this.filters = ModelList.everyFilter,
    this.chatOnly = false,
    this.initialTerm = '',
    this.selectedKeys = const {},
    this.unavailable = const {},
    this.scrollController,
    this.footer = const [],
    this.endNote = const [],
    this.onRetry,
    this.resolutionOf,
    this.onPickResolution,
    this.price,
  });

  static const double roomyHeight = 460;

  static const List<String> everyFilter = [
    'all',
    'reasoning',
    'vision',
    'code',
    'image',
    'video',
    'speech',
    'favourites',
  ];

  final Map<String, dynamic>? catalog;
  final bool loading;
  final void Function(Map<String, dynamic> model, Map<String, dynamic> group)
      onPick;
  final List<String> filters;
  final bool chatOnly;
  final String initialTerm;
  final Set<String> selectedKeys;
  final Map<String, String> unavailable;
  final ScrollController? scrollController;
  final List<Widget> footer;
  final List<Widget> endNote;
  final VoidCallback? onRetry;
  final String? Function(Map<String, dynamic> model)? resolutionOf;
  final void Function(Map<String, dynamic> model, Map<String, dynamic> group,
      String resolution)? onPickResolution;
  final String Function(Map<String, dynamic> model)? price;

  @override
  State<ModelList> createState() => _ModelListState();
}

class _ModelListState extends State<ModelList> {
  late String _term = widget.initialTerm;
  String _filter = 'all';
  String _sort = 'provider';
  late final _search = TextEditingController(text: widget.initialTerm);

  List<(String, String)> get _filters => [
        ('all', t('All')),
        ('reasoning', t('Reasoning')),
        ('vision', t('Vision')),
        ('code', t('Code')),
        ('image', t('Image')),
        ('video', t('Video')),
        ('speech', t('Speech')),
        ('favourites', t('Starred')),
      ].where((f) => widget.filters.contains(f.$1)).toList();

  List<(String, String)> get _sorts => [
        ('provider', t('Provider')),
        ('price-low', t('Price: low to high')),
        ('price-high', t('Price: high to low')),
        ('name', t('Name')),
      ];

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  List<(Map<String, dynamic>, Map<String, dynamic>)> _entries(
      AppController app) {
    final models = ModelPicker.modelsOf(widget.catalog);
    final groups = (widget.catalog?['groups'] as List?)
            ?.cast<Map<String, dynamic>>() ??
        const [];
    final byKey = {for (final m in models) m['key'] as String: m};
    final flat = _sort != 'provider';
    final out = <(Map<String, dynamic>, Map<String, dynamic>)>[];
    final seen = <String>{};
    for (final group in groups) {
      final keys = (group['keys'] as List).cast<String>();
      for (final key in keys) {
        final m = byKey[key];
        if (m == null) continue;
        if (widget.chatOnly && !ModelPicker.isChat(m)) continue;
        if (!ModelPicker.matchesTerm(m, _term) ||
            !ModelPicker.matches(m, _filter, app.favouriteModels)) {
          continue;
        }
        if (flat && !seen.add(key)) continue;
        out.add((m, group));
      }
    }
    if (!flat) return out;
    final groupOf = {for (final (m, g) in out) m['key'] as String: g};
    return [
      for (final m in ModelPicker.sorted(
          out.map((e) => e.$1), _sort, widget.catalog))
        (m, groupOf[m['key']]!),
    ];
  }

  void _submit(AppController app) {
    if (_term.trim().isEmpty) return;
    for (final (m, group) in _entries(app)) {
      if (widget.unavailable.containsKey(m['key'])) continue;
      widget.onPick(m, group);
      return;
    }
  }

  Widget _tile(
      AppController app, Map<String, dynamic> m, Map<String, dynamic> group) {
    final key = m['key'] as String;
    final starred = app.favouriteModels.contains(key);
    final desc = m['description'] as String?;
    final own = widget.price;
    final rates = own != null ? null : ModelPicker.rates(m, widget.catalog);
    final blocked = widget.unavailable[key];
    final choices = widget.onPickResolution == null
        ? const <Map<String, dynamic>>[]
        : AppController.resolutionsOf(m);
    final res = choices.length > 1
        ? ModelPicker.resolutionFor(m, widget.resolutionOf?.call(m))
        : null;
    final priced = res == null ? m : ModelPicker.atResolution(m, res);
    final cost = own != null
        ? own(m)
        : ModelPicker.turnLabel(priced, widget.catalog);
    return ListTile(
      key: ValueKey('model-$key'),
      dense: true,
      enabled: blocked == null,
      selected: widget.selectedKeys.contains(key),
      isThreeLine: true,
      leading: Opacity(
        opacity: blocked == null ? 1 : 0.4,
        child: BrandTile(slug: ModelPicker.slugOf(m, group)),
      ),
      title: Text(m['label'] as String),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (blocked != null)
            Text(blocked,
                style: const TextStyle(
                    fontSize: NymType.xs, fontWeight: FontWeight.w600)),
          if (desc != null && desc.isNotEmpty)
            Text(desc, maxLines: 2, overflow: TextOverflow.ellipsis),
          if (cost.isNotEmpty)
            Text(cost,
                style: TextStyle(
                    fontSize: NymType.sm, color: Theme.of(context).lightning)),
          if (res != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  for (final r in choices)
                    ChoiceChip(
                      key: ValueKey('res-$key-${r['res']}'),
                      visualDensity: VisualDensity.compact,
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      labelPadding: const EdgeInsets.symmetric(horizontal: 4),
                      label: Text(
                          t('{res} · {credits}', {
                            'res': r['res'],
                            'credits': ModelPicker.creditsLabel(
                                ModelPicker.credits(r), ModelPicker.credits(r)),
                          }),
                          style: const TextStyle(fontSize: NymType.xs)),
                      selected: r['res'] == res,
                      onSelected: blocked != null
                          ? null
                          : (_) => widget.onPickResolution!(
                              m, group, r['res'] as String),
                    ),
                ],
              ),
            ),
          if (rates != null)
            Text(rates, style: const TextStyle(fontSize: NymType.xs)),
          if (m['edit'] == true)
            Text(
                m['needsImage'] == true
                    ? t('Edits a picture you send')
                    : t('Can also edit a picture you send'),
                style: const TextStyle(fontSize: NymType.xs)),
        ],
      ),
      trailing: own != null
          ? null
          : IconButton(
            visualDensity: VisualDensity.compact,
            iconSize: 16,
            icon: NymGlyph('star',
                size: 16,
                filled: starred,
                color: starred ? Theme.of(context).lightning : null),
            tooltip: t('Star this model'),
            onPressed: () async {
              await app.toggleFavouriteModel(key);
              if (mounted) setState(() {});
            },
          ),
      onTap: () => widget.onPick(m, group),
    );
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final flat = _sort != 'provider';
    final rows = <Widget>[];
    Map<String, dynamic>? heading;
    for (final (m, group) in _entries(app)) {
      if (!flat && !identical(group, heading)) {
        heading = group;
        rows.add(Padding(
          padding: const EdgeInsets.fromLTRB(4, 14, 4, 4),
          child: Text(
            (group['author'] as String? ?? '').toUpperCase(),
            style: const TextStyle(fontSize: NymType.xs, letterSpacing: 1),
          ),
        ));
      }
      rows.add(_tile(app, m, group));
    }

    return LayoutBuilder(
        builder: (context, box) => _layout(
            context,
            rows,
            box.maxHeight <
                ModelList.roomyHeight *
                    MediaQuery.textScalerOf(context).scale(1)));
  }

  Widget _message(String text, bool scrolls, {VoidCallback? retry}) {
    final Widget body = retry == null
        ? Text(text, textAlign: TextAlign.center)
        : Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(text, textAlign: TextAlign.center),
              const SizedBox(height: 10),
              OutlinedButton(
                key: const ValueKey('models-retry'),
                onPressed: retry,
                child: Text(t('Try again')),
              ),
            ],
          );
    return scrolls
        ? Padding(
            padding: const EdgeInsets.symmetric(vertical: 24),
            child: Center(child: body),
          )
        : Center(child: body);
  }

  Widget _body(List<Widget> rows, bool tight) {
    final trailing = tight ? widget.footer : const <Widget>[];
    final scrolls = trailing.isNotEmpty || widget.endNote.isNotEmpty;
    final Widget? note = widget.loading
        ? null
        : widget.catalog == null
            ? _message(t('The model catalog is unavailable right now.'), scrolls,
                retry: widget.onRetry)
            : rows.isEmpty
                ? _message(t('Nothing matches that.'), scrolls)
                : null;
    if (widget.loading && !scrolls) {
      return const Center(child: CircularProgressIndicator());
    }
    if (note != null && !scrolls) return note;
    return ListView(
      controller: widget.scrollController,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: [
        if (widget.loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (note != null)
          note
        else
          ...rows,
        ...widget.endNote,
        ...trailing,
      ],
    );
  }

  Widget _layout(BuildContext context, List<Widget> rows, bool tight) {
    final app = AppScope.of(context);
    final theme = Theme.of(context);
    final flat = _sort != 'provider';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _search,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  hintText: t('Search names and descriptions'),
                  suffixIcon: _term.isEmpty
                      ? null
                      : IconButton(
                          icon: const NymGlyph('close', size: 18),
                          tooltip: t('Clear search'),
                          onPressed: () => setState(() {
                            _search.clear();
                            _term = '';
                          }),
                        ),
                ),
                onChanged: (v) => setState(() => _term = v),
                onSubmitted: (_) => _submit(app),
              ),
            ),
            if (widget.price == null) ...[
              const SizedBox(width: 6),
              PopupMenuButton<String>(
                tooltip: t('Sort'),
                initialValue: _sort,
                onSelected: (v) => setState(() => _sort = v),
                itemBuilder: (_) => [
                  for (final (key, label) in _sorts)
                    CheckedPopupMenuItem(
                      value: key,
                      checked: _sort == key,
                      child: Text(label),
                    ),
                ],
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      NymGlyph('terse',
                          size: 18,
                          color: flat ? theme.colorScheme.primary : null),
                      const SizedBox(width: 4),
                      Text(t('Sort'),
                          style: TextStyle(
                              fontSize: NymType.md,
                              color: flat ? theme.colorScheme.primary : null)),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
        SizedBox(height: _filters.isEmpty ? 8 : 1),
        if (_filters.isNotEmpty) ...[
          SizedBox(
            height: math.max(48, 18 + 20 * MediaQuery.textScalerOf(context).scale(1)),
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (final (key, label) in _filters)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(label),
                      selected: _filter == key,
                      onSelected: (_) => setState(() => _filter = key),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 1),
        ],
        Expanded(child: _body(rows, tight)),
        if (!tight) ...widget.footer,
      ],
    );
  }
}

/// Built from the worker's live catalog.
class _ModelsSheet extends StatefulWidget {
  const _ModelsSheet({required this.initialFilter});

  final String initialFilter;

  @override
  State<_ModelsSheet> createState() => _ModelsSheetState();
}

class _ModelsSheetState extends State<_ModelsSheet> {
  Map<String, dynamic>? _catalog;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final catalog = await AppScope.read(context).api.models();
    if (mounted) {
      final app = AppScope.read(context);
      app.notePricing(catalog);
      if (catalog?['models'] is List) app.mentionCatalog ??= catalog;
    }
    if (!mounted) return;
    setState(() {
      _catalog = catalog;
      _loading = false;
    });
  }

  void _retry() {
    setState(() => _loading = true);
    _load();
  }

  Future<void> _pick(AppController app, Map<String, dynamic> m,
      Map<String, dynamic> group, {String? resolution}) async {
    final credits = ModelPicker.credits(m);
    final key = m['key'] as String;
    final command = m['command'] as String?;
    final slug = ModelPicker.slugOf(m, group);
    final standing = command != null ? app.activeMediaModel : app.activeModel;
    final pinned = resolution == null &&
        standing != null &&
        standing['key'] == key;
    final messenger = ScaffoldMessenger.of(context);
    if (command != null) {
      final media = pinned
          ? null
          : AppController.mediaFor(m,
              slug: slug, catalog: _catalog, resolution: resolution);
      await app.setMediaModel(media);
      final name = media == null ? '' : AppController.mediaLabel(media);
      final held = media == null || app.activeMediaModel?['key'] == media['key'];
      if (held) {
        messenger.showSnackBar(SnackBar(
          content: UiText(pinned
              ? t('Back to answering in words.')
              : switch (m['kind']) {
                  'video' => t('{name} pinned. Every message now makes a video.',
                      {'name': name}),
                  'speech' => t('{name} pinned. Every message now comes back as a voice clip.',
                      {'name': name}),
                  _ => t('{name} pinned. Every message now makes a picture.',
                      {'name': name}),
                }),
        ));
      }
      if (mounted) Navigator.pop(context);
      return;
    }
    await app.setProModel({
      'key': key,
      'label': m['label'],
      'credits': credits,
      'slug': slug,
    });
    if (mounted) Navigator.pop(context);
  }

  Future<void> _useStandard(AppController app) async {
    await app.dropProMedia();
    await app.setProModel(null);
    if (mounted) Navigator.pop(context);
  }

  static const double _balanceFrom = 360;
  static const double _standardFrom = 480;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final pinned = {
      for (final m in [app.activeModel, app.activeMediaModel])
        if (m?['key'] is String) m!['key'] as String,
    };

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: desktopLayout(context) ? 0.95 : 0.75,
      maxChildSize: 0.95,
      builder: (context, controller) => LayoutBuilder(
        builder: (context, box) {
          final standardFirst = MediaQuery.sizeOf(context).width < 600 &&
              box.maxHeight >=
                  _standardFrom * MediaQuery.textScalerOf(context).scale(1);
          return Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('Nymbot Pro model'),
                  style: Theme.of(context).textTheme.titleMedium),
              if (box.maxHeight >=
                  _balanceFrom *
                      MediaQuery.textScalerOf(context).scale(1)) ...[
                const SizedBox(height: 6),
                Row(
                  key: const ValueKey('models-pro-balance'),
                  children: [
                    NymGlyph('bolt', size: 14, color: Theme.of(context).lightning),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        t('Pro balance: {n} credits', {'n': creditFigure(app.proBalance)}),
                        style: const TextStyle(fontSize: NymType.md),
                      ),
                    ),
                    if (!creditPurchasesDisabled)
                      TextButton(
                        key: const ValueKey('models-add-pro'),
                        onPressed: () => showCreditsSheet(context, tier: 'pro'),
                        child: Text(t('Add')),
                      ),
                  ],
                ),
                const SizedBox(height: 6),
              ] else
                const SizedBox(height: 10),
              if (standardFirst) ...[
                _StandardRow(
                  selected: !AppController.mediaNeedsPro(app.activeMediaModel) &&
                      app.activeModel == null,
                  onTap: () => unawaited(_useStandard(app)),
                ),
                const SizedBox(height: 10),
              ],
              Expanded(
                child: ModelList(
                  catalog: _catalog,
                  loading: _loading,
                  initialTerm: widget.initialFilter,
                  selectedKeys: pinned,
                  scrollController: controller,
                  onPick: (m, group) => _pick(app, m, group),
                  resolutionOf: (m) => app.activeMediaModel?['key'] == m['key']
                      ? app.activeMediaModel!['resolution'] as String?
                      : null,
                  onPickResolution: (m, group, res) =>
                      _pick(app, m, group, resolution: res),
                  onRetry: _retry,
                  endNote: [
                    const SizedBox(height: 8),
                    Text(
                      creditPurchasesDisabled
                          ? t('An estimate for one reply: the low end is a '
                              'short answer, the high end a long one. Whatever the model '
                              'has to read pushes it up — web results, repository files, '
                              'attachments, and a long chat behind you — and a task that '
                              'takes several passes costs more again. Credits are spent on '
                              'the tokens actually used, never a flat price per message.')
                          : t('An estimate for one reply at these rates: the low end is a '
                              'short answer, the high end a long one. Whatever the model '
                              'has to read pushes it up — web results, repository files, '
                              'attachments, and a long chat behind you — and a task that '
                              'takes several passes costs more again. You pay for the '
                              'tokens actually used, never a flat price per message.'),
                      style: TextStyle(
                          fontSize: NymType.xs, color: Theme.of(context).hintColor),
                    ),
                  ],
                  footer: standardFirst ? const [] : [
                    const SizedBox(height: 8),
                    OutlinedButton(
                      key: const ValueKey('models-use-standard'),
                      onPressed: () => unawaited(_useStandard(app)),
                      child: Text(t('Use Standard (Nymbot picks the model)')),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
        },
      ),
    );
  }
}

class _StandardRow extends StatelessWidget {
  const _StandardRow({required this.selected, required this.onTap});

  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? theme.nym.bubbleSelf : Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(NymRadius.lg),
          side: BorderSide(
              color: selected ? theme.colorScheme.primary : theme.dividerColor),
        ),
        child: InkWell(
          key: const ValueKey('models-use-standard'),
          borderRadius: BorderRadius.circular(NymRadius.lg),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t('Standard'),
                    style: const TextStyle(
                        fontSize: NymType.md, fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(
                  t('Everyday answers. Nymbot picks a fast model for each question.'),
                  style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
