import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../app.dart';
import '../models/workspace.dart';
import '../services/chat_engine.dart';
import '../state/app_controller.dart';
import '../core/theme/theme.dart';
import 'desktop_layout.dart';
import 'duo_rail.dart';
import 'purchase_policy.dart';
import 'brand_tile.dart';
import 'i18n/i18n.dart';
import 'sheets/anon_sheet.dart';
import 'sheets/sheet.dart';
import 'sheets/artifacts_sheet.dart';
import 'sheets/bots_sheet.dart';
import 'sheets/compare_sheet.dart';
import 'sheets/credits_sheet.dart';
import 'sheets/models_sheet.dart';
import 'sheets/personas_sheet.dart';
import 'sheets/skills_sheet.dart';
import '../services/skills.dart';
import 'sheets/connectors_sheet.dart';
import 'sheets/repos_sheet.dart';
import 'sheets/schedules_sheet.dart';
import 'sheets/team_sheet.dart';
import 'sheets/workspaces_sheet.dart';
import 'nym_glyph.dart';
import 'research_view.dart';
import 'site_check_sheet.dart';

class NymbotToolbar extends StatelessWidget {
  const NymbotToolbar({super.key});

  static const double scrollBelow = 340;
  static const double compactBelow = 600;
  static const double wordFrom = 380;
  static const double wordFromNamed = 420;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, toolbarPick);
    final theme = Theme.of(context);
    final set = _chipSet(context);
    final pro = set.pro;
    final accent = set.accent;
    // Active chips sort to the front, followed by a divider.
    final on = set.on;
    final off = set.off;

    Widget spaced(List<Widget> children) {
      final out = <Widget>[];
      for (final child in children) {
        if (out.isNotEmpty) out.add(const SizedBox(width: 6));
        out.add(child);
      }
      return Row(children: out);
    }

    final chipRow = [
      for (final c in on) c.build(context),
      if (on.isNotEmpty && off.isNotEmpty)
        Container(
          width: 1,
          height: 20,
          color: theme.dividerColor,
        ),
      for (final c in off) c.build(context),
    ];
    final face = balanceFace(app);
    final balance = Tooltip(
      message: face.tip,
      excludeFromSemantics: true,
      child: Semantics(
        label: face.tip,
        button: true,
        excludeSemantics: true,
        onTap: () => showCreditsSheet(context),
        child: _Chip(
          key: const ValueKey('balance-chip'),
          glyph: app.spendingAnon ? 'anon' : 'bolt',
          label: face.label,
          active: false,
          color: app.spendingAnon ? theme.colorScheme.secondary : theme.lightning,
          onTap: () => showCreditsSheet(context),
        ),
      ),
    );
    final large = MediaQuery.textScalerOf(context).scale(1) > 1.15;
    if (paneWidth(context) < compactBelow) {
      final named = app.activeModel != null || app.activeMediaModel != null;
      final pick = _TierPick(
        key: const ValueKey('tier-pick'),
        pro: pro,
        accent: accent,
        model: set.all.firstWhere((c) => c.glyph == 'auto-routed'),
        named: named,
      );
      final menu = _ChipMenuButton(
        key: const ValueKey('chip-menu'),
        on: on,
        off: off,
        worded: paneWidth(context) >= (named ? wordFromNamed : wordFrom),
      );
      return Container(
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: theme.dividerColor)),
        ),
        padding: large ? null : const EdgeInsets.symmetric(horizontal: 10),
        child: large
            ? EdgeFade(
                child: SingleChildScrollView(
                  key: const ValueKey('toolbar-scroll'),
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  child: spaced([pick, menu, balance]),
                ),
              )
            : Row(
                children: [
                  Expanded(
                    child: Row(
                      children: [
                        Flexible(child: pick),
                        const SizedBox(width: 6),
                        menu,
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  balance,
                ],
              ),
      );
    }
    if (large ||
        paneWidth(context) < scrollBelow) {
      return Container(
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: theme.dividerColor)),
        ),
        child: EdgeFade(
          child: SingleChildScrollView(
            key: const ValueKey('toolbar-scroll'),
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: spaced([
              _TierSwitch(key: const ValueKey('tier-switch'), pro: pro, accent: accent),
              _ChipMenuButton(key: const ValueKey('chip-menu'), on: on, off: off),
              ...chipRow,
              balance,
            ]),
          ),
        ),
      );
    }

    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: theme.dividerColor)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10),
      // Only the chips scroll, so the buy button can never be pushed out of reach.
      child: SizedBox(
        height: 48,
        child: CustomMultiChildLayout(
          delegate: _ToolbarLayout(Directionality.of(context)),
          children: [
            LayoutId(
              id: _ToolbarSlot.lead,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _TierSwitch(key: const ValueKey('tier-switch'), pro: pro, accent: accent),
                    const SizedBox(width: 6),
                    _ChipMenuButton(key: const ValueKey('chip-menu'), on: on, off: off),
                  ],
                ),
              ),
            ),
            LayoutId(
              id: _ToolbarSlot.chips,
              child: EdgeFade(
                child: SingleChildScrollView(
                  key: const ValueKey('toolbar-chips'),
                  scrollDirection: Axis.horizontal,
                  child: spaced(chipRow),
                ),
              ),
            ),
            LayoutId(id: _ToolbarSlot.balance, child: balance),
          ],
        ),
      ),
    );
  }
}

