import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'tokens.dart';

export 'tokens.dart';

const String kMonoFamily = NymFonts.monoFamily;
const List<String> kMonoFallback = NymFonts.monoFallback;

enum NymbotPalette { standard, terminal, midnight }

NymPalette nymPalette(Brightness brightness, NymbotPalette palette) {
  if (brightness == Brightness.light) return NymPalettes.light;
  return switch (palette) {
    NymbotPalette.terminal => NymPalettes.terminal,
    NymbotPalette.midnight => NymPalettes.midnight,
    NymbotPalette.standard => NymPalettes.dark,
  };
}

ThemeData nymbotTheme(Brightness brightness,
    {NymbotPalette palette = NymbotPalette.standard, double fontScale = 1}) {
  final p = nymPalette(brightness, palette);
  final accent = p.primary;
  final second = p.secondary;
  final bg = p.bg;
  final raised = p.bgRaised;
  final sunken = p.bgSunken;
  final text = p.text;
  final textTheme = Typography.material2021(platform: defaultTargetPlatform)
      .black
      .apply(fontFamily: NymFonts.sansFamily, bodyColor: text, displayColor: text, fontSizeFactor: fontScale);

  return ThemeData(
    useMaterial3: true,
    fontFamily: NymFonts.sansFamily,
    brightness: brightness,
    scaffoldBackgroundColor: bg,
    canvasColor: bg,
    colorScheme: ColorScheme.fromSeed(
      seedColor: accent,
      brightness: brightness,
    ).copyWith(
      primary: accent,
      onPrimary: p.onPrimary,
      secondary: second,
      secondaryContainer: p.secondaryContainer,
      onSecondaryContainer: p.onSecondaryContainer,
      surface: raised,
      surfaceContainerLow: p.surfaceLow,
      surfaceContainerHigh: p.surfaceHigh,
      surfaceContainerHighest: p.surfaceHighest,
      onSurfaceVariant: p.onSurfaceVariant,
      outline: p.outline,
      outlineVariant: p.outlineVariant,
      inverseSurface: p.inverseSurface,
      onInverseSurface: p.onInverseSurface,
      inversePrimary: p.inversePrimary,
      error: p.danger,
    ),
    extensions: [p],
    dividerColor: p.line,
    hintColor: p.textDim,
    textTheme: textTheme,
    appBarTheme: AppBarTheme(
      backgroundColor: bg,
      surfaceTintColor: Colors.transparent,
      foregroundColor: text,
      elevation: 0,
      titleTextStyle: textTheme.titleMedium
          ?.copyWith(color: text, fontSize: NymType.base * fontScale, fontWeight: FontWeight.w600),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: sunken,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(NymRadius.lg),
        borderSide: BorderSide(color: p.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(NymRadius.lg),
        borderSide: BorderSide(color: p.line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(NymRadius.lg),
        borderSide: BorderSide(color: accent.withValues(alpha: 0.6)),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: raised,
      surfaceTintColor: Colors.transparent,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(NymRadius.xl)),
      ),
    ),
    // Material 3 draws segmented buttons as stadiums by default.
    segmentedButtonTheme: SegmentedButtonThemeData(style: _buttonStyle),
    chipTheme: ChipThemeData(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(style: _buttonStyle),
    outlinedButtonTheme: OutlinedButtonThemeData(style: _buttonStyle),
    textButtonTheme: TextButtonThemeData(style: _buttonStyle),
    elevatedButtonTheme: ElevatedButtonThemeData(style: _buttonStyle),
    snackBarTheme: toastTheme(p, fontScale: fontScale),
    dialogTheme: DialogThemeData(backgroundColor: raised, surfaceTintColor: Colors.transparent),
    listTileTheme: ListTileThemeData(iconColor: p.textDim),
  );
}

SnackBarThemeData toastTheme(NymPalette p, {double fontScale = 1}) => SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: p.bgRaised,
      contentTextStyle: TextStyle(
          fontFamily: NymFonts.sansFamily, fontSize: NymType.md * fontScale, height: 1.4, color: p.text),
      actionTextColor: p.primary,
      actionBackgroundColor: p.primary.withValues(alpha: 0.14),
      elevation: 8,
      insetPadding: const EdgeInsets.fromLTRB(12, 5, 12, 12),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(NymRadius.lg),
        side: BorderSide(color: p.lineStrong),
      ),
    );

extension NymSurfaceTint on ThemeData {
  NymPalette get nym =>
      extension<NymPalette>() ?? (brightness == Brightness.light ? NymPalettes.light : NymPalettes.dark);

  Color get lightning => nym.lightning;

  Color get danger => nym.danger;

  Color tint(double strength) =>
      dividerColor.withValues(alpha: dividerColor.a * strength);

  Color get lineStrong => nym.lineStrong;
}

final _buttonStyle = ButtonStyle(
  shape: WidgetStatePropertyAll(RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(NymbotColors.buttonRadius),
  )),
);
