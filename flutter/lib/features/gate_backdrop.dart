import 'package:flutter/material.dart';

import '../core/theme/theme.dart';
import 'brand_buttons.dart';
import 'gate_screen.dart' show nymbotWordmark;

class GateBackdrop extends StatelessWidget {
  const GateBackdrop({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final light = theme.brightness == Brightness.light;
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(NymRadius.lg));
    Widget glow(Alignment centre, double radius, Color colour, double strength) => DecoratedBox(
          decoration: BoxDecoration(
            gradient: RadialGradient(
              center: centre,
              radius: radius,
              colors: [
                colour.withValues(alpha: strength),
                colour.withValues(alpha: 0),
              ],
            ),
          ),
        );
    return Stack(
      fit: StackFit.expand,
      children: [
        ExcludeSemantics(
          child: RepaintBoundary(
            child: Stack(
              fit: StackFit.expand,
              children: [
                glow(const Alignment(-0.9, -1.1), 1.1, scheme.primary, 0.17),
                glow(const Alignment(1.1, -0.7), 1.1, scheme.secondary, 0.17),
                glow(const Alignment(0, 1.3), 0.9, scheme.secondary, 0.09),
                ShaderMask(
                  blendMode: BlendMode.dstIn,
                  shaderCallback: (rect) => const RadialGradient(
                    center: Alignment(0, -0.2),
                    radius: 1.1,
                    colors: [Color(0xFF000000), Color(0x00000000)],
                    stops: [0.15, 0.85],
                  ).createShader(rect),
                  child: Image.asset(
                    light ? 'assets/images/gate_light.webp' : 'assets/images/gate_dark.webp',
                    fit: BoxFit.cover,
                    opacity: AlwaysStoppedAnimation(light ? 0.05 : 0.2),
                  ),
                ),
              ],
            ),
          ),
        ),
        Theme(
          data: theme.copyWith(
            filledButtonTheme: FilledButtonThemeData(
              style: FilledButton.styleFrom(
                shape: shape,
                minimumSize: const Size(64, 48),
                textStyle: Theme.of(context).textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
              ).copyWith(
                backgroundBuilder: (context, states, child) {
                  if (states.contains(WidgetState.disabled)) return child ?? const SizedBox();
                  return DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(colors: [scheme.primary, scheme.secondary]),
                      borderRadius: BorderRadius.circular(NymRadius.lg),
                    ),
                    child: child,
                  );
                },
              ),
            ),
            outlinedButtonTheme: OutlinedButtonThemeData(
              style: OutlinedButton.styleFrom(
                shape: shape,
                minimumSize: const Size(64, 48),
                foregroundColor: scheme.onSurface,
                backgroundColor: light
                    ? Colors.white.withValues(alpha: 0.7)
                    : Colors.white.withValues(alpha: 0.04),
                side: BorderSide(
                    color: light
                        ? const Color(0xFF0F172A).withValues(alpha: 0.16)
                        : Colors.white.withValues(alpha: 0.14)),
                textStyle: Theme.of(context).textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
              ),
            ),
          ),
          child: BrandButtonShape(radius: NymRadius.lg, child: child),
        ),
      ],
    );
  }
}

class GateWordmark extends StatelessWidget {
  const GateWordmark({super.key});

  @override
  Widget build(BuildContext context) => Center(
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: ShaderMask(
            blendMode: BlendMode.srcIn,
            shaderCallback: (rect) => LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [
                Theme.of(context).colorScheme.primary,
                Theme.of(context).colorScheme.secondary,
              ],
            ).createShader(rect),
            child: Text(
              nymbotWordmark,
              textAlign: TextAlign.left,
              style: TextStyle(
                fontFamily: kMonoFamily,
                fontFamilyFallback: kMonoFallback,
                fontSize: NymType.xxs,
                height: 1,
                fontWeight: FontWeight.w700,
                letterSpacing: 0,
                color: Theme.of(context).colorScheme.primary,
              ),
            ),
          ),
        ),
      );
}