class EdgeFade extends StatefulWidget {
  const EdgeFade({super.key, required this.child});

  final Widget child;

  static const double extent = 24;

  @override
  State<EdgeFade> createState() => EdgeFadeState();
}

class EdgeFadeState extends State<EdgeFade> {
  final _inner = GlobalKey();
  bool left = false;
  bool right = false;

  bool _note(ScrollMetrics m) {
    if (m.axis != Axis.horizontal) return false;
    final before = m.extentBefore > 1;
    final after = m.extentAfter > 1;
    final reversed = m.axisDirection == AxisDirection.left;
    final nextLeft = reversed ? after : before;
    final nextRight = reversed ? before : after;
    if (nextLeft == left && nextRight == right) return false;
    void apply() {
      if (!mounted) return;
      setState(() {
        left = nextLeft;
        right = nextRight;
      });
    }

    if (SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks) {
      SchedulerBinding.instance.addPostFrameCallback((_) => apply());
    } else {
      apply();
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final listening = NotificationListener<ScrollMetricsNotification>(
      key: _inner,
      onNotification: (n) => n.depth == 0 && _note(n.metrics),
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) => n.depth == 0 && _note(n.metrics),
        child: widget.child,
      ),
    );
    if (!left && !right) return listening;
    return ShaderMask(
      blendMode: BlendMode.dstIn,
      shaderCallback: (rect) {
        final edge = rect.width <= 0
            ? 0.0
            : (EdgeFade.extent / rect.width).clamp(0.0, 0.5);
        return LinearGradient(
          colors: [
            left ? const Color(0x00FFFFFF) : const Color(0xFFFFFFFF),
            const Color(0xFFFFFFFF),
            const Color(0xFFFFFFFF),
            right ? const Color(0x00FFFFFF) : const Color(0xFFFFFFFF),
          ],
          stops: [0, edge, 1 - edge, 1],
        ).createShader(rect);
      },
      child: listening,
    );
  }
}

enum _ToolbarSlot { lead, chips, balance }

class _ToolbarLayout extends MultiChildLayoutDelegate {
  _ToolbarLayout(this.direction);

  final TextDirection direction;

  static const double _gap = 6;

  @override
  void performLayout(Size size) {
    final balance = layoutChild(_ToolbarSlot.balance, BoxConstraints.loose(size));
    final lead = layoutChild(
      _ToolbarSlot.lead,
      BoxConstraints.loose(Size(
        (size.width - balance.width - _gap).clamp(0.0, size.width),
        size.height,
      )),
    );
    final room = (size.width - lead.width - balance.width - 2 * _gap).clamp(0.0, size.width);
    final chips = layoutChild(
      _ToolbarSlot.chips,
      BoxConstraints(minWidth: room, maxWidth: room, maxHeight: size.height),
    );
    void place(_ToolbarSlot slot, Size child, double start) {
      final x = direction == TextDirection.rtl ? size.width - start - child.width : start;
      positionChild(slot, Offset(x, (size.height - child.height) / 2));
    }

    place(_ToolbarSlot.lead, lead, 0);
    place(_ToolbarSlot.chips, chips, lead.width + _gap);
    place(_ToolbarSlot.balance, balance, size.width - balance.width);
  }

  @override
  bool shouldRelayout(_ToolbarLayout oldDelegate) => oldDelegate.direction != direction;
}

