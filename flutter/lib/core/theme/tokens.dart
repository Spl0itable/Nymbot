import 'package:flutter/material.dart';

class NymPalette extends ThemeExtension<NymPalette> {
  const NymPalette({
    required this.dark,
    required this.primary,
    required this.secondary,
    required this.lightning,
    required this.danger,
    required this.bg,
    required this.bgRaised,
    required this.bgSunken,
    required this.line,
    required this.lineStrong,
    required this.text,
    required this.textDim,
    required this.textFaint,
    required this.bubbleSelf,
    required this.bubbleBot,
    required this.bubbleQuote,
    required this.codeBg,
    required this.markBg,
    required this.tokKey,
    required this.tokStr,
    required this.tokNum,
    required this.tokFn,
    required this.tokType,
    required this.tokComment,
    required this.tokTag,
    required this.tokAttr,
    required this.tokIns,
    required this.tokDel,
    required this.tokMeta,
    required this.diffAdd,
    required this.diffDel,
    required this.diffAddBg,
    required this.diffDelBg,
    required this.series1,
    required this.series2,
    required this.series3,
    required this.series4,
    required this.series5,
    required this.series6,
    required this.series7,
    required this.nym1,
    required this.nym2,
    required this.nym3,
    required this.nym4,
    required this.nym5,
    required this.nym6,
    required this.nym7,
    required this.nym8,
    required this.onPrimary,
    required this.secondaryContainer,
    required this.onSecondaryContainer,
    required this.surfaceLow,
    required this.surfaceHigh,
    required this.surfaceHighest,
    required this.outline,
    required this.outlineVariant,
    required this.onSurfaceVariant,
    required this.inverseSurface,
    required this.onInverseSurface,
    required this.inversePrimary,
  });

  final bool dark;
  final Color primary;
  final Color secondary;
  final Color lightning;
  final Color danger;
  final Color bg;
  final Color bgRaised;
  final Color bgSunken;
  final Color line;
  final Color lineStrong;
  final Color text;
  final Color textDim;
  final Color textFaint;
  final Color bubbleSelf;
  final Color bubbleBot;
  final Color bubbleQuote;
  final Color codeBg;
  final Color markBg;
  final Color tokKey;
  final Color tokStr;
  final Color tokNum;
  final Color tokFn;
  final Color tokType;
  final Color tokComment;
  final Color tokTag;
  final Color tokAttr;
  final Color tokIns;
  final Color tokDel;
  final Color tokMeta;
  final Color diffAdd;
  final Color diffDel;
  final Color diffAddBg;
  final Color diffDelBg;
  final Color series1;
  final Color series2;
  final Color series3;
  final Color series4;
  final Color series5;
  final Color series6;
  final Color series7;
  final Color nym1;
  final Color nym2;
  final Color nym3;
  final Color nym4;
  final Color nym5;
  final Color nym6;
  final Color nym7;
  final Color nym8;
  final Color onPrimary;
  final Color secondaryContainer;
  final Color onSecondaryContainer;
  final Color surfaceLow;
  final Color surfaceHigh;
  final Color surfaceHighest;
  final Color outline;
  final Color outlineVariant;
  final Color onSurfaceVariant;
  final Color inverseSurface;
  final Color onInverseSurface;
  final Color inversePrimary;

