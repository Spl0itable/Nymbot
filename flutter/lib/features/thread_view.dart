import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

class ThreadView extends CustomScrollView {
  const ThreadView({
    super.key,
    super.controller,
    super.physics,
    super.keyboardDismissBehavior,
    super.center,
    super.anchor,
    super.slivers,
  });

  @override
  Widget buildViewport(BuildContext context, ViewportOffset offset,
          AxisDirection axisDirection, List<Widget> slivers) =>
      _ThreadViewport(
        axisDirection: axisDirection,
        offset: offset,
        center: center,
        anchor: anchor,
        clipBehavior: clipBehavior,
        slivers: slivers,
      );
}

class _ThreadViewport extends Viewport {
  _ThreadViewport({
    super.axisDirection,
    required super.offset,
    super.center,
    super.anchor,
    super.clipBehavior,
    super.slivers,
  });

  @override
  RenderViewport createRenderObject(BuildContext context) => _RenderThreadViewport(
        axisDirection: axisDirection,
        crossAxisDirection: Viewport.getDefaultCrossAxisDirection(context, axisDirection),
        anchor: anchor,
        offset: offset,
        clipBehavior: clipBehavior,
      );
}

class _RenderThreadViewport extends RenderViewport {
  _RenderThreadViewport({
    super.axisDirection,
    required super.crossAxisDirection,
    required super.offset,
    super.anchor,
    super.clipBehavior,
  });

  @override
  double scrollOffsetOf(RenderSliver child, double scrollOffsetWithinChild) =>
      super.scrollOffsetOf(child, scrollOffsetWithinChild) + anchor * size.height;
}