({bool pro, Color accent, List<_ChipSpec> all, List<_ChipSpec> on, List<_ChipSpec> off})
    _chipSet(BuildContext context) {
  final app = AppScope.read(context);
  final theme = Theme.of(context);
  final model = app.activeModel;
  final media = app.activeMediaModel;
  final pro = model != null || AppController.mediaNeedsPro(media);
  final shown = media ?? model;
  final accent = pro ? theme.colorScheme.secondary : theme.colorScheme.primary;
  final repos = app.activeRepos;
  final persona = app.activePersona;
  final hasSystem = (app.current?.systemPrompt ?? '').trim().isNotEmpty;
  final locked = app.freeOnly;

  final chips = <_ChipSpec>[
    _ChipSpec(
      glyph: 'auto-routed',
      paidOnly: true,
      label: shown == null
          ? t('Auto-routed')
          : media != null
              ? AppController.mediaLabel(media)
              : shown['label'] as String,
      active: shown != null,
      brand: shown == null ? null : shown['slug'] as String?,
      onTap: () => showModelsSheet(context),
    ),
    _ChipSpec(
      glyph: 'git',
      paidOnly: true,
      label: repos.isEmpty
          ? t('Git')
          : repos.length == 1
              ? repos.first.display
              : t('{n} repos', {'n': repos.length}),
      active: repos.isNotEmpty,
      onTap: () => showReposSheet(context),
    ),
    if (app.current?.archive != null)
      _ChipSpec(
        glyph: 'archive',
        paidOnly: true,
        label: app.current!.archive!['name'] ?? '',
        active: true,
        onTap: () => _clearArchive(context, app),
      ),
    _ChipSpec(
      glyph: 'web',
      paidOnly: true,
      label: t('Web'),
      active: app.settings.webSearch,
      onTap: () => app.setWebSearch(!app.settings.webSearch),
    ),
    _ChipSpec(
      glyph: 'anon',
      paidOnly: true,
      label: t('Anon'),
      active: app.current?.anon ?? false,
      onTap: () => _anonChip(context, app),
    ),
    if (app.runnerAvailable && repos.isNotEmpty)
      _ChipSpec(
        glyph: 'server-runs',
        paidOnly: true,
        label: t('Server runs'),
        active: app.current?.serverRuns == true,
        onTap: () => _toggleServerRuns(context, app),
      ),
    if (app.siteCheckAvailable)
      _ChipSpec(
        glyph: 'site-check',
        paidOnly: true,
        label: t('Site checker'),
        active: false,
        onTap: () => showSiteCheckSheet(context),
      ),
    _ChipSpec(
      glyph: 'connectors',
      paidOnly: true,
      label: app.activeConnectors.isEmpty
          ? t('Connectors')
          : app.activeConnectors.length == 1
              ? app.activeConnectors.first.name
              : t('{n} connectors', {'n': app.activeConnectors.length}),
      active: app.activeConnectors.isNotEmpty,
      onTap: () => showConnectorsSheet(context),
    ),
    _ChipSpec(
      glyph: 'persona',
      label: persona != null
          ? persona.name
          : hasSystem
              ? t('Custom')
              : t('Persona'),
      active: persona != null || hasSystem,
      onTap: () => showPersonasSheet(context),
    ),
    _ChipSpec(
      glyph: 'skills',
      label: app.skillOf(app.current) != null ? Skills.label(app.skillOf(app.current)!) : t('Skills'),
      active: app.skillOf(app.current) != null,
      onTap: () async {
        final picked = await showSkillsSheet(context);
        if (picked != null) app.queueInput(picked);
      },
    ),
    _ChipSpec(
      glyph: 'scheduled',
      label: app.schedules.where((s) => s.enabled).isEmpty
          ? t('Scheduled')
          : t('{n} scheduled',
              {'n': app.schedules.where((s) => s.enabled).length}),
      active: app.schedules.any((s) => s.enabled),
      onTap: () => showSchedulesSheet(context),
    ),
    _ChipSpec(
      glyph: 'ghost',
      label: t('Ghost'),
      active: app.current?.ephemeral == true,
      onTap: () => _confirmGhost(context, app),
    ),
    _ChipSpec(
      glyph: 'bot',
      label: app.activeBot?.name ?? t('Bot'),
      active: app.activeBot != null,
      onTap: () => showBotsSheet(context),
    ),
    _ChipSpec(
      glyph: 'workspace',
      label: app.activeWorkspace?.name ?? t('Workspace'),
      active: app.activeWorkspace != null,
      onTap: () => showWorkspacesSheet(context),
    ),
    _ChipSpec(
      glyph: 'compare',
      paidOnly: true,
      label: t('Compare'),
      active: false,
      onTap: () => showCompareSheet(context),
    ),
    if (app.artifacts.isNotEmpty)
      _ChipSpec(
        glyph: 'artifacts',
        label: app.artifacts.length == 1
            ? t('1 artifact')
            : t('{n} artifacts', {'n': app.artifacts.length}),
        active: true,
        onTap: () => showArtifactsSheet(context),
      ),
    if (pro && repos.isEmpty)
      _ChipSpec(
        glyph: 'effort',
        paidOnly: true,
        label: switch (ChatEngine.effortOf(app.current)) {
          'careful' => t('Careful'),
          'deep' => t('Deep'),
          _ => t('Effort'),
        },
        active: ChatEngine.effortOf(app.current) != 'normal',
        onTap: () => _cycleEffort(context, app),
      ),
    _ChipSpec(
      glyph: 'research',
      paidOnly: true,
      label: t('Research'),
      active: app.researchNext,
      onTap: () => toggleResearchChip(context, app),
    ),
    if (app.teamAvailable)
      _ChipSpec(
        glyph: 'team',
        paidOnly: true,
        label: app.teamSetting == null
            ? t('Team')
            : t('Team of {n}', {'n': app.teamSetting!.workers}),
        active: app.teamSetting != null,
        onTap: () => showTeamSheet(context),
      ),
  ].map((c) => c.paidOnly && locked ? c.locked(context) : c).toList();

  final on = chips.where((c) => c.active).toList();
  final off = chips.where((c) => !c.active).toList();
  return (pro: pro, accent: accent, all: chips, on: on, off: off);
}

Future<void> _pickTier(BuildContext context, AppController app, bool isPro) async {
  if (isPro && app.freeOnly) {
    await offerCredits(context);
  } else if (isPro) {
    await showModelsSheet(context);
  } else {
    await app.dropProMedia();
    await app.setProModel(null);
  }
}