  @override
  NymPalette copyWith({
    bool? dark,
    Color? primary,
    Color? secondary,
    Color? lightning,
    Color? danger,
    Color? bg,
    Color? bgRaised,
    Color? bgSunken,
    Color? line,
    Color? lineStrong,
    Color? text,
    Color? textDim,
    Color? textFaint,
    Color? bubbleSelf,
    Color? bubbleBot,
    Color? bubbleQuote,
    Color? codeBg,
    Color? markBg,
    Color? tokKey,
    Color? tokStr,
    Color? tokNum,
    Color? tokFn,
    Color? tokType,
    Color? tokComment,
    Color? tokTag,
    Color? tokAttr,
    Color? tokIns,
    Color? tokDel,
    Color? tokMeta,
    Color? diffAdd,
    Color? diffDel,
    Color? diffAddBg,
    Color? diffDelBg,
    Color? series1,
    Color? series2,
    Color? series3,
    Color? series4,
    Color? series5,
    Color? series6,
    Color? series7,
    Color? nym1,
    Color? nym2,
    Color? nym3,
    Color? nym4,
    Color? nym5,
    Color? nym6,
    Color? nym7,
    Color? nym8,
    Color? onPrimary,
    Color? secondaryContainer,
    Color? onSecondaryContainer,
    Color? surfaceLow,
    Color? surfaceHigh,
    Color? surfaceHighest,
    Color? outline,
    Color? outlineVariant,
    Color? onSurfaceVariant,
    Color? inverseSurface,
    Color? onInverseSurface,
    Color? inversePrimary,
  }) =>
      NymPalette(
        dark: dark ?? this.dark,
        primary: primary ?? this.primary,
        secondary: secondary ?? this.secondary,
        lightning: lightning ?? this.lightning,
        danger: danger ?? this.danger,
        bg: bg ?? this.bg,
        bgRaised: bgRaised ?? this.bgRaised,
        bgSunken: bgSunken ?? this.bgSunken,
        line: line ?? this.line,
        lineStrong: lineStrong ?? this.lineStrong,
        text: text ?? this.text,
        textDim: textDim ?? this.textDim,
        textFaint: textFaint ?? this.textFaint,
        bubbleSelf: bubbleSelf ?? this.bubbleSelf,
        bubbleBot: bubbleBot ?? this.bubbleBot,
        bubbleQuote: bubbleQuote ?? this.bubbleQuote,
        codeBg: codeBg ?? this.codeBg,
        markBg: markBg ?? this.markBg,
        tokKey: tokKey ?? this.tokKey,
        tokStr: tokStr ?? this.tokStr,
        tokNum: tokNum ?? this.tokNum,
        tokFn: tokFn ?? this.tokFn,
        tokType: tokType ?? this.tokType,
        tokComment: tokComment ?? this.tokComment,
        tokTag: tokTag ?? this.tokTag,
        tokAttr: tokAttr ?? this.tokAttr,
        tokIns: tokIns ?? this.tokIns,
        tokDel: tokDel ?? this.tokDel,
        tokMeta: tokMeta ?? this.tokMeta,
        diffAdd: diffAdd ?? this.diffAdd,
        diffDel: diffDel ?? this.diffDel,
        diffAddBg: diffAddBg ?? this.diffAddBg,
        diffDelBg: diffDelBg ?? this.diffDelBg,
        series1: series1 ?? this.series1,
        series2: series2 ?? this.series2,
        series3: series3 ?? this.series3,
        series4: series4 ?? this.series4,
        series5: series5 ?? this.series5,
        series6: series6 ?? this.series6,
        series7: series7 ?? this.series7,
        nym1: nym1 ?? this.nym1,
        nym2: nym2 ?? this.nym2,
        nym3: nym3 ?? this.nym3,
        nym4: nym4 ?? this.nym4,
        nym5: nym5 ?? this.nym5,
        nym6: nym6 ?? this.nym6,
        nym7: nym7 ?? this.nym7,
        nym8: nym8 ?? this.nym8,
        onPrimary: onPrimary ?? this.onPrimary,
        secondaryContainer: secondaryContainer ?? this.secondaryContainer,
        onSecondaryContainer: onSecondaryContainer ?? this.onSecondaryContainer,
        surfaceLow: surfaceLow ?? this.surfaceLow,
        surfaceHigh: surfaceHigh ?? this.surfaceHigh,
        surfaceHighest: surfaceHighest ?? this.surfaceHighest,
        outline: outline ?? this.outline,
        outlineVariant: outlineVariant ?? this.outlineVariant,
        onSurfaceVariant: onSurfaceVariant ?? this.onSurfaceVariant,
        inverseSurface: inverseSurface ?? this.inverseSurface,
        onInverseSurface: onInverseSurface ?? this.onInverseSurface,
        inversePrimary: inversePrimary ?? this.inversePrimary,
      );

