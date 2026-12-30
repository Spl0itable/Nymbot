import 'dart:ui' show lerpDouble;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../core/theme/theme.dart';

const double kLabelButtonIconSize = 18;
const EdgeInsets _kLabelButtonPadding = EdgeInsets.symmetric(horizontal: 10);

class LabelButton extends StatelessWidget {
  const LabelButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
    this.tooltip,
    this.labelled = true,
    this.plain = false,
    this.filled = false,
  });

  final Widget icon;
  final String label;
  final String? tooltip;
  final VoidCallback? onPressed;
  final bool labelled;
  final bool plain;

  final bool filled;

  static final ButtonStyle style = TextButton.styleFrom(
    padding: _kLabelButtonPadding,
    minimumSize: const Size(48, 40),
  );

  static double textWidth(BuildContext context, String text, TextStyle? style) {
    final painter = TextPainter(
      text: TextSpan(text: text, style: style),
      textDirection: Directionality.of(context),
      textScaler: MediaQuery.textScalerOf(context),
      maxLines: 1,
    )..layout();
    final width = painter.width;
    painter.dispose();
    return width;
  }

  static double widthOf(BuildContext context, String label,
      {double iconSize = kLabelButtonIconSize}) {
    final style = Theme.of(context).textTheme.labelLarge;
    final scale = clampDouble(
            MediaQuery.textScalerOf(context).scale(style?.fontSize ?? 14) / 14,
            1,
            2) -
        1;
    return _kLabelButtonPadding.horizontal +
        iconSize +
        lerpDouble(8, 4, scale)! +
        textWidth(context, label, style) +
        2;
  }

  @override
  Widget build(BuildContext context) {
    final tip = tooltip ?? label;
    final primary = Theme.of(context).colorScheme.primary;
    final tint = !filled
        ? null
        : ButtonStyle(
            foregroundColor: WidgetStatePropertyAll(primary),
            iconColor: WidgetStatePropertyAll(primary),
            backgroundColor: WidgetStateProperty.resolveWith((states) => primary.withValues(
                alpha: states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)
                    ? 0.22
                    : 0.14)),
            overlayColor: const WidgetStatePropertyAll(Colors.transparent),
            shape: const WidgetStatePropertyAll(RoundedRectangleBorder(
                borderRadius: BorderRadius.all(Radius.circular(NymRadius.md)))),
          );
    if (!labelled) {
      return IconButton(icon: icon, tooltip: tip, onPressed: onPressed, style: tint);
    }
    final button = TextButton.icon(
      onPressed: onPressed,
      icon: icon,
      label: Text(label, maxLines: 1, softWrap: false),
      style: plain
          ? style.merge(TextButton.styleFrom(foregroundColor: IconTheme.of(context).color))
          : tint?.merge(style) ?? style,
    );
    return tip == label ? button : Tooltip(message: tip, child: button);
  }
}