List<Widget> nymbotRailChips(BuildContext context) {
  final app = AppScope.of(context);
  final set = _chipSet(context);
  final byGlyph = {for (final c in set.all) c.glyph: c};
  Widget icon(_ChipSpec c) => c.brand != null
      ? BrandTile(slug: c.brand!, size: 22)
      : NymGlyph(c.glyph, size: 20);
  Widget toggle(String glyph) {
    final c = byGlyph[glyph]!;
    return DuoRailButton(
      key: ValueKey('duo-$glyph'),
      icon: icon(c),
      label: c.label,
      toggled: c.active,
      dimmed: c.dimmed,
      onTap: c.onTap,
    );
  }

  final model = byGlyph['auto-routed']!;
  final standard = t('Standard');
  final proLabel = t('Pro');
  return [
    DuoRailButton(
      key: const ValueKey('duo-tier'),
      icon: _TierGlyph(pro: set.pro, accent: set.accent, standard: standard, proLabel: proLabel),
      label: set.pro ? proLabel : standard,
      semanticsLabel: '$standard / $proLabel',
      toggled: set.pro,
      onTap: () => _pickTier(context, app, !set.pro),
    ),
    DuoRailButton(
      key: const ValueKey('duo-chips'),
      icon: const NymGlyph('menu', size: 20),
      label: t('All settings for this chat'),
      badge: set.on.isEmpty ? null : '${set.on.length}',
      onTap: () => _showChipMenu(context, set.on, set.off),
    ),
    DuoRailButton(
      key: const ValueKey('duo-model'),
      icon: icon(model),
      label: model.label,
      semanticsLabel: t('Model: {name}', {'name': model.label}),
      dimmed: model.dimmed,
      onTap: model.onTap,
    ),
    toggle('web'),
    toggle('git'),
    toggle('scheduled'),
  ];
}

Widget nymbotRailBalance(BuildContext context, {bool account = false}) {
  final app = AppScope.of(context);
  final theme = Theme.of(context);
  final free = !app.proTier &&
      app.freeLeft != null &&
      (app.freeOnly || (!app.spendingAnon && (app.standardBalance ?? 0) == 0));
  final balance = account ? app.standardBalance : app.shownBalance;
  final String caption;
  final String label;
  if (account && app.standardBalance != null) {
    caption = shortCredit(app.standardBalance);
    label = t('{standard} Standard · {pro} Pro', {
      'standard': creditFigure(app.standardBalance),
      'pro': creditFigure(app.proBalance),
    });
  } else if (!account && free) {
    caption = shortCredit(app.freeLeft);
    label = balanceFace(app).tip;
  } else if (balance == null) {
    caption = '…';
    label = creditPurchasesDisabled ? t('Credits') : t('Buy');
  } else {
    caption = shortCredit(balance);
    label = balanceFace(app).tip;
  }
  final anon = !account && app.spendingAnon;
  return DuoRailButton(
    key: ValueKey(account ? 'duo-account-balance' : 'duo-balance'),
    icon: NymGlyph(anon ? 'anon' : 'bolt',
        size: 20,
        color: anon ? theme.colorScheme.secondary : theme.lightning),
    label: label,
    caption: caption,
    onTap: () => showCreditsSheet(context),
  );
}

class _TierGlyph extends StatelessWidget {
  const _TierGlyph({
    required this.pro,
    required this.accent,
    required this.standard,
    required this.proLabel,
  });

  final bool pro;
  final Color accent;
  final String standard;
  final String proLabel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    Widget side(String label, bool active) => Container(
          width: 26,
          height: 15,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? accent : Colors.transparent,
            borderRadius: BorderRadius.circular(NymRadius.sm),
          ),
          child: Text(
            String.fromCharCode(label.runes.first),
            style: TextStyle(
              fontSize: NymType.xxs,
              height: 1,
              fontWeight: active ? FontWeight.bold : FontWeight.normal,
              color: active
                  ? theme.scaffoldBackgroundColor
                  : theme.textTheme.bodySmall?.color,
            ),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        border: Border.all(color: theme.dividerColor),
        borderRadius: BorderRadius.circular(NymRadius.md),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [side(standard, !pro), side(proLabel, pro)],
      ),
    );
  }
}

class _ChipMenuButton extends StatelessWidget {
  const _ChipMenuButton(
      {super.key, required this.on, required this.off, this.worded = false});

