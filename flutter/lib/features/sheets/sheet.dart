import 'package:flutter/material.dart';

import '../desktop_layout.dart';
import '../duo_rail.dart';
import '../i18n/i18n.dart';
import '../nym_glyph.dart';
import '../../core/theme/theme.dart';

Future<T?> showNymSheet<T>(
  BuildContext context,
  WidgetBuilder builder, {
  bool isScrollControlled = true,
  bool closeButton = true,
  double wideWidth = NymSheetDialog.width,
}) {
  if (desktopLayout(context)) {
    return showDialog<T>(
      context: context,
      builder: (context) => KeyboardInset(
        child: NymSheetDialog(
          closeButton: closeButton,
          maxWidth: wideWidth,
          child: DuoSheetMark(child: Builder(builder: builder)),
        ),
      ),
    );
  }
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: isScrollControlled,
    useSafeArea: true,
    showDragHandle: true,
    builder: (context) =>
        DuoSheetMark(child: KeyboardInset(child: Builder(builder: builder))),
  );
}

class NymSheetDialog extends StatelessWidget {
  const NymSheetDialog(
      {super.key,
      required this.child,
      this.closeButton = true,
      this.maxWidth = width});

  final Widget child;
  final bool closeButton;
  final double maxWidth;

  static const double width = 640;

  @override
  Widget build(BuildContext context) {
    final railed =
        duoOuterStrip(DuoRegions.of(context), MediaQuery.sizeOf(context)) != null;
    return SafeArea(
      child: Dialog(
        insetPadding: const EdgeInsets.all(24),
        clipBehavior: Clip.antiAlias,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.all(Radius.circular(NymRadius.xl)),
        ),
        child: SizedBox(
          width: maxWidth,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (closeButton && !railed)
                Align(
                  alignment: AlignmentDirectional.centerEnd,
                  child: Padding(
                    padding: const EdgeInsetsDirectional.only(top: 4, end: 4),
                    child: IconButton(
                      key: const ValueKey('sheet-close'),
                      icon: const NymGlyph('close', size: 18),
                      tooltip: t('Close'),
                      onPressed: () => Navigator.of(context).maybePop(),
                    ),
                  ),
                )
              else
                const SizedBox(height: 8),
              Flexible(child: child),
            ],
          ),
        ),
      ),
    );
  }
}

Future<T?> showNymDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool barrierDismissible = true,
}) =>
    showDialog<T>(
      context: context,
      barrierDismissible: barrierDismissible,
      builder: (context) => KeyboardInset(child: Builder(builder: builder)),
    );

EdgeInsets textAreaScrollPadding(BuildContext context, int lines) =>
    EdgeInsets.fromLTRB(20, 20, 20,
        36 + MediaQuery.textScalerOf(context).scale(24) * (lines - 1));

class KeyboardInset extends StatelessWidget {
  const KeyboardInset({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: MediaQuery.removeViewInsets(
        context: context,
        removeBottom: true,
        child: child,
      ),
    );
  }
}