  @override
  NymPalette lerp(covariant NymPalette? other, double t) {
    if (other == null) return this;
    return NymPalette(
      dark: t < 0.5 ? dark : other.dark,
      primary: Color.lerp(primary, other.primary, t)!,
      secondary: Color.lerp(secondary, other.secondary, t)!,
      lightning: Color.lerp(lightning, other.lightning, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      bg: Color.lerp(bg, other.bg, t)!,
      bgRaised: Color.lerp(bgRaised, other.bgRaised, t)!,
      bgSunken: Color.lerp(bgSunken, other.bgSunken, t)!,
      line: Color.lerp(line, other.line, t)!,
      lineStrong: Color.lerp(lineStrong, other.lineStrong, t)!,
      text: Color.lerp(text, other.text, t)!,
      textDim: Color.lerp(textDim, other.textDim, t)!,
      textFaint: Color.lerp(textFaint, other.textFaint, t)!,
      bubbleSelf: Color.lerp(bubbleSelf, other.bubbleSelf, t)!,
      bubbleBot: Color.lerp(bubbleBot, other.bubbleBot, t)!,
      bubbleQuote: Color.lerp(bubbleQuote, other.bubbleQuote, t)!,
      codeBg: Color.lerp(codeBg, other.codeBg, t)!,
      markBg: Color.lerp(markBg, other.markBg, t)!,
      tokKey: Color.lerp(tokKey, other.tokKey, t)!,
      tokStr: Color.lerp(tokStr, other.tokStr, t)!,
      tokNum: Color.lerp(tokNum, other.tokNum, t)!,
      tokFn: Color.lerp(tokFn, other.tokFn, t)!,
      tokType: Color.lerp(tokType, other.tokType, t)!,
      tokComment: Color.lerp(tokComment, other.tokComment, t)!,
      tokTag: Color.lerp(tokTag, other.tokTag, t)!,
      tokAttr: Color.lerp(tokAttr, other.tokAttr, t)!,
      tokIns: Color.lerp(tokIns, other.tokIns, t)!,
      tokDel: Color.lerp(tokDel, other.tokDel, t)!,
      tokMeta: Color.lerp(tokMeta, other.tokMeta, t)!,
      diffAdd: Color.lerp(diffAdd, other.diffAdd, t)!,
      diffDel: Color.lerp(diffDel, other.diffDel, t)!,
      diffAddBg: Color.lerp(diffAddBg, other.diffAddBg, t)!,
      diffDelBg: Color.lerp(diffDelBg, other.diffDelBg, t)!,
      series1: Color.lerp(series1, other.series1, t)!,
      series2: Color.lerp(series2, other.series2, t)!,
      series3: Color.lerp(series3, other.series3, t)!,
      series4: Color.lerp(series4, other.series4, t)!,
      series5: Color.lerp(series5, other.series5, t)!,
      series6: Color.lerp(series6, other.series6, t)!,
      series7: Color.lerp(series7, other.series7, t)!,
      nym1: Color.lerp(nym1, other.nym1, t)!,
      nym2: Color.lerp(nym2, other.nym2, t)!,
      nym3: Color.lerp(nym3, other.nym3, t)!,
      nym4: Color.lerp(nym4, other.nym4, t)!,
      nym5: Color.lerp(nym5, other.nym5, t)!,
      nym6: Color.lerp(nym6, other.nym6, t)!,
      nym7: Color.lerp(nym7, other.nym7, t)!,
      nym8: Color.lerp(nym8, other.nym8, t)!,
      onPrimary: Color.lerp(onPrimary, other.onPrimary, t)!,
      secondaryContainer: Color.lerp(secondaryContainer, other.secondaryContainer, t)!,
      onSecondaryContainer: Color.lerp(onSecondaryContainer, other.onSecondaryContainer, t)!,
      surfaceLow: Color.lerp(surfaceLow, other.surfaceLow, t)!,
      surfaceHigh: Color.lerp(surfaceHigh, other.surfaceHigh, t)!,
      surfaceHighest: Color.lerp(surfaceHighest, other.surfaceHighest, t)!,
      outline: Color.lerp(outline, other.outline, t)!,
      outlineVariant: Color.lerp(outlineVariant, other.outlineVariant, t)!,
      onSurfaceVariant: Color.lerp(onSurfaceVariant, other.onSurfaceVariant, t)!,
      inverseSurface: Color.lerp(inverseSurface, other.inverseSurface, t)!,
      onInverseSurface: Color.lerp(onInverseSurface, other.onInverseSurface, t)!,
      inversePrimary: Color.lerp(inversePrimary, other.inversePrimary, t)!,
    );
  }
}

abstract final class NymPalettes {
  static const dark = NymPalette(
    dark: true,
    primary: Color(0xFF00FF00),
    secondary: Color(0xFF00D4FF),
    lightning: Color(0xFFF7931A),
    danger: Color(0xFFFF4D5E),
    bg: Color(0xFF050810),
    bgRaised: Color(0xFF0A0E1A),
    bgSunken: Color(0xFF070B14),
    line: Color(0x14FFFFFF),
    lineStrong: Color(0x4000FF00),
    text: Color(0xFFE8EDF4),
    textDim: Color(0x8CE8EDF4),
    textFaint: Color(0x80E8EDF4),
    bubbleSelf: Color(0x1A00FF00),
    bubbleBot: Color(0x0DFFFFFF),
    bubbleQuote: Color(0x12FFFFFF),
    codeBg: Color(0x73000000),
    markBg: Color(0x4DF7931A),
    tokKey: Color(0xFFFF79C6),
    tokStr: Color(0xFF9AE86B),
    tokNum: Color(0xFFFFB86C),
    tokFn: Color(0xFF6ECBFF),
    tokType: Color(0xFFFFD866),
    tokComment: Color(0x99E8EDF4),
    tokTag: Color(0xFFFF79C6),
    tokAttr: Color(0xFFFFD866),
    tokIns: Color(0xFF4ADE80),
    tokDel: Color(0xFFFF6B81),
    tokMeta: Color(0xFF6ECBFF),
    diffAdd: Color(0xFF2DA44E),
    diffDel: Color(0xFFF0616D),
    diffAddBg: Color(0x242DA44E),
    diffDelBg: Color(0x24CF222E),
    series1: Color(0xFF338CED),
    series2: Color(0xFFE76624),
    series3: Color(0xFF00A888),
    series4: Color(0xFFD28E05),
    series5: Color(0xFFE24D8B),
    series6: Color(0xFF0AAC23),
    series7: Color(0xFF9887EF),
    nym1: Color(0xFFFF6B35),
    nym2: Color(0xFFF7931A),
    nym3: Color(0xFFFFD200),
    nym4: Color(0xFFCCCCCC),
    nym5: Color(0xFF1E90FF),
    nym6: Color(0xFF8A2BE2),
    nym7: Color(0xFFC40233),
    nym8: Color(0xFFFF1493),
    onPrimary: Color(0xFF11380B),
    secondaryContainer: Color(0xFF3C4B37),
    onSecondaryContainer: Color(0xFFD7E8CD),
    surfaceLow: Color(0xFF191D17),
    surfaceHigh: Color(0xFF272B25),
    surfaceHighest: Color(0xFF32362F),
    outline: Color(0xFF8D9387),
    outlineVariant: Color(0xFF43483F),
    onSurfaceVariant: Color(0xFFC3C8BC),
    inverseSurface: Color(0xFFE1E4DA),
    onInverseSurface: Color(0xFF2E322B),
    inversePrimary: Color(0xFF406836),
  );
  static const light = NymPalette(
    dark: false,
    primary: Color(0xFF0A7A2F),
    secondary: Color(0xFF0077A8),
    lightning: Color(0xFF944B00),
    danger: Color(0xFFC62038),
    bg: Color(0xFFF2F4F7),
    bgRaised: Color(0xFFFFFFFF),
    bgSunken: Color(0xFFE8EBEF),
    line: Color(0x1A000000),
    lineStrong: Color(0x4D0A7A2F),
    text: Color(0xFF10151C),
    textDim: Color(0xAD10151C),
    textFaint: Color(0xA810151C),
    bubbleSelf: Color(0x1A0A7A2F),
    bubbleBot: Color(0x0D000000),
    bubbleQuote: Color(0x0F000000),
    codeBg: Color(0x0F000000),
    markBg: Color(0x59F7931A),
    tokKey: Color(0xFF8A1F88),
    tokStr: Color(0xFF226327),
    tokNum: Color(0xFF804900),
    tokFn: Color(0xFF095995),
    tokType: Color(0xFF6B5400),
    tokComment: Color(0x9910151C),
    tokTag: Color(0xFF8A1F88),
    tokAttr: Color(0xFF6B5400),
    tokIns: Color(0xFF11642F),
    tokDel: Color(0xFFA81E2C),
    tokMeta: Color(0xFF095995),
    diffAdd: Color(0xFF1A7F37),
    diffDel: Color(0xFFCF222E),
    diffAddBg: Color(0x242DA44E),
    diffDelBg: Color(0x24CF222E),
    series1: Color(0xFF257DE0),
    series2: Color(0xFFF47230),
    series3: Color(0xFF00B894),
    series4: Color(0xFFF2A600),
    series5: Color(0xFFEE7FAC),
    series6: Color(0xFF008A17),
    series7: Color(0xFF6A4CE2),
    nym1: Color(0xFFB43000),
    nym2: Color(0xFF8F5105),
    nym3: Color(0xFF735E00),
    nym4: Color(0xFF606060),
    nym5: Color(0xFF005FBC),
    nym6: Color(0xFF8624E1),
    nym7: Color(0xFFC10232),
    nym8: Color(0xFFBC0066),
    onPrimary: Color(0xFFFFFFFF),
    secondaryContainer: Color(0xFFD4E8D0),
    onSecondaryContainer: Color(0xFF3A4B39),
    surfaceLow: Color(0xFFF1F5EC),
    surfaceHigh: Color(0xFFE6E9E1),
    surfaceHighest: Color(0xFFE0E4DB),
    outline: Color(0xFF72796F),
    outlineVariant: Color(0xFFC2C9BD),
    onSurfaceVariant: Color(0xFF424940),
    inverseSurface: Color(0xFF2D322C),
    onInverseSurface: Color(0xFFEEF2E9),
    inversePrimary: Color(0xFF9ED49D),
  );
  static const terminal = NymPalette(
    dark: true,
    primary: Color(0xFF00FF00),
    secondary: Color(0xFF7DFFB0),
    lightning: Color(0xFFF7931A),
    danger: Color(0xFFFF4D5E),
    bg: Color(0xFF000600),
    bgRaised: Color(0xFF04120A),
    bgSunken: Color(0xFF010A04),
    line: Color(0x2900FF00),
    lineStrong: Color(0x4000FF00),
    text: Color(0xFFC8FFCF),
    textDim: Color(0x99C8FFCF),
    textFaint: Color(0x80C8FFCF),
    bubbleSelf: Color(0x1A00FF00),
    bubbleBot: Color(0x1200FF00),
    bubbleQuote: Color(0x12FFFFFF),
    codeBg: Color(0x73000000),
    markBg: Color(0x4DF7931A),
    tokKey: Color(0xFFFF79C6),
    tokStr: Color(0xFF9AE86B),
    tokNum: Color(0xFFFFB86C),
    tokFn: Color(0xFF6ECBFF),
    tokType: Color(0xFFFFD866),
    tokComment: Color(0x99C8FFCF),
    tokTag: Color(0xFFFF79C6),
    tokAttr: Color(0xFFFFD866),
    tokIns: Color(0xFF4ADE80),
    tokDel: Color(0xFFFF6B81),
    tokMeta: Color(0xFF6ECBFF),
    diffAdd: Color(0xFF2DA44E),
    diffDel: Color(0xFFF0616D),
    diffAddBg: Color(0x242DA44E),
    diffDelBg: Color(0x24CF222E),
    series1: Color(0xFF338CED),
    series2: Color(0xFFE76624),
    series3: Color(0xFF00A888),
    series4: Color(0xFFD28E05),
    series5: Color(0xFFE24D8B),
    series6: Color(0xFF0AAC23),
    series7: Color(0xFF9887EF),
    nym1: Color(0xFFFF6B35),
    nym2: Color(0xFFF7931A),
    nym3: Color(0xFFFFD200),
    nym4: Color(0xFFCCCCCC),
    nym5: Color(0xFF1E90FF),
    nym6: Color(0xFF8A2BE2),
    nym7: Color(0xFFC40233),
    nym8: Color(0xFFFF1493),
    onPrimary: Color(0xFF11380B),
    secondaryContainer: Color(0xFF3C4B37),
    onSecondaryContainer: Color(0xFFD7E8CD),
    surfaceLow: Color(0xFF191D17),
    surfaceHigh: Color(0xFF272B25),
    surfaceHighest: Color(0xFF32362F),
    outline: Color(0xFF8D9387),
    outlineVariant: Color(0xFF43483F),
    onSurfaceVariant: Color(0xFFC3C8BC),
    inverseSurface: Color(0xFFE1E4DA),
    onInverseSurface: Color(0xFF2E322B),
    inversePrimary: Color(0xFF406836),
  );
  static const midnight = NymPalette(
    dark: true,
    primary: Color(0xFF7AA2FF),
    secondary: Color(0xFFA78BFA),
    lightning: Color(0xFFF7931A),
    danger: Color(0xFFFF4D5E),
    bg: Color(0xFF0B1020),
    bgRaised: Color(0xFF121A30),
    bgSunken: Color(0xFF090D1A),
    line: Color(0x14FFFFFF),
    lineStrong: Color(0x597AA2FF),
    text: Color(0xFFE8EDF4),
    textDim: Color(0x8CE8EDF4),
    textFaint: Color(0x80E8EDF4),
    bubbleSelf: Color(0x247AA2FF),
    bubbleBot: Color(0x0DFFFFFF),
    bubbleQuote: Color(0x12FFFFFF),
    codeBg: Color(0x73000000),
    markBg: Color(0x4DF7931A),
    tokKey: Color(0xFFFF79C6),
    tokStr: Color(0xFF9AE86B),
    tokNum: Color(0xFFFFB86C),
    tokFn: Color(0xFF6ECBFF),
    tokType: Color(0xFFFFD866),
    tokComment: Color(0x99E8EDF4),
    tokTag: Color(0xFFFF79C6),
    tokAttr: Color(0xFFFFD866),
    tokIns: Color(0xFF4ADE80),
    tokDel: Color(0xFFFF6B81),
    tokMeta: Color(0xFF6ECBFF),
    diffAdd: Color(0xFF2DA44E),
    diffDel: Color(0xFFF0616D),
    diffAddBg: Color(0x242DA44E),
    diffDelBg: Color(0x24CF222E),
    series1: Color(0xFF338CED),
    series2: Color(0xFFE76624),
    series3: Color(0xFF00A888),
    series4: Color(0xFFD28E05),
    series5: Color(0xFFE24D8B),
    series6: Color(0xFF0AAC23),
    series7: Color(0xFF9887EF),
    nym1: Color(0xFFFF6B35),
    nym2: Color(0xFFF7931A),
    nym3: Color(0xFFFFD200),
    nym4: Color(0xFFCCCCCC),
    nym5: Color(0xFF1E90FF),
    nym6: Color(0xFF8A2BE2),
    nym7: Color(0xFFC40233),
    nym8: Color(0xFFFF1493),
    onPrimary: Color(0xFF152E60),
    secondaryContainer: Color(0xFF404659),
    onSecondaryContainer: Color(0xFFDCE2F9),
    surfaceLow: Color(0xFF1A1B20),
    surfaceHigh: Color(0xFF282A2F),
    surfaceHighest: Color(0xFF33343A),
    outline: Color(0xFF8F9099),
    outlineVariant: Color(0xFF44464F),
    onSurfaceVariant: Color(0xFFC5C6D0),
    inverseSurface: Color(0xFFE2E2E9),
    onInverseSurface: Color(0xFF2F3036),
    inversePrimary: Color(0xFF475D92),
  );
}

abstract final class NymbotColors {
  static const primary = Color(0xFF00FF00);
  static const secondary = Color(0xFF00D4FF);
  static const lightning = Color(0xFFF7931A);
  static const danger = Color(0xFFFF4D5E);
  static const bgDark = Color(0xFF050810);
  static const raisedDark = Color(0xFF0A0E1A);
  static const sunkenDark = Color(0xFF070B14);
  static const textDark = Color(0xFFE8EDF4);
  static const primaryLight = Color(0xFF0A7A2F);
  static const secondaryLight = Color(0xFF0077A8);
  static const lightningLight = Color(0xFF944B00);
  static const dangerLight = Color(0xFFC62038);
  static const bgLight = Color(0xFFF2F4F7);
  static const raisedLight = Color(0xFFFFFFFF);
  static const sunkenLight = Color(0xFFE8EBEF);
  static const textLight = Color(0xFF10151C);
  static const primaryTerminal = Color(0xFF00FF00);
  static const secondaryTerminal = Color(0xFF7DFFB0);
  static const lightningTerminal = Color(0xFFF7931A);
  static const dangerTerminal = Color(0xFFFF4D5E);
  static const bgTerminal = Color(0xFF000600);
  static const raisedTerminal = Color(0xFF04120A);
  static const sunkenTerminal = Color(0xFF010A04);
  static const textTerminal = Color(0xFFC8FFCF);
  static const primaryMidnight = Color(0xFF7AA2FF);
  static const secondaryMidnight = Color(0xFFA78BFA);
  static const lightningMidnight = Color(0xFFF7931A);
  static const dangerMidnight = Color(0xFFFF4D5E);
  static const bgMidnight = Color(0xFF0B1020);
  static const raisedMidnight = Color(0xFF121A30);
  static const sunkenMidnight = Color(0xFF090D1A);
  static const textMidnight = Color(0xFFE8EDF4);
  static const buttonRadius = NymRadius.md;
  static const switchRadius = NymRadius.md;
  static const switchTabRadius = NymRadius.sm;
}

abstract final class NymRadius {
  static const double xs = 4;
  static const double sm = 6;
  static const double md = 8;
  static const double lg = 12;
  static const double xl = 16;
  static const double dialog = 28;
  static const double pill = 999;
}

abstract final class NymType {
  static const double xxxs = 10;
  static const double xxs = 10.5;
  static const double xs = 11;
  static const double sm = 12;
  static const double md = 13;
  static const double base = 15;
  static const double lg = 17;
  static const double xl = 20;
}

abstract final class NymFonts {
  static const String sansFamily = 'Inter';
  static const String monoFamily = 'SF Mono';
  static const List<String> monoFallback = ['Menlo', 'Cascadia Code', 'JetBrains Mono', 'Roboto Mono', 'Consolas', 'Droid Sans Mono', 'DejaVu Sans Mono', 'Liberation Mono', 'monospace'];
}