  final List<_ChipSpec> on;
  final List<_ChipSpec> off;
  final bool worded;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Tooltip(
      message: t('All settings for this chat'),
      child: InkWell(
        borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
        onTap: () => _showChipMenu(context, on, off),
        child: _TapHeight(
          child: Container(
            height: 28,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              border: Border.all(color: theme.dividerColor),
              borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const NymGlyph('menu', size: 14),
                if (worded) ...[
                  const SizedBox(width: 5),
                  Text(t('This chat'),
                      style: TextStyle(
                          fontSize: NymType.sm,
                          color: theme.textTheme.bodySmall?.color)),
                ],
                if (on.isNotEmpty) ...[
                  const SizedBox(width: 4),
                  Text('${on.length}',
                      style: TextStyle(
                          fontSize: NymType.xs, color: theme.colorScheme.primary)),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

Future<void> _showChipMenu(
    BuildContext context, List<_ChipSpec> on, List<_ChipSpec> off) {
  return showNymSheet<void>(context, (sheetContext) {
    final theme = Theme.of(sheetContext);

    Widget row(_ChipSpec spec) => ListTile(
          dense: true,
          visualDensity: VisualDensity.compact,
          leading: spec.brand != null
              ? BrandTile(slug: spec.brand!, size: 18)
              : NymGlyph(spec.glyph,
                  size: 18,
                  color: spec.active ? theme.colorScheme.primary : null),
          title: Text(spec.label, style: const TextStyle(fontSize: NymType.md)),
          trailing: spec.active
              ? NymGlyph('check', size: 16, color: theme.colorScheme.primary)
              : null,
          onTap: () {
            Navigator.pop(sheetContext);
            spec.onTap();
          },
        );

    Widget heading(String text) => Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Text(text,
              style: TextStyle(
                  fontSize: NymType.xs,
                  letterSpacing: 0.4,
                  color: theme.hintColor)),
        );

    return SafeArea(
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (on.isNotEmpty) ...[
              heading(t('On for this chat')),
              for (final spec in on) row(spec),
              const Divider(height: 1),
            ],
            heading(on.isEmpty ? t('This chat') : t('Also available')),
            for (final spec in off) row(spec),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  });
}

/// Described rather than built, so active chips can be sorted first.
class _ChipSpec {
  const _ChipSpec({
    required this.glyph,
    required this.label,
    required this.active,
    required this.onTap,
    this.brand,
    this.paidOnly = false,
    this.dimmed = false,
  });

  final String glyph;
  final String label;
  final bool active;
  final VoidCallback onTap;
  final String? brand;
  final bool paidOnly;
  final bool dimmed;

  _ChipSpec locked(BuildContext context) => _ChipSpec(
        glyph: glyph,
        label: label,
        active: false,
        onTap: () => offerCredits(context, anon: glyph == 'anon'),
        brand: brand,
        paidOnly: paidOnly,
        dimmed: true,
      );

  Widget build(BuildContext context) => _Chip(
      key: ValueKey('chip-$glyph'),
      glyph: glyph,
      label: label,
      active: active,
      onTap: onTap,
      brand: brand,
      dimmed: dimmed);
}

({String label, String tip}) balanceFace(AppController app) {
  final free = !app.proTier &&
      app.freeLeft != null &&
      (app.freeOnly || (!app.spendingAnon && (app.standardBalance ?? 0) == 0));
  if (free) {
    final n = figure(app.freeLeft);
    return (label: t('{n} free', {'n': n}), tip: t('Free replies left today: {n}.', {'n': n}));
  }
  final value = app.shownBalance;
  if (value == null) {
    final word = creditPurchasesDisabled ? t('Credits') : t('Buy');
    return (label: word, tip: t('Credits'));
  }
  final n = creditFigure(value);
  return app.proTier
      ? (label: t('{n} Pro', {'n': n}), tip: t('Pro credits: {n}. Tap to see or add credits.', {'n': n}))
      : (label: t('{n} Std', {'n': n}), tip: t('Standard credits: {n}. Tap to see or add credits.', {'n': n}));
}

Future<void> offerCredits(BuildContext context, {bool anon = false}) async {
  final messenger = ScaffoldMessenger.of(context);
  messenger
    ..clearSnackBars()
    ..showSnackBar(SnackBar(
      duration: const Duration(seconds: 6),
      content: UiText(t('That needs credits. Free replies run one small model, '
          'without web search, tools or anonymous mode.')),
      action: creditPurchasesDisabled
          ? null
          : SnackBarAction(
              label: t('Get credits'),
              onPressed: () => showCreditsSheet(context, toAnon: anon),
            ),
    ));
}

const _paidCommands = {
  'web', 'model', 'compare', 'anon', 'git', 'repo', 'effort', 'research',
  'image', 'video', 'speak', 'review',
};

bool paidOnlyCommand(String cmd, String arg) =>
    _paidCommands.contains(cmd) &&
    !RegExp(r'^(off|disconnect|normal)$', caseSensitive: false).hasMatch(arg);

Future<void> _clearArchive(BuildContext context, AppController app) async {
  final name = app.current?.archive?['name'] ?? '';
  final go = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(t('Stop using {name}?', {'name': name})),
      content: Text(t('Nymbot will no longer read or edit this project in this chat. Attach the zip again to bring it back.')),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(t('Cancel'))),
        TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(t('Stop using it'))),
      ],
    ),
  );
  if (go == true) await app.clearArchive();
}

Future<void> _toggleServerRuns(BuildContext context, AppController app) async {
  final messenger = ScaffoldMessenger.of(context);
  await app.toggleServerRuns();
  messenger
    ..clearSnackBars()
    ..showSnackBar(SnackBar(
      duration: const Duration(seconds: 4),
      content: Text(app.current?.serverRuns == true
          ? t('Server runs on: repo replies can ask to run a command on a Nymbot server. Each run asks you first and shows the most it can cost.')
          : t('Server runs off.')),
    ));
}

/// Each step is another billed model call, so its cost is stated up front.
Future<void> _cycleEffort(BuildContext context, AppController app) async {
  final messenger = ScaffoldMessenger.of(context);
  final next = await app.cycleEffort();
  messenger
    ..clearSnackBars()
    ..showSnackBar(SnackBar(
      duration: const Duration(seconds: 4),
      content: Text(switch (next) {
        'careful' => t('Careful: it plans before it answers. Two passes, so '
            'about twice the credits.'),
        'deep' => t('Deep: it plans, answers, then checks its answer. Three '
            'passes, so about three times the credits.'),
        _ => t('Normal effort: one pass.'),
      }),
    ));
}

Future<void> _anonChip(BuildContext context, AppController app) async {
  final conv = app.current;
  if (conv == null) return;
  if (app.canFlipAnon) {
    final messenger = ScaffoldMessenger.of(context);
    await app.setChatAnon(!conv.anon);
    messenger
      ..clearSnackBars()
      ..showSnackBar(SnackBar(
        duration: const Duration(seconds: 4),
        content: Text(conv.anon
            ? t('This chat travels under a throwaway key.')
            : t('This chat uses your own key.')),
      ));
    return;
  }
  await showAnonSheet(context);
}

/// Confirmed rather than toggled, since it is a promise about what is kept.
Future<void> _confirmGhost(BuildContext context, AppController app) async {
  final conv = app.current;
  if (conv == null) return;
  if (conv.ephemeral) {
    await app.setEphemeral(false);
    return;
  }
  final go = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(t('Make this a ghost chat?')),
      content: Text(t('Nothing it says will be written to this device, and no '
          'archive copy will be published. It is gone when you close the app.')),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(t('Cancel'))),
        FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(t('Make it a ghost'))),
      ],
    ),
  );
  if (go == true) await app.setEphemeral(true);
}

