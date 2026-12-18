import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

const double kNarrowMaxWidth = 720;
const double kSidebarWidth = 288;
const double kReadingWidth = 800;
const double kReadingGutter = 12;
const double kChatMinWidth = 480;

bool desktopLayout(BuildContext context) =>
    MediaQuery.sizeOf(context).width > kNarrowMaxWidth;

MouseTracker get mouseTracker => RendererBinding.instance.mouseTracker;

bool _mouseSeen = false;

bool pointerIsMouse(TargetPlatform platform, {required bool mouseSeen}) =>
    mouseSeen ||
    switch (platform) {
      TargetPlatform.macOS || TargetPlatform.windows || TargetPlatform.linux => true,
      _ => false,
    };

bool mousePointer() {
  if (!_mouseSeen && mouseTracker.mouseIsConnected) _mouseSeen = true;
  return pointerIsMouse(defaultTargetPlatform, mouseSeen: _mouseSeen);
}

@visibleForTesting
void forgetMouse() => _mouseSeen = false;

double paneWidth(BuildContext context) =>
    context.dependOnInheritedWidgetOfExactType<_PaneWidth>()?.width ??
    MediaQuery.sizeOf(context).width;

double readingInset(BuildContext context) => math.max(
    kReadingGutter, (paneWidth(context) - kReadingWidth) / 2);

double readingColumn(BuildContext context) =>
    math.max(0, paneWidth(context) - 2 * readingInset(context));

class ReadingColumn extends StatelessWidget {
  const ReadingColumn({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Center(
        heightFactor: 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: kReadingWidth),
          child: child,
        ),
      );
}

class PaneWidthScope extends StatelessWidget {
  const PaneWidthScope({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) => _PaneWidth(
          width: box.hasBoundedWidth ? box.maxWidth : MediaQuery.sizeOf(context).width,
          child: child,
        ),
      );
}

class _PaneWidth extends InheritedWidget {
  const _PaneWidth({required this.width, required super.child});

  final double width;

  @override
  bool updateShouldNotify(_PaneWidth old) => old.width != width;
}
