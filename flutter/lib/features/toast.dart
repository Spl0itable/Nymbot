import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import 'i18n/i18n.dart';

const double _maxCard = 460;
const double _edge = 12;

class ToastHost extends StatefulWidget {
  const ToastHost({super.key, required this.child});

  final Widget child;

  @override
  State<ToastHost> createState() => _ToastHostState();
}

class _ToastHostState extends State<ToastHost> {
  final _stage = GlobalKey<ScaffoldMessengerState>();

  @override
  Widget build(BuildContext context) => Stack(
        fit: StackFit.expand,
        children: [
          _ToastMessenger(stage: _stage, child: widget.child),
          _ToastGate(
            child: _ToastStage(
              key: _stage,
              child: const Scaffold(
                backgroundColor: Colors.transparent,
                primary: false,
                body: SizedBox.shrink(),
              ),
            ),
          ),
        ],
      );
}

class _ToastMessenger extends ScaffoldMessenger {
  const _ToastMessenger({required this.stage, required super.child});

  final GlobalKey<ScaffoldMessengerState> stage;

  @override
  ScaffoldMessengerState createState() => _ToastMessengerState();
}

class _ToastMessengerState extends ScaffoldMessengerState {
  ScaffoldMessengerState? get _stage => (widget as _ToastMessenger).stage.currentState;

  @override
  ScaffoldFeatureController<SnackBar, SnackBarClosedReason> showSnackBar(SnackBar snackBar,
          {AnimationStyle? snackBarAnimationStyle}) =>
      _stage?.showSnackBar(snackBar, snackBarAnimationStyle: snackBarAnimationStyle) ??
      super.showSnackBar(snackBar, snackBarAnimationStyle: snackBarAnimationStyle);

  @override
  void clearSnackBars() => _stage?.clearSnackBars();

  @override
  void hideCurrentSnackBar({SnackBarClosedReason reason = SnackBarClosedReason.hide}) =>
      _stage?.hideCurrentSnackBar(reason: reason);

  @override
  void removeCurrentSnackBar({SnackBarClosedReason reason = SnackBarClosedReason.remove}) =>
      _stage?.removeCurrentSnackBar(reason: reason);
}

class _ToastStage extends ScaffoldMessenger {
  const _ToastStage({super.key, required super.child});

  @override
  ScaffoldMessengerState createState() => _ToastStageState();
}

class _ToastStageState extends ScaffoldMessengerState with WidgetsBindingObserver {
  double? _width;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final width = MediaQuery.sizeOf(context).width;
    if (_width != null && _width != width) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) removeCurrentSnackBar();
      });
    }
    _width = width;
  }

  @override
  ScaffoldFeatureController<SnackBar, SnackBarClosedReason> showSnackBar(SnackBar snackBar,
      {AnimationStyle? snackBarAnimationStyle}) {
    final media = context.getInheritedWidgetOfExactType<MediaQuery>()!.data;
    final fit = _fit(snackBar, media);
    return super.showSnackBar(
      SnackBar(
        key: snackBar.key,
        content: snackBar.content,
        backgroundColor: snackBar.backgroundColor,
        elevation: snackBar.elevation,
        behavior: SnackBarBehavior.floating,
        margin: fit.margin,
        shape: snackBar.shape,
        action: snackBar.action,
        actionOverflowThreshold: fit.stacked ? 0 : 1,
        duration: snackBar.duration,
        persist: snackBar.persist,
        onVisible: snackBar.onVisible,
        dismissDirection: snackBar.dismissDirection,
      ),
      snackBarAnimationStyle:
          snackBarAnimationStyle ?? (media.disableAnimations ? AnimationStyle.noAnimation : null),
    );
  }

  ({EdgeInsets margin, bool stacked}) _fit(SnackBar bar, MediaQueryData media) {
    final room = media.size.width - media.padding.horizontal;
    final most = math.max(0.0, math.min(_maxCard, room - _edge * 2));
    double wide(String text, TextStyle? style) {
      final painter = TextPainter(
          text: TextSpan(text: text, style: style),
          textScaler: media.textScaler,
          textDirection: TextDirection.ltr)
        ..layout();
      final w = painter.width;
      painter.dispose();
      return w;
    }

    final theme = Theme.of(context);
    final content = bar.content;
    final text = switch (content) {
      UiText(:final data) => I18n.relive(data),
      Text(:final data?) => data,
      _ => null,
    };
    final act = bar.action == null ? 0.0 : wide(bar.action!.label, theme.textTheme.labelLarge) + 48;
    final stacked = act > most / 2;
    final own = text == null
        ? most
        : wide(text, theme.snackBarTheme.contentTextStyle) + 18 + (act > 0 && !stacked ? act : 16);
    final card = stacked ? most : math.min(most, own.ceilToDouble());
    final anchor = _ToastAnchorState.rect(media.size);
    final mid = anchor == null ? room / 2 : anchor.center.dx - media.padding.left;
    final left = (mid - card / 2).clamp(_edge, math.max(_edge, room - _edge - card)).toDouble();
    final keys = media.viewInsets.bottom;
    final floor = media.size.height - (keys > 0 ? keys : media.viewPadding.bottom);
    final lift = anchor == null ? 0.0 : math.max(0.0, floor - anchor.top);
    return (
      margin: EdgeInsets.fromLTRB(left, 24, math.max(0, room - left - card), lift + _edge),
      stacked: stacked
    );
  }
}

class ToastAnchor extends StatefulWidget {
  const ToastAnchor({super.key, required this.child});

  final Widget child;

  @override
  State<ToastAnchor> createState() => _ToastAnchorState();
}

class _ToastAnchorState extends State<ToastAnchor> {
  static _ToastAnchorState? _held;

  static Rect? rect(Size screen) {
    final it = _held;
    if (it == null || !it.mounted || !(it._route?.isCurrent ?? true)) return null;
    final box = it.context.findRenderObject();
    if (box is! RenderBox || !box.attached || !box.hasSize || box.size.isEmpty) return null;
    final at = box.localToGlobal(Offset.zero) & box.size;
    return at.top > screen.height / 3 && at.top < screen.height ? at : null;
  }

  ModalRoute<Object?>? _route;

  @override
  void initState() {
    super.initState();
    _held = this;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _route = ModalRoute.of(context);
  }

  @override
  void dispose() {
    if (identical(_held, this)) _held = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class _ToastGate extends SingleChildRenderObjectWidget {
  const _ToastGate({required super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderToastGate();
}

class _RenderToastGate extends RenderProxyBox {
  @override
  bool hitTest(BoxHitTestResult result, {required Offset position}) {
    final probe = BoxHitTestResult();
    super.hitTest(probe, position: position);
    if (!probe.path.any((e) => e.target is RenderPhysicalShape)) return false;
    return super.hitTest(result, position: position);
  }
}