bool repoBarCompact(BuildContext context) => MediaQuery.sizeOf(context).width < 600;

Future<void> removeRepoHere(BuildContext context, AppController app, GitRepo repo) async {
  final messenger = ScaffoldMessenger.of(context);
  await app.toggleRepoHere(repo.id);
  messenger
    ..clearSnackBars()
    ..showSnackBar(SnackBar(
      duration: const Duration(seconds: 8),
      content: Text(t('{repo} is no longer in scope for this chat.',
          {'repo': repo.repo})),
      action: SnackBarAction(
        label: t('Undo'),
        onPressed: () {
          if (!(app.current?.repoIds ?? const []).contains(repo.id)) {
            app.toggleRepoHere(repo.id);
          }
        },
      ),
    ));
}

Future<void> repoMenu(BuildContext context, AppController app, GitRepo repo) async {
  final choice = await showNymSheet<String>(
    context,
    (sheet) => SafeArea(
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: Text(repo.repo, overflow: TextOverflow.ellipsis),
              subtitle: repo.branch.isEmpty ? null : Text(repo.branch),
            ),
            ListTile(
              leading: const NymGlyph('pencil', size: 20),
              title: Text(repo.allowWrites
                  ? t('Stop letting Nymbot write here')
                  : t('Let Nymbot write here')),
              onTap: () => Navigator.pop(sheet, 'writes'),
            ),
            ListTile(
              leading: const NymGlyph('settings', size: 20),
              title: Text(t('Repository settings')),
              onTap: () => Navigator.pop(sheet, 'settings'),
            ),
            ListTile(
              leading: const NymGlyph('close', size: 20),
              title: Text(t('Remove from this chat')),
              onTap: () => Navigator.pop(sheet, 'remove'),
            ),
          ],
        ),
      ),
    ),
  );
  if (!context.mounted) return;
  switch (choice) {
    case 'writes':
      repo.allowWrites = !repo.allowWrites;
      await app.saveRepo(repo, useHere: false);
    case 'settings':
      await showReposSheet(context);
    case 'remove':
      await removeRepoHere(context, app, repo);
  }
}

class ContextBar extends StatelessWidget {
  const ContextBar({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, toolbarPick);
    final theme = Theme.of(context);
    final repos = repoBarCompact(context) ? const <GitRepo>[] : app.activeRepos;
    final persona = app.activePersona;
    final hasSystem = (app.current?.systemPrompt ?? '').trim().isNotEmpty;

    if (repos.isEmpty && !(hasSystem && persona != null)) {
      return const SizedBox.shrink();
    }

    Widget face(String label, Color colour, {String? badge}) => Container(
          padding: const EdgeInsets.fromLTRB(8, 2, 8, 2),
          decoration: BoxDecoration(
            border: Border.all(color: colour.withValues(alpha: 0.45)),
            borderRadius: BorderRadius.circular(NymRadius.pill),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Text(label,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: NymType.xs, color: colour)),
              ),
              if (badge != null) ...[
                const SizedBox(width: 3),
                NymGlyph(badge, size: 11, color: colour.withValues(alpha: 0.75)),
              ],
            ],
          ),
        );

    Future<void> remove(GitRepo repo) => removeRepoHere(context, app, repo);

    Future<void> menu(GitRepo repo) => repoMenu(context, app, repo);

    Widget repoChip(GitRepo r) => Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(
              child: Semantics(
                button: true,
                label: t('Options for {repo}', {'repo': r.repo}),
                excludeSemantics: true,
                child: InkWell(
                  key: ValueKey('repo-chip-${r.id}'),
                  borderRadius: BorderRadius.circular(NymRadius.pill),
                  onTap: () => menu(r),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 48),
                    child: Center(
                      widthFactor: 1,
                      child: face(
                        '${r.display}${r.branch.isEmpty ? '' : '@${r.branch}'}',
                        Theme.of(context).lightning,
                        badge: r.allowWrites ? 'pencil' : null,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            IconButton(
              key: ValueKey('repo-remove-${r.id}'),
              icon: NymGlyph('close',
                  size: 14,
                  color: Theme.of(context).lightning.withValues(alpha: 0.8)),
              tooltip: t('Remove {repo} from this chat', {'repo': r.repo}),
              constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
              padding: EdgeInsets.zero,
              onPressed: () => remove(r),
            ),
          ],
        );

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: theme.dividerColor)),
      ),
      child: Wrap(
        spacing: 2,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          for (final r in repos) repoChip(r),
          if (hasSystem && persona != null)
            Semantics(
              button: true,
              child: InkWell(
                borderRadius: BorderRadius.circular(NymRadius.pill),
                onTap: () => showSystemPromptSheet(context),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: Center(
                    widthFactor: 1,
                    child: face(
                        t('Custom instructions'), theme.colorScheme.secondary),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TierPick extends StatelessWidget {
  const _TierPick({
    super.key,
    required this.pro,
    required this.accent,
    required this.model,
    required this.named,
  });

  final bool pro;
  final Color accent;
  final _ChipSpec model;
  final bool named;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tier = pro ? t('Pro') : t('Standard');
    final tint = named ? theme.colorScheme.secondary : theme.textTheme.bodySmall?.color;
    return Tooltip(
      message: t('Choose a model'),
      excludeFromSemantics: true,
      child: Semantics(
        button: true,
        label: named ? '$tier, ${model.label}' : tier,
        excludeSemantics: true,
        onTap: model.onTap,
        child: InkWell(
          borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
          onTap: model.onTap,
          child: _TapHeight(
            child: Container(
              padding: const EdgeInsetsDirectional.fromSTEB(4, 3, 6, 3),
              decoration: BoxDecoration(
                border: Border.all(
                    color: named ? theme.colorScheme.secondary : theme.dividerColor),
                borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Flexible(
                    flex: named ? 0 : 1,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(
                        color: accent,
                        borderRadius: BorderRadius.circular(NymbotColors.switchTabRadius),
                      ),
                      child: Text(tier,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: NymType.sm,
                              fontWeight: FontWeight.bold,
                              color: theme.scaffoldBackgroundColor)),
                    ),
                  ),
                  if (named) ...[
                    const SizedBox(width: 6),
                    if (model.brand != null) ...[
                      BrandTile(slug: model.brand!, size: 15),
                      const SizedBox(width: 5),
                    ],
                    Flexible(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 220),
                        child: Text(
                          model.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: NymType.sm, color: tint),
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(width: 2),
                  NymGlyph('chevron', size: 14, color: tint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TierSwitch extends StatelessWidget {
  const _TierSwitch({super.key, required this.pro, required this.accent});

  final bool pro;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, toolbarPick);
    Widget face(String label, bool active) => Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
          decoration: BoxDecoration(
            color: active ? accent : Colors.transparent,
            borderRadius: BorderRadius.circular(NymbotColors.switchTabRadius),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: NymType.sm,
              fontWeight: active ? FontWeight.bold : FontWeight.normal,
              color: active
                  ? Theme.of(context).scaffoldBackgroundColor
                  : Theme.of(context).textTheme.bodySmall?.color,
            ),
          ),
        );

    Future<void> pick(bool isPro) => _pickTier(context, app, isPro);

    Widget side(String label, bool active, bool isPro) => Semantics(
          key: ValueKey('tier-${isPro ? 'pro' : 'standard'}'),
          button: true,
          selected: active,
          label: label,
          excludeSemantics: true,
          onTap: () => pick(isPro),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => pick(isPro),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48),
              child: Center(
                widthFactor: 1,
                child: Opacity(opacity: 0, child: face(label, active)),
              ),
            ),
          ),
        );

    final standard = t('Standard');
    final proLabel = t('Pro');
    return Stack(
      alignment: Alignment.center,
      children: [
        ExcludeSemantics(
          child: Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              border: Border.all(color: Theme.of(context).dividerColor),
              borderRadius: BorderRadius.circular(NymbotColors.switchRadius),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              face(standard, !pro),
              Opacity(
                key: const ValueKey('tier-pro-face'),
                opacity: app.freeOnly ? 0.45 : 1,
                child: face(proLabel, pro),
              ),
            ]),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 3),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            side(standard, !pro, false),
            side(proLabel, pro, true),
          ]),
        ),
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({
    super.key,
    required this.glyph,
    required this.label,
    required this.active,
    required this.onTap,
    this.color,
    this.brand,
    this.dimmed = false,
  });

  final String glyph;
  final String label;
  final bool active;
  final VoidCallback onTap;
  final Color? color;
  final String? brand;
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tint = color ??
        (active ? theme.colorScheme.secondary : theme.textTheme.bodySmall?.color);
    final chip = InkWell(
      borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
      onTap: onTap,
      child: _TapHeight(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            border: Border.all(
              color: color != null
                  ? color!.withValues(alpha: 0.5)
                  : active
                      ? theme.colorScheme.secondary
                      : theme.dividerColor,
            ),
            borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (brand != null)
                BrandTile(slug: brand!, size: 15)
              else
                NymGlyph(glyph, size: 14, color: tint),
              const SizedBox(width: 5),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 150),
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: NymType.sm, color: tint),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    return dimmed ? Opacity(opacity: 0.45, child: chip) : chip;
  }
}

class _TapHeight extends StatelessWidget {
  const _TapHeight({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 48, minWidth: 48),
        child: Center(widthFactor: 1, child: child),
      );
}

List<Object?> toolbarPick(AppController app) {
  final conv = app.current;
  return [
    conv,
    conv?.id,
    conv?.serverRuns,
    conv?.systemPrompt,
    conv?.ephemeral,
    conv?.anon,
    for (final r in conv?.repoIds ?? const <String>[]) r,
    app.canFlipAnon,
    app.settings,
    app.settingsRev,
    app.freeLeft,
    app.freeOnly,
    app.proTier,
    app.shownBalance,
    app.spendingAnon,
    app.standardBalance,
    app.proBalance,
    app.activeModel,
    app.activeMediaModel,
    app.activeBot,
    app.activePersona,
    app.activeWorkspace,
    app.researchNext,
    app.runnerAvailable,
    app.siteCheckAvailable,
    app.teamAvailable,
    app.teamSetting,
    app.skillOf(conv),
    app.artifacts.length,
    for (final r in app.activeRepos) r,
    for (final c in app.activeConnectors) c,
    for (final s in app.schedules) s,
  ];
}

class RepoPill extends StatelessWidget {
  const RepoPill({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, toolbarPick);
    final repos = app.activeRepos;
    if (repos.isEmpty || !repoBarCompact(context)) return const SizedBox.shrink();
    final colour = Theme.of(context).lightning;
    final one = repos.length == 1 ? repos.single : null;
    final label = one == null
        ? t('{n} repos', {'n': repos.length})
        : '${one.display}${one.branch.isEmpty ? '' : '@${one.branch}'}';
    final writes = repos.any((r) => r.allowWrites);
    final pill = Semantics(
      button: true,
      label: one == null
          ? t('{n} repositories in this chat', {'n': repos.length})
          : t('Options for {repo}', {'repo': one.repo}),
      excludeSemantics: true,
      child: InkWell(
        key: const ValueKey('repo-pill'),
        borderRadius: BorderRadius.circular(NymRadius.pill),
        onTap: () => one == null ? showRepoPillSheet(context, app) : repoMenu(context, app, one),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 44),
          child: Center(
            widthFactor: 1,
            child: Container(
              padding: const EdgeInsets.fromLTRB(7, 2, 8, 2),
              decoration: BoxDecoration(
                border: Border.all(color: colour.withValues(alpha: 0.45)),
                borderRadius: BorderRadius.circular(NymRadius.pill),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  NymGlyph('branch', size: 11, color: colour),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(label,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: NymType.xs, color: colour)),
                  ),
                  if (writes) ...[
                    const SizedBox(width: 3),
                    NymGlyph('pencil', size: 11, color: colour.withValues(alpha: 0.75)),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
    return Padding(padding: const EdgeInsetsDirectional.only(end: 6), child: pill);
  }
}

Future<void> showRepoPillSheet(BuildContext context, AppController app) async {
  final picked = await showNymSheet<Object>(
    context,
    (sheet) => SafeArea(
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(title: Text(t('Repositories in this chat'))),
            for (final r in app.activeRepos)
              ListTile(
                key: ValueKey('repo-pill-row-${r.id}'),
                leading: NymGlyph(r.allowWrites ? 'pencil' : 'branch', size: 18),
                title: Text('${r.display}${r.branch.isEmpty ? '' : '@${r.branch}'}',
                    overflow: TextOverflow.ellipsis),
                subtitle: Text(r.allowWrites ? t('Nymbot can write here') : t('Read only')),
                onTap: () => Navigator.pop(sheet, r),
                trailing: IconButton(
                  key: ValueKey('repo-pill-remove-${r.id}'),
                  icon: const NymGlyph('close', size: 16),
                  tooltip: t('Remove {repo} from this chat', {'repo': r.repo}),
                  onPressed: () => Navigator.pop(sheet, 'remove:${r.id}'),
                ),
              ),
            ListTile(
              leading: const NymGlyph('settings', size: 20),
              title: Text(t('Repository settings')),
              onTap: () => Navigator.pop(sheet, 'settings'),
            ),
          ],
        ),
      ),
    ),
  );
  if (!context.mounted || picked == null) return;
  if (picked is GitRepo) {
    await repoMenu(context, app, picked);
  } else if (picked == 'settings') {
    await showReposSheet(context);
  } else if (picked is String && picked.startsWith('remove:')) {
    final id = picked.substring(7);
    final r = app.activeRepos.where((x) => x.id == id).firstOrNull;
    if (r != null) await removeRepoHere(context, app, r);
  }
}
