import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../core/utils/cut_text.dart';
import '../services/doc_library.dart';
import '../services/wire_limits.dart';
import '../app.dart';
import '../core/crypto/keys.dart';
import '../core/theme/theme.dart';
import '../models/conversation.dart';
import '../models/memory.dart';
import '../models/workspace.dart';
import '../services/attachments.dart';
import 'clipboard_image_paste.dart';
import '../services/background_jobs.dart';
import '../services/backup.dart';
import '../services/share_file.dart';
import '../services/chat_engine.dart';
import '../services/dev_contact.dart';
import '../services/dictation.dart';
import '../services/gifts.dart';
import '../services/git_review.dart';
import '../services/plan.dart';
import '../services/pr_watch.dart';
import '../services/incoming.dart';
import '../services/mentions.dart';
import '../services/picture_edit.dart';
import '../services/spend_caps.dart';
import '../services/transcript.dart';
import '../services/voice.dart';
import '../state/app_controller.dart';
import '../state/transcript_book.dart';
import 'artifact_screen.dart';
import 'tasks_pane.dart';
import 'transcript_sheet.dart';
import 'caps_sheet.dart';
import 'conv_badge.dart';
import 'credit_notes.dart';
import 'code_frame.dart';
import 'dictation_wave.dart';
import 'doc_tray.dart';
import 'compose_controller.dart';
import 'sheets/bots_sheet.dart';
import 'sheets/compare_sheet.dart';
import 'sheets/connectors_sheet.dart';
import 'sheets/context_sheet.dart';
import 'progress_lines.dart';
import 'research_view.dart';
import 'run_card.dart';
import 'team_view.dart';
import 'share_chat_sheet.dart';
import 'share_target_sheet.dart';
import 'shared_chat_screen.dart';
import 'sticky_avatar.dart';
import '../services/research.dart';
import '../services/rewind.dart';
import 'run_output.dart';
import 'sheets/help_sheet.dart';
import 'sheets/schedules_sheet.dart';
import 'sheets/wallet_sheet.dart';
import 'sheets/workspaces_sheet.dart';
import 'sheets/sheet.dart';
import 'command_palette.dart';
import 'delete_account.dart';
import 'desktop_layout.dart';
import 'duo_rail.dart';
import 'label_button.dart';
import 'command_sheet.dart';
import 'markdown_body.dart';
import 'media_viewer.dart';
import 'motion.dart';
import 'mention_suggestions.dart';
import 'message_bubble.dart';
import 'notice_banner.dart';
import 'nym_avatar.dart';
import 'nym_icons.dart';
import 'sheets/about_sheet.dart';
import 'sheets/anon_sheet.dart';
import 'sheets/api_sheet.dart';
import 'sheets/artifact_library_sheet.dart';
import 'sheets/appearance_sheet.dart';
import 'sheets/credits_sheet.dart';
import 'sheets/gift_sheet.dart';
import 'sheets/identity_sheet.dart';
import 'sheets/library_sheets.dart';
import 'sheets/memory_sheet.dart';
import 'sheets/models_sheet.dart';
import 'sheets/personas_sheet.dart';
import 'sheets/prompts_sheet.dart';
import 'sheets/skills_sheet.dart';
import '../services/skills.dart';
import 'sheets/repos_sheet.dart';
import 'rewind_dialog.dart';
import 'toast.dart';
import 'toolbar.dart';
import 'tour.dart';
import 'i18n/i18n.dart';
import 'purchase_policy.dart';
import 'nym_glyph.dart';
import 'thread_view.dart';

String supportSendError(ContactOutcome outcome, {required bool connected}) {
  if (outcome == ContactOutcome.tooLong) {
    return t('That is over 2000 characters. Shorten it and send it again.');
  }
  if (!connected) return t('Not connected to a relay. Try again once connected.');
  if (outcome == ContactOutcome.refused) {
    return t('No relay took the message. Try again.');
  }
  return t('Could not send the message. Try again.');
}

class _ThreadScroll extends ScrollController {
  @override
  ScrollPosition createScrollPosition(ScrollPhysics physics,
          ScrollContext context, ScrollPosition? oldPosition) =>
      _ThreadPosition(
        physics: physics,
        context: context,
        initialPixels: initialScrollOffset,
        keepScrollOffset: keepScrollOffset,
        oldPosition: oldPosition,
        debugLabel: debugLabel,
      );
}

class _ThreadPosition extends ScrollPositionWithSingleContext {
  _ThreadPosition({
    required super.physics,
    required super.context,
    super.initialPixels,
    super.keepScrollOffset,
    super.oldPosition,
    super.debugLabel,
  });

  double? holdEnd;

  @override
  bool correctForNewDimensions(
      ScrollMetrics oldPosition, ScrollMetrics newPosition) {
    final end = newPosition.maxScrollExtent;
    final hold = holdEnd != null && (pixels - holdEnd!).abs() < 0.5;
    holdEnd = null;
    if ((hold ||
            oldPosition.viewportDimension != newPosition.viewportDimension &&
                oldPosition.extentAfter < 1) &&
        (pixels - end).abs() > 0.01) {
      correctPixels(end);
      return false;
    }
    return super.correctForNewDimensions(oldPosition, newPosition);
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  static const double _titleRoom = 280;
  static const double _tasksBadgeRoom = 36;
  final _scaffoldKey = GlobalKey<ScaffoldState>();
  final _drawerKey = GlobalKey<_ChatDrawerState>();
  static const _sidebarHiddenKey = 'sidebarHidden';
  bool _drawerOpen = false;
  bool _sidebarHidden = false;
  // Styles markdown in the composer as you type.
  final _input = MarkdownEditingController();
  late final _inputFocus = FocusNode(onKeyEvent: _composerKey);
  final _inputScroll = ScrollController();
  final _scroll = _ThreadScroll();
  final _voice = Voice();
  final _keys = <String, GlobalKey>{};
  final _draftKey = GlobalKey();
  ChatTurn? _draftTurn;
  bool _followDraft = false;

  String _suggestTerm = '';
  bool _hasText = false;
  bool _inputEmpty = true;

  /// Previous composer text, so a paste can be told from typing by its size.
  String _lastInput = '';
  String? _highlighted;

  /// Only one message's action row is open at a time.
  String? _openActions;
  final ValueNotifier<bool> _atBottom = ValueNotifier(true);
  bool _mouse = false;
  bool _makerLookup = false;
  String? _findTerm;
  int _findAt = 0;
  bool _followingUp = false;
  String? _shownConv;
  int _settling = 0;
  String? _revealId;
  final ValueNotifier<int> _revealAt = ValueNotifier<int>(0);
  Timer? _revealTimer;
  Completer<void>? _revealDone;
  String? _dictation;
  Conversation? _dictateChat;
  DateTime? _dictateFrom;
  Timer? _dictateTick;
  DictationMeter? _meter;
  Timer? _levelTick;

  AppController? _app;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _mouse = mousePointer();
    _sidebarHidden = AppScope.read(context).store.getBool(_sidebarHiddenKey);
    mouseTracker.addListener(_mouseChanged);
    _scroll.addListener(() {
      if (!_scroll.hasClients) return;
      final near = _scroll.position.maxScrollExtent - _scroll.offset < 140;
      _atBottom.value = near;
    });
    _input.addListener(() {
      final empty = _input.text.trim().isEmpty;
      if (empty != _inputEmpty) setState(() => _inputEmpty = empty);
      if (!empty && mounted) AppScope.read(context).composing();
    });
    _voice.addListener(() => setState(() {}));
    RunOutputs.toComposer.addListener(_takeRunOutput);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final app = AppScope.read(context);
      final conv = app.current;
      if (conv != null) _input.setMarkdown(app.store.draft(conv.id));
      app.onCapPrompt = _capPrompt;
      app.onRepoNotice = _repoNotice;
      app.onGiveBack = (merge) {
        if (!mounted) return;
        _input.setMarkdown(merge(_input.markdown));
        _edited();
      };
      app.onOpen = (from, to) {
        if (!mounted) return;
        if (from != null) unawaited(app.store.setDraft(from, _input.markdown));
        _input.setMarkdown(app.store.draft(to));
        _lastInput = _input.text;
        setState(() => _hasText = _input.text.trim().isNotEmpty);
      };
      app.onBackgroundPrompt = _backgroundPrompt;
      app.onSteerMissed = (text, conv) async =>
          mounted ? await offerAsMessage(context) : null;
      app.onBuy = () {
        if (mounted) unawaited(showCreditsSheet(context));
      };
      app.wallet.say = (text) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: UiText(text)));
      };
      unawaited(Incoming.listen(_incoming));
      _focusComposer();
      tourRequests.addListener(_startTour);
      _maybeTour();
    });
  }

  OverlayEntry? _tourEntry;
  bool _tourDrawerWas = false;
  bool _tourSidebarWas = false;

  Timer? _tourTimer;
  int _tourTries = 0;

  void _maybeTour() {
    final app = AppScope.read(context);
    if (!app.tourDue) return;
    app.tourDue = false;
    if (!tourAutoStarts || app.settings.tutorialSeen) return;
    final sync = app.firstSync;
    _tourTimer = Timer(Duration(milliseconds: sync == null ? 900 : 8000), _tryTour);
    if (sync != null) {
      unawaited(sync.then((_) {
        if (!mounted || _tourTimer?.isActive != true) return;
        _tourTimer?.cancel();
        _tryTour();
      }, onError: (Object _) {}));
    }
  }

  void _tryTour() {
    _tourTimer = null;
    if (!mounted || _tourEntry != null) return;
    if (AppScope.read(context).settings.tutorialSeen) return;
    if (ModalRoute.of(context)?.isCurrent ?? true) {
      _startTour();
      return;
    }
    if (++_tourTries < 40) _tourTimer = Timer(const Duration(milliseconds: 1500), _tryTour);
  }

  void _startTour() {
    if (!mounted || _tourEntry != null) return;
    final overlay = Overlay.maybeOf(context, rootOverlay: true);
    if (overlay == null) return;
    _tourDrawerWas = _scaffoldKey.currentState?.isDrawerOpen ?? false;
    _tourSidebarWas = _sidebarHidden;
    final entry = OverlayEntry(
      builder: (_) => TourOverlay(root: context, setDrawer: _tourDrawer, onDone: _endTour),
    );
    _tourEntry = entry;
    overlay.insert(entry);
  }

  Future<void> _tourDrawer(bool open) async {
    if (!mounted) return;
    if (desktopLayout(context)) {
      if (open && _sidebarHidden) {
        setState(() => _sidebarHidden = false);
        await Future<void>.delayed(const Duration(milliseconds: 60));
      }
      return;
    }
    final scaffold = _scaffoldKey.currentState;
    if (scaffold == null || scaffold.isDrawerOpen == open) return;
    if (open) {
      scaffold.openDrawer();
    } else {
      scaffold.closeDrawer();
    }
    await Future<void>.delayed(const Duration(milliseconds: 320));
  }

  void _endTour() {
    _tourEntry?.remove();
    _tourEntry = null;
    if (!mounted) return;
    if (desktopLayout(context)) {
      if (_sidebarHidden != _tourSidebarWas) setState(() => _sidebarHidden = _tourSidebarWas);
    } else {
      final scaffold = _scaffoldKey.currentState;
      if (scaffold != null && scaffold.isDrawerOpen != _tourDrawerWas) {
        if (_tourDrawerWas) {
          scaffold.openDrawer();
        } else {
          scaffold.closeDrawer();
        }
      }
    }
    unawaited(AppScope.read(context).markTutorialSeen());
  }

  void _focusComposer() {
    if (!mounted || !desktopLayout(context) || !mousePointer()) return;
    if (!(ModalRoute.of(context)?.isCurrent ?? true)) return;
    _inputFocus.requestFocus();
  }

  void _toggleSidebar() {
    if (!desktopLayout(context)) {
      final scaffold = _scaffoldKey.currentState;
      if (scaffold == null) return;
      if (scaffold.isDrawerOpen) {
        scaffold.closeDrawer();
      } else {
        scaffold.openDrawer();
      }
      return;
    }
    _holdBottom();
    setState(() => _sidebarHidden = !_sidebarHidden);
    unawaited(AppScope.read(context).store.setBool(_sidebarHiddenKey, _sidebarHidden));
  }

  double _tasksRoom() {
    final width = MediaQuery.sizeOf(context).width;
    return desktopLayout(context) && !_sidebarHidden ? width - kSidebarWidth - 1 : width;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final app = AppScope.read(context);
    if (!identical(app, _app)) {
      _app?.modelNote.removeListener(_sayModel);
      app.modelNote.addListener(_sayModel);
      _app?.landed.removeListener(_replyLanded);
      app.landed.addListener(_replyLanded);
    }
    _app = app;
  }

  void _replyLanded() {
    final app = _app;
    final got = app?.landed.value;
    if (app == null || got == null || !mounted) return;
    unawaited(_landed(app, got.conv));
  }

  void _sayModel() {
    final text = _app?.modelNote.value;
    if (text == null) return;
    final tier = _app?.modelNote.add;
    if (tier == null || creditPurchasesDisabled) {
      _say(text);
      return;
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(
        persist: false,
        content: UiText(text),
        duration: const Duration(seconds: 6),
        action: SnackBarAction(
          label: addCreditsLabel(tier),
          onPressed: () => unawaited(showCreditsSheet(context, tier: tier)),
        ),
      ));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.hidden) _app?.onScreen(false);
    if (state != AppLifecycleState.resumed) {
      unawaited(_app?.store.flushDrafts());
      return;
    }
    _app?.onScreen(true);
    unawaited(_app?.resumed());
  }

  Future<void> _incoming(IncomingItem item) async {
    if (!mounted) return;
    final app = AppScope.read(context);
    final url = item.url;
    if (url != null) {
      switch (Incoming.kindOf(url)) {
        case 'bot':
          await showAddBot(context, prefill: url);
        case 'chat':
          await showSharedChat(context, url);
        case 'gift':
          await showRedeemGiftSheet(context, prefill: url);
        case 'open':
          break;
        default:
          _say(t('That link is not one Nymbot can open.'));
      }
      return;
    }
    final target = await showShareTargetSheet(context, app,
        text: item.text ?? '', files: item.files.length);
    if (target == null || !mounted) return;
    final chosen = target.conversation;
    if (chosen != null && app.conversations.any((c) => c.id == chosen.id)) {
      if (app.current?.id != chosen.id) await app.open(chosen);
    } else if (app.current == null || app.messages.isNotEmpty) {
      await app.newConversation();
    }
    if (!mounted) return;
    final text = item.text?.trim() ?? '';
    if (text.isNotEmpty) {
      _insert(text);
      _edited();
    }
    if (item.files.isNotEmpty) {
      final into = app.current?.id;
      final picked = await Attachments.intake(item.files);
      if (into != null) app.attachTo(into, picked.files, upload: true);
      if (picked.problems.isNotEmpty) {
        _say(t('Could not attach: {names}',
            {'names': picked.problems.join('; ')}));
      }
    }
    if (mounted) _inputFocus.requestFocus();
  }

  Future<void> _toggleDictation() async {
    if (_dictation == 'recording') return _finishDictation();
    if (_dictation != null) return;
    _dictateChat = AppScope.read(context).current;
    setState(() => _dictation = 'starting');
    try {
      await Dictation.start();
    } on PlatformException catch (e) {
      if (!mounted) return;
      setState(() => _dictation = null);
      _say(e.code == 'denied'
          ? t('The microphone is blocked. Allow it for Nymbot in your device '
              'settings, then try again.')
          : t('The microphone could not be started.'));
      return;
    } catch (_) {
      if (!mounted) return;
      setState(() => _dictation = null);
      _say(t('The microphone could not be started.'));
      return;
    }
    if (!mounted) return;
    if (_dictation != 'starting') {
      await Dictation.cancel();
      return;
    }
    _dictateFrom = DateTime.now();
    _dictateTick?.cancel();
    _dictateTick = Timer.periodic(const Duration(milliseconds: 500), (_) {
      if (!mounted) return;
      if (DateTime.now().difference(_dictateFrom!) >= Dictation.limit) {
        _say(t('That is the two-minute limit for one clip, so it stopped there.'));
        unawaited(_finishDictation());
        return;
      }
      setState(() {});
    });
    setState(() => _dictation = 'recording');
    unawaited(SemanticsService.sendAnnouncement(
        View.of(context), t('Recording'), Directionality.of(context)));
    _startLevels();
  }

  void _startLevels() {
    _levelTick?.cancel();
    final meter = DictationMeter();
    _meter = meter;
    var busy = false;
    var misses = 0;
    _levelTick = Timer.periodic(DictationMeter.interval, (timer) async {
      if (busy) return;
      busy = true;
      final level = await Dictation.level();
      busy = false;
      if (!mounted || _meter != meter || _dictation != 'recording') return;
      final wasQuiet = meter.noSound;
      meter.add(level);
      if (level == null) {
        misses++;
        if (misses >= 10 && !meter.metering) timer.cancel();
        return;
      }
      misses = 0;
      if (meter.noSound && !wasQuiet) {
        unawaited(SemanticsService.sendAnnouncement(
            View.of(context),
            t('No sound is coming in. Check your microphone.'),
            Directionality.of(context)));
      }
      setState(() {});
    });
  }

  void _stopLevels() {
    _levelTick?.cancel();
    _levelTick = null;
  }

  Future<void> _cancelDictation() async {
    _dictateTick?.cancel();
    _stopLevels();
    _meter = null;
    final was = _dictation;
    setState(() => _dictation = null);
    await Dictation.cancel();
    if (was != null) _say(t('Dictation canceled.'));
  }

  Future<void> _finishDictation() async {
    if (_dictation != 'recording') return;
    _dictateTick?.cancel();
    _stopLevels();
    final silent = _meter?.silentClip ?? false;
    _meter = null;
    final from = _dictateChat ?? AppScope.read(context).current;
    _dictateChat = null;
    setState(() => _dictation = 'sending');
    void settle(String? message) {
      if (!mounted) return;
      setState(() => _dictation = null);
      if (message != null) _say(message);
    }

    Uint8List? audio;
    try {
      audio = await Dictation.stop();
    } catch (_) {
      audio = null;
    }
    if (!mounted || _dictation != 'sending') return;
    if (silent) {
      settle(t('No sound was picked up, so nothing was sent. Check your '
          'microphone and try again.'));
      return;
    }
    if (audio == null || audio.isEmpty) {
      settle(t('Nothing was recorded.'));
      return;
    }
    if (audio.length > Dictation.maxBytes) {
      settle(t('That clip is too long. Dictation takes up to two minutes at a time.'));
      return;
    }
    final app = AppScope.read(context);
    final heard = await app.transcribe(audio, conv: from);
    if (!mounted || _dictation != 'sending') return;
    final error = heard.error;
    if (error != null) {
      settle(error);
      return;
    }
    final said = heard.text ?? '';
    if (said.isEmpty) {
      settle(t('Nothing was heard. Try again a little closer to the microphone.'));
      return;
    }
    settle(null);
    if (from == null) return;
    await app.dictated(from, said);
    if (mounted && app.current?.id == from.id) _inputFocus.requestFocus();
  }

  Widget _dictationStrip(BuildContext context) {
    final theme = Theme.of(context);
    final sending = _dictation == 'sending';
    final spent = _dictateFrom == null
        ? Duration.zero
        : DateTime.now().difference(_dictateFrom!);
    String clock(Duration d) {
      final seconds = d.isNegative ? 0 : d.inSeconds;
      return '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
    }

    final left = Dictation.limit - spent + const Duration(milliseconds: 999);
    final meter = sending ? null : _meter;
    final quiet = meter != null && meter.noSound;
    return Padding(
      key: const ValueKey('dictation-strip'),
      padding: const EdgeInsets.only(bottom: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              NymGlyph('mic', size: 16, color: Theme.of(context).danger),
              const SizedBox(width: 6),
              Expanded(
                child: Semantics(
                  liveRegion: sending,
                  child: Text(
                    sending
                        ? t('Transcribing…')
                        : t('Listening… {time}', {'time': clock(spent)}),
                    style: const TextStyle(fontSize: NymType.sm),
                  ),
                ),
              ),
              if (!sending)
                Text(
                  t('{time} left', {'time': clock(left)}),
                  key: const ValueKey('dictation-left'),
                  style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
                ),
            ],
          ),
          if (meter != null && meter.metering)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: DictationWave(
                key: const ValueKey('dictation-wave'),
                levels: meter.levels,
                quiet: quiet,
              ),
            ),
          if (quiet)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                t('No sound is coming in. Check your microphone.'),
                key: const ValueKey('dictation-hint'),
                style: TextStyle(fontSize: NymType.sm, color: Theme.of(context).danger),
              ),
            ),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 8,
            children: [
              TextButton(onPressed: _cancelDictation, child: Text(t('Cancel'))),
              if (!sending)
                FilledButton(
                  onPressed: _finishDictation,
                  child: Text(t('Stop and transcribe')),
                ),
            ],
          ),
        ],
      ),
    );
  }

  void _takeRunOutput() {
    final text = RunOutputs.toComposer.value;
    if (text == null) return;
    RunOutputs.toComposer.value = null;
    _insert(text);
    _inputFocus.requestFocus();
  }

  void _insert(String text) {
    final draft = _input.markdown.trim();
    final skill = RegExp(r'^/\S+ $').hasMatch(text);
    _input.setMarkdown(draft.isEmpty
        ? text
        : skill
            ? '$text${draft.replaceFirst(RegExp(r'^/\S+\s*'), '')}'
            : '$draft\n\n$text');
  }

  @override
  void dispose() {
    tourRequests.removeListener(_startTour);
    _tourTimer?.cancel();
    _tourEntry?.remove();
    _tourEntry = null;
    _app?.modelNote.removeListener(_sayModel);
    _app?.landed.removeListener(_replyLanded);
    RunOutputs.toComposer.removeListener(_takeRunOutput);
    Incoming.stop();
    WidgetsBinding.instance.removeObserver(this);
    mouseTracker.removeListener(_mouseChanged);
    final app = _app;
    final conv = app?.current;
    if (app != null && conv != null) {
      unawaited(app.store.setDraft(conv.id, _input.markdown));
    }
    _stopReveal();
    _dictateTick?.cancel();
    _stopLevels();
    if (_dictation != null) unawaited(Dictation.cancel());
    _input.dispose();
    _inputFocus.dispose();
    _inputScroll.dispose();
    _scroll.dispose();
    _atBottom.dispose();
    _revealAt.dispose();
    _voice.dispose();
    super.dispose();
  }

  void _mouseChanged() {
    final mouse = mousePointer();
    if (mouse == _mouse) return;
    _mouse = mouse;
    if (mounted) setState(() {});
    if (!mounted || !mouse) return;
    _holdBottom();
  }

  void _holdBottom() {
    if (!_atBottom.value || !_scroll.hasClients) return;
    final position = _scroll.position;
    if (position is! _ThreadPosition) return;
    position.holdEnd = position.pixels;
    WidgetsBinding.instance.addPostFrameCallback((_) => position.holdEnd = null);
  }

  void _setTasksOpen(bool open) {
    if (_tasksOpen == open) return;
    _holdBottom();
    setState(() => _tasksOpen = open);
  }

  void _toBottom({bool animate = true}) {
    _settling++;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      if (animate && !reducedMotion(context)) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      } else {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  void _settleBottom(int token, int tries) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || token != _settling || !_scroll.hasClients) return;
      final end = _scroll.position.maxScrollExtent;
      if ((_scroll.offset - end).abs() > 0.5) _scroll.jumpTo(end);
      if (tries > 0) _settleBottom(token, tries - 1);
    });
    WidgetsBinding.instance.scheduleFrame();
  }

  void _openedChat() {
    _openActions = null;
    _stopReveal();
    _settleBottom(++_settling, 8);
    WidgetsBinding.instance.addPostFrameCallback((_) => _focusComposer());
  }

  void _toggleActions(String id) {
    final opening = _openActions != id;
    setState(() => _openActions = opening ? id : null);
    if (!opening) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = _keys[id]?.currentContext;
      if (!mounted || ctx == null) return;
      Scrollable.ensureVisible(ctx,
          alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
          duration: reducedMotion(context)
              ? Duration.zero
              : const Duration(milliseconds: 180));
    });
  }

  void _stopReveal() {
    _revealTimer?.cancel();
    _revealTimer = null;
    _revealId = null;
    final done = _revealDone;
    _revealDone = null;
    if (done != null && !done.isCompleted) done.complete();
  }

  Future<void> _typeOut(ChatMessage reply) {
    _stopReveal();
    final done = _revealDone = Completer<void>();
    final length = reply.content.length;
    final step = math.max(2, (length / 90).round());
    setState(() {
      _revealId = reply.id;
      _revealAt.value = 0;
    });
    _revealTimer = Timer.periodic(const Duration(milliseconds: 12), (_) {
      if (!mounted || _revealId != reply.id) {
        _stopReveal();
        return;
      }
      final next = _revealAt.value + step;
      if (next >= length) {
        setState(_stopReveal);
        return;
      }
      _revealAt.value = next;
    });
    return done.future;
  }

  final Set<String> _landedIds = {};

  Future<void> _landed(AppController app, String? asked) async {
    final last = app.current?.id == asked && app.messages.isNotEmpty
        ? app.messages.last
        : null;
    final reply = last != null && last.role == ChatRole.bot && _landedIds.add(last.id)
        ? last
        : null;
    if (reply != null &&
        app.settings.typewriter &&
        !app.streamedReplies.contains(reply.id) &&
        reply.content.length < 12000) {
      await _typeOut(reply);
    }
    if (!mounted) return;
    announceReply(app.settings);
    if (app.settings.autoSpeak && reply != null && app.current?.id == asked) {
      await _voice.speak(reply.id, shownContent(reply),
          rate: app.settings.speechRate,
          voice: app.settings.voiceUri,
          language: Voice.languageFor(reply.content, I18n.lang));
    }
  }

  void _toReply() {
    if (!mounted) return;
    final messages = AppScope.read(context).messages;
    if (messages.isEmpty || messages.last.role != ChatRole.bot) {
      _toBottom();
      return;
    }
    final id = messages.last.id;
    WidgetsBinding.instance.addPostFrameCallback((_) => _alignTop(id, 4));
  }

  double? _topOf(GlobalKey? key) {
    final box = key?.currentContext?.findRenderObject();
    final viewport = box == null ? null : RenderAbstractViewport.maybeOf(box);
    if (box == null || viewport == null) return null;
    final position = _scroll.position;
    return (viewport.getOffsetToReveal(box, 0).offset - 8)
        .clamp(position.minScrollExtent, position.maxScrollExtent);
  }

  void _alignTop(String id, int tries) {
    if (!mounted || !_scroll.hasClients) return;
    final top = _topOf(_keys[id]);
    if (top == null) {
      if (tries <= 0) return;
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
      WidgetsBinding.instance
          .addPostFrameCallback((_) => _alignTop(id, tries - 1));
      return;
    }
    if (reducedMotion(context)) {
      _scroll.jumpTo(top);
      return;
    }
    _scroll.animateTo(
      top,
      duration: const Duration(milliseconds: 250),
      curve: Curves.easeOut,
    );
  }

  void _trackDraft(AppController app) {
    final turn = app.turnOf(app.current);
    final shown = turn != null &&
        turn.team == null &&
        turn.research == null &&
        (turn.draft?.trim() ?? '').isNotEmpty;
    if (!shown) return;
    if (_draftTurn != turn) {
      _draftTurn = turn;
      _followDraft = _atBottom.value;
    }
    if (_followDraft) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _pinDraft());
    }
  }

  void _pinDraft() {
    if (!mounted || !_followDraft || !_scroll.hasClients) return;
    final top = _topOf(_draftKey);
    if (top == null || (top - _scroll.offset).abs() < 0.5) return;
    _scroll.jumpTo(top);
  }

  bool _threadScrolled(ScrollNotification n) {
    if (n.depth != 0) return false;
    final dragged = (n is ScrollStartNotification && n.dragDetails != null) ||
        (n is ScrollUpdateNotification && n.dragDetails != null) ||
        (n is OverscrollNotification && n.dragDetails != null);
    if (dragged ||
        (n is UserScrollNotification && n.direction != ScrollDirection.idle)) {
      _followDraft = false;
      _settling++;
    }
    if (dragged && _inputFocus.hasFocus) _inputFocus.unfocus();
    return false;
  }

  bool get _touchKeyboard => switch (Theme.of(context).platform) {
        TargetPlatform.iOS || TargetPlatform.android => true,
        _ => false,
      };

  void _say(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(content: UiText(text), duration: const Duration(seconds: 3)));
  }

  /// Shows an undoable notice for anything the app keeps on your behalf.
  void _sayUndo(String text, VoidCallback undo) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(
        persist: false,
        content: UiText(text),
        duration: const Duration(seconds: 8),
        action: SnackBarAction(label: t('Undo'), onPressed: undo),
      ));
  }

  /// Local commands: free and never sent anywhere.
  Future<bool> _localCommand(String text) async {
    final app = AppScope.read(context);
    final m = RegExp(r'^\?(\w+|8ball)\s*(.*)$', dotAll: true).firstMatch(text);
    if (m == null) return false;
    final cmd = m.group(1)!.toLowerCase();
    final arg = m.group(2)!.trim();
    if ((cmd == 'image' || cmd == 'video' || cmd == 'speak') &&
        RegExp(r'^off$', caseSensitive: false).hasMatch(arg)) {
      await app.setMediaModel(null);
      await app.note(t('Back to answering in words.'));
      return true;
    }
    if (app.freeOnly && paidOnlyCommand(cmd, arg)) {
      await offerCredits(context, anon: cmd == 'anon');
      return true;
    }
    if (cmd == 'research') {
      if (app.activeModel == null) {
        await app.note(Research.needsPro(), credit: const {'kind': 'pick'});
        return true;
      }
      if (arg.isNotEmpty) return false;
      if (!app.researchNext) app.toggleResearch();
      return true;
    }
    if (!BotCommands.isLocal(cmd)) return false;

    switch (cmd) {
      case 'help':
        await app.note(BotCommands.helpText());
        return true;
      case 'balance':
        await app.refreshBalance(announce: true);
        return true;
      case 'buy':
        await showCreditsSheet(context,
            credits: RegExp(r'^\d+$').hasMatch(arg) ? int.parse(arg) : null);
        return true;
      case 'model':
        if (RegExp(r'^off$', caseSensitive: false).hasMatch(arg)) {
          await app.setProModel(null);
          await app.note(t('Back to Standard auto-routing.'));
          return true;
        }
        await showModelsSheet(context, filter: arg);
        return true;
      case 'compare':
        await showCompareSheet(context, prefill: arg);
        return true;
      case 'schedule':
        await showSchedulesSheet(context, prefill: arg);
        return true;
      case 'ghost':
        await app.setEphemeral(!(app.current?.ephemeral ?? false));
        await app.note(app.current?.ephemeral == true
            ? t('Ghost chat. Nothing here is being kept.')
            : t('This chat is being kept again.'));
        return true;
      case 'bot':
        if (RegExp(r'^off$', caseSensitive: false).hasMatch(arg)) {
          await app.setBot(null);
          await app.note(t('Back to plain Nymbot.'));
          return true;
        }
        if (arg.isNotEmpty) {
          final hit = app.bots
              .where((b) => b.name.toLowerCase().contains(arg.toLowerCase()));
          if (hit.isNotEmpty) {
            await app.setBot(hit.first.id);
            await app.note(
                t('{name} is answering this chat.', {'name': hit.first.name}));
            return true;
          }
        }
        if (!context.mounted) return true;
        await showBotsSheet(context);
        if (arg.isNotEmpty) await app.note(t('No bot by that name.'));
        return true;
      case 'workspace':
        if (RegExp(r'^off$', caseSensitive: false).hasMatch(arg)) {
          await app.setWorkspace(null);
          await app.note(t('This chat is on its own again.'));
          return true;
        }
        if (arg.isNotEmpty) {
          final hit = app.workspaces.where(
              (w) => w.name.toLowerCase().contains(arg.toLowerCase()));
          if (hit.isNotEmpty) {
            await app.setWorkspace(hit.first.id);
            await app.note(t('This chat starts with that workspace.'));
            return true;
          }
        }
        if (!context.mounted) return true;
        await showWorkspacesSheet(context);
        if (arg.isNotEmpty) await app.note(t('No workspace by that name.'));
        return true;
      case 'git':
      case 'repo':
        return _gitCommand(app, arg);
      case 'anon':
        await showAnonSheet(context);
        return true;
      case 'gift':
        if (Gifts.codeOf(arg) != null) {
          await showRedeemGiftSheet(context, prefill: arg.trim());
        } else {
          await showGiftSheet(context);
        }
        return true;
      case 'transfer':
        final moved = await moveWholeBalance(context, app,
            prefill: pubkeyFrom(arg) == null ? '' : arg.trim());
        if (moved != null) await app.note(moved.message);
        return true;
      case 'persona':
        if (RegExp(r'^off$', caseSensitive: false).hasMatch(arg)) {
          await app.setPersona(null);
          await app.note(t('Persona cleared.'));
          return true;
        }
        if (arg.isNotEmpty) {
          for (final p in app.personas) {
            if (p.name.toLowerCase().contains(arg.toLowerCase())) {
              await app.setPersona(p.id);
              await app.note(t('Persona set to {name}.', {'name': p.name}));
              return true;
            }
          }
        }
        await showPersonasSheet(context);
        return true;
      case 'system':
        if (arg.isNotEmpty) {
          await app.setSystemPrompt(arg);
          await app.note(t('Custom instructions saved for this chat.'));
          return true;
        }
        await showSystemPromptSheet(context);
        return true;
      case 'skills':
        final run = await showSkillsSheet(context, filter: arg);
        if (run != null) {
          _input.setMarkdown(run);
          setState(() => _suggestTerm = '');
        }
        return true;
      case 'prompt':
        final picked = await showPromptsSheet(context, filter: arg);
        if (picked != null) {
          _input.setMarkdown(picked);
          setState(() => _suggestTerm = '');
        }
        return true;
      case 'save':
        final body = _input.markdown.trim().isEmpty ? arg : _input.markdown.trim();
        if (body.isEmpty) {
          await app.note(t('There is nothing in the composer to save.'));
          return true;
        }
        await app.savePrompt(SavedPrompt(
          id: DateTime.now().millisecondsSinceEpoch.toRadixString(16),
          title: arg.isEmpty ? body.split('\n').first : arg,
          body: body,
        ));
        await app.note(t('Saved to the prompt library.'));
        return true;
      case 'search':
        await _openSearch(term: arg);
        return true;
      case 'pin':
        await app.togglePin();
        await app.note(app.current!.pinned ? t('Pinned.') : t('Unpinned.'));
        return true;
      case 'archive':
        await app.toggleArchive();
        return true;
      case 'tag':
        if (arg.isNotEmpty) {
          final tags = {
            ...app.current!.tags,
            ...arg.split(',').map((x) => x.trim()).where((x) => x.isNotEmpty),
          }.toList();
          await app.setTagsAndFolder(tags, app.current!.folderId);
          await app.note(t('Tagged.'));
          return true;
        }
        await showTagsSheet(context);
        return true;
      case 'folder':
        if (arg.isNotEmpty) {
          final hit = app.folders
              .where((f) => f.name.toLowerCase() == arg.toLowerCase());
          final folder =
              hit.isNotEmpty ? hit.first : await app.createFolder(arg);
          await app.setTagsAndFolder(app.current!.tags, folder.id);
          await app.note(t('Filed in {name}.', {'name': folder.name}));
          return true;
        }
        await showTagsSheet(context);
        return true;
      case 'shortcuts':
        await showShortcutsSheet(context);
        return true;
      case 'rename':
        if (arg.isNotEmpty) {
          await app.renameCurrent(arg);
          return true;
        }
        await _rename();
        return true;
      case 'fork':
        if (app.messages.isEmpty) {
          await app.note(t('There is nothing to branch yet.'));
          return true;
        }
        await app.forkAt(app.messages.last);
        _say(t('Branched. The new chat carries what was said up to that point.'));
        return true;
      case 'export':
        final format = arg.toLowerCase();
        await exportChat(app, app.current!,
            format == 'json' || format == 'txt' ? format : 'md');
        return true;
      case 'stats':
        await showStatsSheet(context);
        return true;
      case 'theme':
        if (RegExp(r'^(dark|light|system|terminal|midnight)$', caseSensitive: false)
            .hasMatch(arg)) {
          app.settings.theme = ChatTheme.values.firstWhere(
            (x) => x.name == arg.toLowerCase(),
            orElse: () => ChatTheme.system,
          );
          await app.saveSettings(app.settings);
          await app.note(t('Theme set to {name}.', {'name': arg.toLowerCase()}));
          return true;
        }
        await showAppearanceSheet(context);
        return true;
      case 'settings':
        await showAppearanceSheet(context);
        return true;
      case 'guide':
        await showHelpSheet(context, prefill: arg);
        return true;
      case 'retry':
        await app.retryLast();
        return true;
      case 'effort':
        if (arg.isNotEmpty && !ChatEngine.effortLevels.containsKey(arg.toLowerCase())) {
          await app.note(t('Effort is normal, careful or deep.'));
          return true;
        }
        final level = await app.cycleEffort(arg.isEmpty ? null : arg.toLowerCase());
        _say(switch (level) {
          'careful' => t('Careful: it plans before it answers. Two passes, so '
              'about twice the credits.'),
          'deep' => t('Deep: it plans, answers, then checks its answer. Three '
              'passes, so about three times the credits.'),
          _ => t('Normal effort: one pass.'),
        });
        return true;
      case 'remember':
        if (arg.isNotEmpty) {
          final saved = await app.saveMemory(Memory(
            id: bytesToHex(randomBytes(8)),
            text: arg,
            scope: app.current?.workspaceId,
            source: 'you',
          ));
          if (saved != null) {
            _sayUndo(t('Remembered.'), () => app.deleteMemory(saved.id));
          }
        } else if (mounted) {
          await showMemorySheet(context);
        }
        return true;
      case 'memory':
        await showMemorySheet(context);
        return true;
      case 'forget':
        if (app.memories.isEmpty) {
          await app.note(t('Nothing is remembered yet.'));
          return true;
        }
        if (await confirmForgetAll(context)) {
          await app.clearMemories();
          _say(t('Forgotten.'));
        }
        return true;
      case 'clear':
        final before = await app.clearCurrent();
        if (before != null) _sayUndo(t('Cleared.'), () => app.restore(before));
        return true;
      default:
        return false;
    }
  }

  Future<bool> _gitCommand(AppController app, String arg) async {
    if (RegExp(r'^add$', caseSensitive: false).hasMatch(arg)) {
      await showReposSheet(context);
      return true;
    }
    if (RegExp(r'^(list|status)$', caseSensitive: false).hasMatch(arg)) {
      if (app.repos.isEmpty) {
        await app.note(t('No repositories connected yet.'));
        return true;
      }
      final scoped = app.current?.repoIds ?? const <String>[];
      await app.note(app.repos
          .map((r) =>
              '${scoped.contains(r.id) ? '[x]' : '[ ]'} ${r.repo}'
              '${r.branch.isEmpty ? '' : '@${r.branch}'}'
              '${r.allowWrites ? ' (writes)' : ''}')
          .join('\n'));
      return true;
    }
    final writes = RegExp(r'^writes\s+(on|off)$', caseSensitive: false).firstMatch(arg);
    if (writes != null) {
      final on = writes.group(1)!.toLowerCase() == 'on';
      for (final r in app.activeRepos) {
        r.allowWrites = on;
        await app.saveRepo(r, useHere: false);
      }
      await app.note(on ? t('Repository writes on.') : t('Repository writes off.'));
      return true;
    }
    if (RegExp(r'^(disconnect|none)$', caseSensitive: false).hasMatch(arg)) {
      await app.setReposHere(const []);
      await app.note(t('No repository is in scope for this chat.'));
      return true;
    }
    if (RegExp(r'^all$', caseSensitive: false).hasMatch(arg)) {
      await app.setReposHere(app.repos.map((r) => r.id).toList());
      await app.note(t('Every connected repository is in scope for this chat.'));
      return true;
    }
    if (arg.isNotEmpty) {
      final needle = arg.replaceFirst(RegExp(r'^use\s+'), '').toLowerCase();
      for (final r in app.repos) {
        if (r.repo.toLowerCase().contains(needle) ||
            r.label.toLowerCase().contains(needle)) {
          await app.toggleRepoHere(r.id);
          final on = (app.current?.repoIds ?? const []).contains(r.id);
          await app.note(on
              ? t('{repo} is now in scope for this chat.', {'repo': r.repo})
              : t('{repo} is no longer in scope for this chat.', {'repo': r.repo}));
          return true;
        }
      }
    }
    await showReposSheet(context);
    return true;
  }

  /// The run one change inserted, bracketed by the common prefix and suffix.
  static String? _insertedRun(String before, String after) {
    if (after.length <= before.length) return null;
    var head = 0;
    while (head < before.length && before[head] == after[head]) {
      head++;
    }
    var tail = 0;
    while (tail < before.length - head &&
        before[before.length - 1 - tail] == after[after.length - 1 - tail]) {
      tail++;
    }
    final run = after.substring(head, after.length - tail);
    return run.isEmpty ? null : run;
  }

  KeyEventResult _composerKey(FocusNode node, KeyEvent event) {
    if (event is! KeyUpEvent &&
        event.logicalKey == LogicalKeyboardKey.tab &&
        _pickMention()) {
      return KeyEventResult.handled;
    }
    if (event is KeyDownEvent) {
      final keys = HardwareKeyboard.instance;
      final mod = keys.isControlPressed || keys.isMetaPressed;
      final key = event.logicalKey;
      if (mod && !keys.isAltPressed) {
        final kind = keys.isShiftPressed
            ? (key == LogicalKeyboardKey.keyE ? 'fence' : null)
            : switch (key) {
                LogicalKeyboardKey.keyB => 'bold',
                LogicalKeyboardKey.keyI => 'italic',
                LogicalKeyboardKey.keyE => 'code',
                _ => null,
              };
        if (kind != null) {
          if (_input.format(kind)) _edited();
          return KeyEventResult.handled;
        }
      }
      final enter = key == LogicalKeyboardKey.enter ||
          key == LogicalKeyboardKey.numpadEnter;
      if (enter && mod) {
        _send(null, false, true);
        return KeyEventResult.handled;
      }
      if (enter &&
          !keys.isShiftPressed &&
          !keys.isAltPressed &&
          AppScope.read(context).settings.sendOnEnter) {
        if (!_pickMention()) _send(null, false, true);
        return KeyEventResult.handled;
      }
    }
    return _input.handleKey(node, event);
  }

  void _edited() {
    _lastInput = _input.text;
    final app = AppScope.read(context);
    final conv = app.current;
    if (conv != null) unawaited(app.store.setDraft(conv.id, _input.markdown));
    setState(() => _hasText = _input.text.trim().isNotEmpty);
  }

  Map<ShortcutActivator, VoidCallback> _shortcuts(AppController app) {
    final bindings = <ShortcutActivator, VoidCallback>{};
    void both(LogicalKeyboardKey key, VoidCallback run, {bool shift = false}) {
      bindings[SingleActivator(key, control: true, shift: shift)] = run;
      bindings[SingleActivator(key, meta: true, shift: shift)] = run;
    }

    both(LogicalKeyboardKey.keyK, _palette);
    both(LogicalKeyboardKey.keyN, () => app.newConversation());
    both(LogicalKeyboardKey.backslash, _toggleSidebar);
    both(LogicalKeyboardKey.keyF, () => setState(() => _findTerm = ''));
    both(LogicalKeyboardKey.keyF, () => _openSearch(), shift: true);
    both(LogicalKeyboardKey.keyM, () => showModelsSheet(context), shift: true);
    both(LogicalKeyboardKey.keyG, () => showReposSheet(context), shift: true);
    both(LogicalKeyboardKey.keyP, () => _runPalette((kind: 'action', value: 'prompts')),
        shift: true);
    both(LogicalKeyboardKey.keyS, () => app.retryLast(), shift: true);
    both(LogicalKeyboardKey.keyC, () async {
      final replies = app.messages.where((m) => m.role == ChatRole.bot);
      if (replies.isEmpty) return;
      await Clipboard.setData(ClipboardData(text: shownContent(replies.last)));
      _say(t('Copied.'));
    }, shift: true);
    bindings[const SingleActivator(LogicalKeyboardKey.escape)] = () {
      if (_findTerm != null) {
        setState(() => _findTerm = null);
      } else if (_tasksOpen && tasksBeside(context, room: _tasksRoom())) {
        _setTasksOpen(false);
      }
    };
    bindings[const SingleActivator(LogicalKeyboardKey.escape, shift: true)] =
        () {
      if (app.sending) app.stop();
    };
    return bindings;
  }

  Future<void> _palette() async {
    final choice = await showCommandPalette(context);
    if (choice != null && mounted) await _runPalette(choice);
  }

  Future<void> _runPalette(PaletteChoice choice) async {
    final app = AppScope.read(context);
    switch (choice.kind) {
      case 'command':
        final name = '?${choice.value.trim()}';
        if (!choice.value.endsWith(' ')) {
          if (!await _localCommand(name) && mounted) await _send(name);
          return;
        }
        _input.setMarkdown('$name ${_input.markdown.trim()}');
        _lastInput = _input.text;
        setState(() => _suggestTerm = '');
        _inputFocus.requestFocus();
      case 'chat':
        final hit = app.conversations.where((c) => c.id == choice.value);
        if (hit.isNotEmpty) await app.open(hit.first);
      case 'message':
        final parts = choice.value.split(' ');
        final hit = app.conversations.where((c) => c.id == parts.first);
        if (hit.isEmpty) return;
        _shownConv = hit.first.id;
        await app.open(hit.first);
        if (parts.last.isNotEmpty) _scrollToMessage(parts.last);
      case 'action':
        if (app.freeOnly && const {'models', 'repos', 'anon'}.contains(choice.value)) {
          await offerCredits(context, anon: choice.value == 'anon');
          return;
        }
        switch (choice.value) {
          case 'new':
            await app.newConversation();
          case 'search':
            await _openSearch();
          case 'models':
            await showModelsSheet(context);
          case 'repos':
            await showReposSheet(context);
          case 'personas':
            await showPersonasSheet(context);
          case 'system':
            await showSystemPromptSheet(context);
          case 'prompts':
            final picked = await showPromptsSheet(context);
            if (picked != null && mounted) {
              _insert(picked);
              _edited();
            }
          case 'saved':
            final jump = await showSavedMessagesSheet(context);
            if (jump != null && mounted) {
              await _runPalette((
                kind: 'message',
                value: '${jump.conversationId} ${jump.messageId ?? ''}',
              ));
            }
          case 'settings':
            await showAppearanceSheet(context);
          case 'delete-account':
            await confirmDeleteAccount(context, app);
          case 'memory':
            await showMemorySheet(context);
          case 'shortcuts':
            await showShortcutsSheet(context);
          case 'credits':
            await showCreditsSheet(context);
          case 'wallet':
            await showWalletSheet(context);
          case 'anon':
            await showAnonSheet(context);
          case 'identity':
            await showIdentitySheet(context);
          case 'stats':
            await showStatsSheet(context);
          case 'export-md':
            if (app.current != null) await exportChat(app, app.current!, 'md');
          case 'tags':
            await showTagsSheet(context);
          case 'about':
            await showAboutSheet(context);
          case 'api':
            await showApiSheet(context);
          case 'clear':
            final before = await app.clearCurrent();
            if (before != null) {
              _sayUndo(t('Cleared.'), () => app.restore(before));
            }
        }
    }
  }

  bool _pickMention() {
    final query = Mentions.typing(_input.markdown);
    if (query == null) return false;
    final rows = Mentions.suggest(query.query, AppScope.read(context).mentionCatalog);
    if (rows.isEmpty) return false;
    _completeMention(rows.first, query.fresh);
    return true;
  }

  void _completeMention(Map<String, dynamic> model, bool fresh) {
    _input.setMarkdown(Mentions.completion(model, fresh: fresh));
    _lastInput = _input.text;
    setState(() {
      _suggestTerm = '';
      _hasText = true;
    });
    _inputFocus.requestFocus();
  }

  Map<String, dynamic>? _mentionFor(AppController app) {
    final text = _input.markdown;
    if (Mentions.parse(text) == null) return null;
    if (app.mentionCatalog == null) {
      unawaited(app.ensureMentionCatalog());
      return null;
    }
    final found = Mentions.apply(text, app.mentionCatalog);
    return found != null && found.resolved ? found.model : null;
  }

  String _composerHint(Map<String, dynamic>? media,
      [List<Attachment> attachments = const [], bool? enterSends]) {
    if (PictureEdit.pinnedImage(media) && PictureEdit.hasPicture(attachments)) {
      return PictureEdit.hint();
    }
    if (media == null && enterSends != null) {
      return t('Ask something, or type ? for commands. {keys} sends.',
          {'keys': enterSends ? 'Enter' : shortcutLabel('Enter')});
    }
    if (media == null && MediaQuery.sizeOf(context).width <= 520) {
      return t('Ask Nymbot anything');
    }
    if (media == null) return t('Ask something, or type ? for commands');
    return switch (media['kind']) {
      'video' => t('Describe the video to make'),
      'speech' => t('Type what to read aloud'),
      _ => t('Describe the picture to make'),
    };
  }

  Future<({bool stop, List<String>? chunks})> _longTextGate(
      AppController app, Conversation conv, String text) async {
    final sent = WireLimits.bodyCost(text);
    final model = app.longTextModel(conv);
    final cost = sent + app.heldCost(conv, sent, model.context, model.out);
    final got = WireLimits.contextCheck(cost, model.context, model.out);
    if (got.ok) return (stop: false, chunks: null);
    final fitting = [
      for (final m in model.rows)
        if (m['context'] is num &&
            WireLimits.contextCheck(cost, (m['context'] as num).toInt(), m['outTokens'] is num ? (m['outTokens'] as num).toInt() : 0).ok)
          m
    ]..sort((a, b) => (a['context'] as num).compareTo(b['context'] as num));
    final longer = fitting.isEmpty ? null : fitting.first;
    final chunks = WireLimits.chunksFor(text, got.limit);
    final kb = math.max(1, (cost / 1024).round());
    final body = t('This message is about {kb} KB (about {tokens} tokens), and {model} reads at most about {limit} tokens at once. Nothing has been sent or charged yet.',
        {'kb': kb, 'tokens': got.tokens, 'model': model.label, 'limit': got.limit});
    final longerLabel = longer == null ? '' : (longer['label'] as String? ?? longer['key'] as String);
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Too long for this model')),
        content: Text(longer != null
            ? '$body ${t('{longer} can read all of it, or it can go as {n} separate questions, each charged as it is sent.', {'longer': longerLabel, 'n': chunks.length})}'
            : '$body ${t('It can go as {n} separate questions, each charged as it is sent.', {'n': chunks.length})}'),
        actions: [
          TextButton(
              key: const ValueKey('long-cancel'),
              onPressed: () => Navigator.pop(ctx, 'cancel'),
              child: Text(t('Cancel'))),
          TextButton(
              key: const ValueKey('long-parts'),
              onPressed: () => Navigator.pop(ctx, 'parts'),
              child: Text(t('Send in {n} parts', {'n': chunks.length}))),
          if (longer != null)
            FilledButton(
              key: const ValueKey('long-switch'),
              onPressed: () => Navigator.pop(ctx, 'switch'),
              child: Text(t('Switch to {model}', {'model': longerLabel})),
            ),
        ],
      ),
    );
    if (choice == 'parts') return (stop: false, chunks: chunks);
    if (choice == 'switch' && longer != null) {
      await app.setProModel(Map<String, dynamic>.from(longer));
      return (stop: false, chunks: null);
    }
    return (stop: true, chunks: null);
  }

  Future<void> _send(
      [String? override, bool bare = false, bool fromKey = false]) async {
    final text = override ?? _input.markdown.trim();
    if (text.isEmpty) return;
    final app = AppScope.read(context);
    final conv = app.current;
    if (conv == null) return;
    final gateText = override == null && !conv.support
        ? WireLimits.bodyFor(text,
            attachments: app.attachments,
            quote: app.quote,
            searched: DocLibrary.instance.wireFor(conv.id, text, app.attachments))
        : text;
    if (!conv.support && WireLimits.bodyCost(gateText) > WireLimits.bodyMax) {
      final gate = await _longTextGate(app, conv, gateText);
      if (!mounted || gate.stop) return;
      if (gate.chunks != null) {
        if (override == null) {
          app.takeComposer();
          _input.clear();
          await app.store.setDraft(conv.id, '');
        }
        final chunks = gate.chunks!;
        for (var i = 0; i < chunks.length; i++) {
          await _send('[Part ${i + 1} of ${chunks.length}]\n${chunks[i]}', true);
          if (!mounted) return;
        }
        return;
      }
    }
    final held = override == null && !conv.support ? app.takeComposer() : null;
    if (_touchKeyboard &&
        (!fromKey || MediaQuery.viewInsetsOf(context).bottom > 0)) {
      _inputFocus.unfocus();
    }
    if (override == null) {
      _input.clear();
      setState(() => _suggestTerm = '');
      await app.store.setDraft(conv.id, '');
    }
    if (conv.support) {
      _toBottom();
      final outcome =
          await app.sendSupport(text, returns: override == null);
      if (!mounted) return;
      if (outcome == ContactOutcome.sent) {
        _toBottom();
        return;
      }
      _say(supportSendError(outcome, connected: app.relays.connected > 0));
      return;
    }
    if (override == null && await _localCommand(text)) {
      if (held != null) app.attachTo(conv.id, held.files, quote: held.quote);
      _toBottom();
      return;
    }
    _toBottom();
    // Scan for standing facts before the reply arrives.
    if (!bare) {
      final noticed = await app.noticeMemories(text);
      if (noticed.isNotEmpty && mounted) {
        _sayUndo(
          noticed.length == 1
              ? t('Remembered: {what}', {'what': noticed.first.text})
              : t('Remembered {n} things from that.', {'n': noticed.length}),
          () {
            for (final entry in noticed) {
              app.deleteMemory(entry.id);
            }
          },
        );
      }
    }
    final asked = conv.id;
    final went = await app.send(text,
        target: conv,
        bare: bare,
        withAttachments: held?.files,
        withQuote: held?.quote,
        returns: override == null);
    if (went && app.current?.id == asked) {
      final last = app.messages.isEmpty ? null : app.messages.last;
      final streamed = last != null && app.streamedReplies.contains(last.id);
      if (!streamed || _followDraft) _toReply();
      _followDraft = false;
    } else {
      _toBottom();
    }
  }

  Future<String> _capPrompt(CapPrompt prompt) async {
    if (!mounted) return 'cancel';
    final conv = AppScope.read(context).current;
    final choice = await showCapPrompt(context, prompt);
    if (choice == 'raise' && mounted && conv != null) {
      await showCapsSheet(context, conv);
    }
    return choice;
  }

  Future<bool> _repoNotice(String body) async {
    if (!mounted) return false;
    return await showDialog<bool>(
          context: context,
          builder: (dialog) => AlertDialog(
            title: Text(t('Before Nymbot works on your repository')),
            content: SingleChildScrollView(child: Text(body)),
            actions: [
              TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(t('Not now'))),
              FilledButton(onPressed: () => Navigator.of(dialog).pop(true), child: Text(t('Start'))),
            ],
          ),
        ) ??
        false;
  }

  Future<bool?> _backgroundPrompt(double? credits) async {
    if (!mounted) return null;
    return showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(BackgroundJobs.promptTitle()),
        content: SingleChildScrollView(
            child: Text(BackgroundJobs.promptBody(credits))),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialog).pop(false),
            child: Text(BackgroundJobs.promptCancel()),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialog).pop(true),
            child: Text(BackgroundJobs.promptConfirm()),
          ),
        ],
      ),
    );
  }

  Future<void> _followUp(ChatMessage m, String text) async {
    final app = AppScope.read(context);
    if (_followingUp) return;
    final at = latestFollowUps(app.messages);
    if (at < 0 || app.messages[at].id != m.id || !m.followUps.contains(text)) return;
    unawaited(HapticFeedback.selectionClick());
    setState(() => _followingUp = true);
    try {
      await _send(text, true);
    } finally {
      if (mounted) setState(() => _followingUp = false);
    }
  }

  void _editFollowUp(String text) {
    final app = AppScope.read(context);
    final draft = _input.markdown.trim();
    final next = draft.isEmpty ? text : '$draft $text';
    _input.setMarkdown(next);
    _lastInput = _input.text;
    setState(() {
      _suggestTerm = '';
      _hasText = true;
    });
    final conv = app.current;
    if (conv != null) unawaited(app.store.setDraft(conv.id, next));
    _inputFocus.requestFocus();
  }

  Future<void> _messageAction(MessageAction action, ChatMessage m) async {
    final app = AppScope.read(context);
    switch (action) {
      case MessageAction.copy:
        await Clipboard.setData(ClipboardData(text: shownContent(m)));
        _say(t('Copied.'));
      case MessageAction.transcript:
        final conv = app.current;
        final tx = app.transcriptFor(m);
        if (conv != null && tx != null) {
          await showTranscriptSheet(context,
              convId: conv.id, id: tx.id, remote: tx.id == tx.run && tx.end == null);
        }
      case MessageAction.speak:
        await _voice.toggleSpeak(m.id, shownContent(m),
            rate: app.settings.speechRate,
            voice: app.settings.voiceUri,
            language: Voice.languageFor(m.content, I18n.lang));
      case MessageAction.regenerate:
        await app.regenerate(m);
        _toReply();
      case MessageAction.resend:
        await _send(m.content);
      case MessageAction.edit:
        await _edit(m);
      case MessageAction.quote:
        app.setQuote(MarkdownBody.plain(shownContent(m)));
      case MessageAction.fork:
        await app.forkAt(m);
        _say(t('Branched. The new chat carries what was said up to that point.'));
      case MessageAction.rateUp:
        await app.rate(m, 1);
      case MessageAction.rateDown:
        await app.rate(m, -1);
      case MessageAction.report:
        await showAboutSheet(
          context,
          contact: true,
          topic: kReportTopic,
          draft: reportDraft(shownContent(m),
              model: m.model, at: m.at),
        );
      case MessageAction.pin:
        await app.togglePinMessage(m);
        _say(m.pinned ? t('Removed from saved messages.') : t('Saved.'));
      case MessageAction.remember:
        // Plain text, not markup, so a memory reads as a sentence elsewhere.
        final words = MarkdownBody.plain(shownContent(m)).trim();
        if (words.isEmpty) {
          _say(t('There is nothing in that to remember.'));
        } else {
          final saved = await app.saveMemory(Memory(
            id: bytesToHex(randomBytes(8)),
            text: cutText(words, Memory.textCap),
            scope: app.current?.workspaceId,
            source: 'you',
          ));
          if (saved != null) _sayUndo(t('Remembered.'), () => app.deleteMemory(saved.id));
        }
      case MessageAction.retry:
        await app.retryMessage(m);
        _toReply();
      case MessageAction.rewind:
        await _rewind(m);
      case MessageAction.delete:
        final before = await app.deleteMessage(m);
        if (before != null) {
          _sayUndo(t('Message deleted.'), () => app.restore(before));
        }
    }
  }

  Future<void> _rewind(ChatMessage m) async {
    final app = AppScope.read(context);
    final wait = t('Wait for the reply to finish, or stop it, before rewinding this chat.');
    if (app.sendingIn(app.current)) {
      _say(wait);
      return;
    }
    final dropped = Rewind.after(app.messages, m.id);
    if (dropped.isEmpty) {
      _say(t('Nothing comes after this message.'));
      return;
    }
    final items = Rewind.effects(dropped);
    final picked = await showDialog<Set<String>>(
      context: context,
      builder: (_) => RewindDialog(count: dropped.length, items: items),
    );
    if (picked == null || !mounted) return;
    final done = await app.rewindTo(m, picked);
    if (!mounted) return;
    if (done == null) {
      _say(wait);
      return;
    }
    final failed = done.results.where((r) => !r.ok && !r.gone).toList();
    final text = failed.isNotEmpty
        ? t('Rewound, but {n} of the changes could not be undone: {why}', {
            'n': failed.length,
            'why': failed
                .map((r) => r.error.isNotEmpty
                    ? r.error
                    : t('the forge could not be reached'))
                .join('; '),
          })
        : done.results.isNotEmpty
            ? t('Rewound and undid {n} changes.', {'n': done.results.length})
            : t('Rewound. {n} messages removed.', {'n': done.ids.length});
    ScaffoldMessenger.of(context).clearSnackBars();
    final bar = ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: UiText(text),
      duration: const Duration(seconds: 8),
      persist: false,
      action: SnackBarAction(
          label: t('Undo'), onPressed: () => app.restore(done.snapshot)),
    ));
    unawaited(bar.closed.then((why) {
      if (why != SnackBarClosedReason.action) return app.commitRewind(done);
    }));
  }

  /// Reverting a repo run writes to someone's repository, so it is confirmed first.
  Future<void> _undo(ChatMessage m) async {
    final app = AppScope.read(context);
    final marks = undoMarks(m.checkpoint);
    if (marks.isEmpty) return;
    final paths = marks.fold<int>(0, (n, x) => n + ((x['paths'] as List?)?.length ?? 0));
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Undo these changes')),
        content: Text(marks.length == 1
            ? t('Put {n} file(s) back to how they were before this reply, on '
                '{branch}? This commits them as they were — nothing is erased from '
                'the history.',
                {'n': paths, 'branch': marks.single['branch'] ?? ''})
            : t('Put {n} file(s) in {repos} repositories back to how they were before this reply? Each repository gets a commit with them as they were — nothing is erased from the history.',
                {'n': paths, 'repos': marks.length})),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(t('Cancel'))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Theme.of(context).danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(t('Undo them')),
          ),
        ],
      ),
    );
    if (go != true) return;
    try {
      final rows = await app.revertCheckpoint(m);
      String said(Map<String, dynamic> r) {
        if (r['error'] != null) return '${r['error']}';
        final done = ((r['restored'] as List?)?.length ?? 0) +
            ((r['deleted'] as List?)?.length ?? 0);
        final failed = (r['failed'] as List?)?.length ?? 0;
        return failed > 0
            ? t('Put {done} back; {failed} could not be. Check the repository.',
                {'done': done, 'failed': failed})
            : t('Put back: {n} file(s) are as they were before that reply.',
                {'n': done});
      }

      _say(rows.length == 1
          ? said(rows.single)
          : rows.map((r) => '${r['repo']}: ${said(r)}').join('\n'));
    } on ChatFailure catch (e) {
      _say(e.message);
    } catch (_) {
      _say(t('Could not put that back.'));
    }
  }

  Future<void> _closePull(ChatMessage m, Map<String, dynamic> pr) async {
    final app = AppScope.read(context);
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Close pull request')),
        content: Text(t(
            'Close pull request #{n} in {repo} without merging? Only if it is still open on {branch}. The branch stays, and it can be reopened on the forge.',
            {'n': pr['number'], 'repo': pr['repo'], 'branch': pr['branch']})),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(t('Cancel'))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Theme.of(context).danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(t('Close it')),
          ),
        ],
      ),
    );
    if (go != true) return;
    final said = await app.closeRecordedPull(m, pr);
    if (said.isNotEmpty) _say(said);
  }

  Future<void> _prWatch(ChatMessage m, Map<String, dynamic> job) async {
    final said = await AppScope.read(context).prWatchToggle(m, job);
    if (said.isNotEmpty) _say(said);
  }

  Future<void> _prFix(ChatMessage m) async {
    final said = await AppScope.read(context).prWatchFix(m);
    if (said.isNotEmpty) _say(said);
  }

  Future<void> _branch(ChatMessage m, Map<String, dynamic> job, String op) async {
    final app = AppScope.read(context);
    if (op == 'watch') {
      await _prWatch(m, job);
      return;
    }
    if (op == 'merge' || op == 'delete' || op == 'close' || op == 'revert-pr') {
      final pullNo = pullNumberOf(job['pull']);
      final title = switch (op) {
        'merge' => t('Merge this branch'),
        'close' => t('Close pull request'),
        'revert-pr' => t('Revert this merge'),
        _ => t('Delete this branch'),
      };
      final body = switch (op) {
        'merge' => t('Merge {branch} into {base} in {repo} with a merge commit? Nothing is force-pushed.',
            {'branch': job['branch'], 'base': job['base'], 'repo': job['repo']}),
        'close' => t('Close pull request #{n} in {repo} without merging? Only if it still ends at the commit Nymbot made. The branch stays, and it can be reopened on the forge.',
            {'n': pullNo, 'repo': job['repo']}),
        'revert-pr' => t('Open a new pull request in {repo} that puts back every file pull request #{n} changed on {base}? Nothing is force-pushed and no history is rewritten.',
            {'repo': job['repo'], 'n': pullNo, 'base': job['base']}),
        _ => t('Delete {branch} from {repo}? Only if it still ends at the commit Nymbot made; nothing on {base} changes.',
            {'branch': job['branch'], 'base': job['base'], 'repo': job['repo']}),
      };
      final confirm = switch (op) {
        'merge' => t('Merge'),
        'close' => t('Close it'),
        'revert-pr' => t('Open the revert'),
        _ => t('Delete'),
      };
      final danger = op == 'delete' || op == 'close';
      final go = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(title),
          content: Text(body),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(t('Cancel'))),
            FilledButton(
              style: danger
                  ? FilledButton.styleFrom(backgroundColor: Theme.of(context).danger)
                  : null,
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(confirm),
            ),
          ],
        ),
      );
      if (go != true) return;
    }
    final said = await app.branchAction(m, job, op);
    if (said.isNotEmpty) _say(said);
    if (op == 'pr' && mounted) {
      final fresh = app.messages.where((x) => x.id == m.id).firstOrNull;
      final opened = jobsOf(fresh?.checkpoint)
          .where((j) => j['branch'] == job['branch'])
          .firstOrNull;
      final pull = opened?['pull'];
      final url = pull is Map ? '${pull['url'] ?? ''}' : '';
      if (url.startsWith('https://') && mounted) {
        await MarkdownBody.openLink(context, url, url);
      }
    }
  }

  Future<void> _applyStaged(ChatMessage m) async {
    final app = AppScope.read(context);
    try {
      await app.applyStaged(m);
      _say(t('Applied as one commit.'));
    } on ChatFailure catch (e) {
      _say(e.message);
    } catch (_) {
      _say(t('Could not apply those changes.'));
    }
  }

  Future<void> _edit(ChatMessage m) async {
    final app = AppScope.read(context);
    final controller = TextEditingController(text: m.content);
    var branch = true;
    final value = await showNymDialog<String>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          scrollable: true,
          title: Text(t('Ask this differently')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: controller,
                autofocus: true,
                textCapitalization: TextCapitalization.sentences,
                minLines: 3,
                scrollPadding: textAreaScrollPadding(context, 3),
                maxLines: 10,
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: branch,
                title: Text(t('Keep this chat and answer on a branch'),
                    style: const TextStyle(fontSize: NymType.md)),
                onChanged: (v) => setLocal(() => branch = v ?? true),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context), child: Text(t('Cancel'))),
            FilledButton(
              onPressed: () => Navigator.pop(context, controller.text),
              child: Text(t('Send')),
            ),
          ],
        ),
      ),
    );
    if (value == null || value.trim().isEmpty) return;
    if (branch) {
      await app.forkForEdit(m);
      _say(t('Sent in a new branch. The original chat is unchanged.'));
    } else {
      await app.truncateFrom(m);
    }
    await _send(value.trim());
  }

  Future<void> _attach() async {
    final app = AppScope.read(context);
    final source = await showNymSheet<String>(
      context,
      (sheet) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final (key, icon, label) in [
                ('photos', const NymGlyph('picture', size: 20),
                    t('Photos or videos')),
                ('camera', const Icon(Icons.photo_camera_outlined),
                    t('Take photo or video')),
                ('files', const NymGlyph('attach', size: 20), t('Files')),
              ])
                ListTile(
                  leading: icon,
                  title: Text(label),
                  onTap: () => Navigator.pop(sheet, key),
                ),
            ],
          ),
        ),
      ),
    );
    if (source == null) return;
    var video = false;
    if (source == 'camera') {
      if (!mounted) return;
      final kind = await showNymSheet<String>(
        context,
        (sheet) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                key: const ValueKey('camera-photo'),
                leading: const Icon(Icons.photo_camera_outlined),
                title: Text(t('Photo')),
                onTap: () => Navigator.pop(sheet, 'photo'),
              ),
              ListTile(
                key: const ValueKey('camera-video'),
                leading: const NymGlyph('film', size: 20),
                title: Text(t('Video')),
                onTap: () => Navigator.pop(sheet, 'video'),
              ),
            ],
          ),
        ),
      );
      if (kind == null) return;
      video = kind == 'video';
    }
    final ({List<Attachment> files, List<String> problems}) picked;
    void loading(bool busy) {
      if (busy && mounted) _say(t('Getting your files ready…'));
    }
    final pickFor = app.current?.id;
    try {
      picked = source == 'camera'
          ? await Attachments.capture(video: video)
          : await Attachments.pick(media: source == 'photos', onLoading: loading);
    } catch (_) {
      _say(t('Could not open that. Check that Nymbot may use it in your '
          'device settings.'));
      return;
    }
    if (pickFor != null) app.attachTo(pickFor, picked.files, upload: true);
    if (picked.problems.isNotEmpty && mounted) {
      _say(t('Could not attach: {names}', {'names': picked.problems.join('; ')}));
    }
  }

  Future<void> _pasteImage(PastedImage image) async {
    if (!mounted) return;
    final app = AppScope.read(context);
    if (app.current?.support ?? false) {
      _say(t('Attachments cannot be sent to support.'));
      return;
    }
    final name = image.fileName;
    final refused = Attachments.tooLarge(name, image.bytes.length);
    if (refused != null) {
      _say(t('Could not attach: {names}', {'names': '$name ($refused)'}));
      return;
    }
    final pasteFor = app.current?.id;
    final picked = await Attachments.intake([(name: name, bytes: image.bytes)]);
    if (!mounted) return;
    if (pasteFor != null) app.attachTo(pasteFor, picked.files, upload: true);
    if (picked.problems.isNotEmpty) {
      _say(t('Could not attach: {names}', {'names': picked.problems.join('; ')}));
    }
  }

  void _onPastedImage(PastedImage image) => unawaited(_pasteImage(image));

  Future<void> _openSearch({String term = ''}) async {
    final app = AppScope.read(context);
    final jump = await showSearchSheet(context, term: term);
    if (jump == null) return;
    final conv = app.conversations.firstWhere(
      (c) => c.id == jump.conversationId,
      orElse: () => app.current!,
    );
    if (jump.messageId != null) _shownConv = conv.id;
    await app.open(conv);
    if (jump.messageId != null) _scrollToMessage(jump.messageId!);
  }

  Future<void> _jumpFromLibrary(ArtifactJump jump) async {
    final app = AppScope.read(context);
    final hit = app.conversations.where((c) => c.id == jump.conversationId);
    if (hit.isEmpty) return;
    final artifactId = jump.artifactId;
    if (artifactId == null) {
      await _runPalette((
        kind: 'message',
        value: '${jump.conversationId} ${jump.messageId ?? ''}',
      ));
      return;
    }
    await app.open(hit.first);
    if (!mounted) return;
    final made = app.artifacts.where((a) => a.id == artifactId);
    if (made.isNotEmpty) await showArtifact(context, made.first);
  }

  bool _tasksOpen = false;

  void _openTasks(BuildContext context) {
    if (tasksBeside(context, room: _tasksRoom())) {
      _setTasksOpen(!_tasksOpen);
      return;
    }
    _setTasksOpen(false);
    unawaited(showTasksSheet(context, onJump: _jumpFromTasks));
  }

  void _jumpFromTasks(String id) {
    if (id == 'live') {
      _toBottom();
      return;
    }
    _scrollToMessage(id);
  }

  void _scrollToMessage(String id) {
    final token = ++_settling;
    setState(() => _highlighted = id);
    _seek(id, token, 60, true);
    Future.delayed(const Duration(seconds: 3), () {
      if (mounted && _highlighted == id) setState(() => _highlighted = null);
    });
  }

  void _seek(String id, int token, int tries, bool first) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || token != _settling || !_scroll.hasClients) return;
      final ctx = _keys[id]?.currentContext;
      if (ctx != null) {
        Scrollable.ensureVisible(ctx,
            duration: reducedMotion(context)
                ? Duration.zero
                : const Duration(milliseconds: 250),
            alignment: 0.4);
        return;
      }
      if (tries <= 0) return;
      final messages = AppScope.read(context).messages;
      final at = messages.indexWhere((m) => m.id == id);
      if (at < 0) return;
      int? low;
      for (var i = 0; i < messages.length; i++) {
        if (_keys[messages[i].id]?.currentContext != null) {
          low = i;
          break;
        }
      }
      final position = _scroll.position;
      final double target;
      if (first || low == null) {
        target = position.minScrollExtent +
            (position.maxScrollExtent - position.minScrollExtent) *
                at /
                math.max(1, messages.length - 1);
      } else if (at < low) {
        target = position.pixels - position.viewportDimension * 0.8;
      } else {
        target = position.pixels + position.viewportDimension * 0.8;
      }
      _scroll.jumpTo(
          target.clamp(position.minScrollExtent, position.maxScrollExtent));
      _seek(id, token, tries - 1, false);
    });
    WidgetsBinding.instance.scheduleFrame();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, _shellPick);
    final conv = app.current;
    if (conv?.id != _shownConv) {
      _shownConv = conv?.id;
      _openedChat();
    }

    if (app.jumpTo != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final id = app.takeJump();
        if (id != null && mounted) _scrollToMessage(id);
      });
    }
    final queued = app.pendingInput;
    if (queued != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final text = app.takeInput();
        if (text == null || !mounted) return;
        _insert(text);
        setState(() => _suggestTerm = '');
      });
    }

    final desktop = desktopLayout(context);
    final docked = desktop && !_sidebarHidden;
    final size = MediaQuery.sizeOf(context);
    final tasksShown = _tasksOpen && tasksBeside(context, room: _tasksRoom());
    final regions = DuoRegions.of(context);
    final strip = desktop ? null : duoOuterStrip(regions, size);
    final barClear = strip != null
        ? 0.0
        : duoClearance(
                Rect.fromLTRB(0, 0, size.width,
                    MediaQuery.paddingOf(context).top + kToolbarHeight),
                regions) -
            MediaQuery.paddingOf(context).right;
    final searchName = t('Search');
    final barRoom = (docked ? size.width - kSidebarWidth - 1 : size.width) -
        kToolbarHeight -
        barClear -
        2 * NavigationToolbar.kMiddleSpacing -
        kMinInteractiveDimension -
        LabelButton.widthOf(context, t('Tasks'), iconSize: 20) -
        _tasksBadgeRoom -
        LabelButton.widthOf(context, searchName, iconSize: 20);
    final wideBar = barRoom >= _titleRoom;
    final heading = conv?.support ?? false
        ? t('Support')
        : conv == null || conv.title.isEmpty
            ? t('New chat')
            : conv.title;

    return CallbackShortcuts(
      bindings: _shortcuts(app),
      child: Focus(
        autofocus: true,
        skipTraversal: true,
        child: _beside(docked, DuoRailFrame(
          strip: strip,
          rail: (context) => _duoRail(context, app),
          child: Scaffold(
          key: _scaffoldKey,
          onDrawerChanged: (open) => setState(() => _drawerOpen = open),
          drawer: desktop
              ? null
              : _ChatDrawer(
                  key: _drawerKey,
                  onJump: _jumpFromLibrary,
                  onMenu: _rowMenu,
                  railed: strip != null),
          drawerEdgeDragWidth: desktop ? null : MediaQuery.sizeOf(context).width * 0.5,
          appBar: AppBar(
            actionsPadding:
                barClear > 0 ? EdgeInsets.only(right: barClear) : null,
            leading: desktop
                ? IconButton(
                    key: const ValueKey('sidebar-toggle'),
                    icon: const NymGlyph('menu', size: 20),
                    tooltip: docked ? t('Hide sidebar') : t('Show sidebar'),
                    onPressed: _toggleSidebar,
                  )
                : null,
            title: Semantics(
              button: true,
              hint: t('Rename this chat'),
              child: InkWell(
                key: const ValueKey('chat-title'),
                borderRadius: BorderRadius.circular(NymRadius.sm),
                onTap: _rename,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Flexible(
                        child: Text(
                          heading,
                          semanticsLabel: conv?.anon ?? false
                              ? '$heading, ${t('Anonymous chat')}'
                              : null,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (conv?.pinned ?? false)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: NymGlyph('pin',
                              size: 14,
                              filled: true,
                              color: Theme.of(context).lightning),
                        ),
                      if (conv != null) CapBadge(conv: conv),
                    ],
                  ),
                ),
              ),
            ),
            actions: strip != null ? const [] : [
              TasksButton(
                  open: tasksShown,
                  labelled: wideBar,
                  onPressed: () => _openTasks(context)),
              LabelButton(
                key: const ValueKey('header-search'),
                icon: const NymGlyph('search', size: 20),
                label: searchName,
                tooltip: t('Search everything'),
                labelled: wideBar,
                plain: true,
                onPressed: () => _openSearch(),
              ),
              Builder(
                builder: (button) => IconButton(
                  key: const ValueKey('header-more'),
                  icon: const NymGlyph('more', size: 20, filled: true),
                  tooltip: t('Chat options'),
                  onPressed: () => _menu(app, at: chatMenuAnchor(button)),
                ),
              ),
            ],
          ),
          body: TasksSplit(
            open: _tasksOpen,
            onJump: _jumpFromTasks,
            onClose: () => _setTasksOpen(false),
            child: Column(
            children: [
              const NoticeBanner(),
              if (!(conv?.support ?? false)) ...[
                DuoClear(
                    child: strip == null
                        ? const NymbotToolbar()
                        : const SizedBox.shrink()),
                const ContextBar(),
              ],
              if (_findTerm != null)
                Builder(builder: (context) => _findBar(context, AppScope.of(context))),
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Positioned.fill(
                        child: Builder(
                            builder: (context) =>
                                _messages(context, AppScope.of(context)))),
                    const SandboxView(),
                    if (app.messages.isNotEmpty)
                      Positioned(
                        right: 12,
                        bottom: 12,
                        child: ValueListenableBuilder<bool>(
                          valueListenable: _atBottom,
                          builder: (context, atBottom, _) => atBottom
                              ? const SizedBox.shrink()
                              : FloatingActionButton.small(
                                  heroTag: 'toBottom',
                                  tooltip: t('Jump to the newest message'),
                                  onPressed: () => _toBottom(),
                                  child: const NymGlyph('down', size: 18),
                                ),
                        ),
                      ),
                  ],
                ),
              ),
              ToastAnchor(
                child: Builder(
                    builder: (context) =>
                        _composer(context, AppScope.watch(context, _composerPick))),
              ),
            ],
          ),
          ),
        ))),
      ),
    );
  }

  Widget _duoRail(BuildContext context, AppController app) {
    if (_drawerOpen) {
      final drawer = _drawerKey.currentState;
      return DuoRail(pinned: nymbotRailBalance(context, account: true), children: [
        DuoRailButton(
          key: const ValueKey('duo-new-chat'),
          icon: const NymGlyph('plus', size: 20),
          label: t('New chat'),
          onTap: () async {
            await app.newConversation();
            _scaffoldKey.currentState?.closeDrawer();
          },
        ),
        DuoRailButton(
          key: const ValueKey('duo-info'),
          icon: const NymGlyph('info', size: 20),
          label: t('About Nymbot'),
          onTap: () => showAboutSheet(context),
        ),
        if (!creditPurchasesDisabled)
          DuoRailButton(
            key: const ValueKey('duo-wallet'),
            icon: const NymGlyph('wallet', size: 20),
            label: t('Wallet'),
            onTap: () => showWalletSheet(context),
          ),
        DuoRailButton(
          key: const ValueKey('duo-menu'),
          icon: const NymGlyph('menu', size: 20),
          label: t('Menu'),
          toggled: drawer?._libraryOpen ?? false,
          onTap: () {
            _drawerKey.currentState?._toggleMenu();
            setState(() {});
          },
        ),
      ]);
    }
    return DuoRail(pinned: nymbotRailBalance(context), children: [
      TasksButton(
          open: _tasksOpen && tasksBeside(context, room: _tasksRoom()),
          onPressed: () => _openTasks(context)),
      DuoRailButton(
        key: const ValueKey('duo-search'),
        icon: const NymGlyph('search', size: 20),
        label: t('Search everything'),
        onTap: () => _openSearch(),
      ),
      DuoRailButton(
        key: const ValueKey('duo-more'),
        icon: const NymGlyph('more', size: 20, filled: true),
        label: t('Chat options'),
        onTap: () => _menu(app),
      ),
      const DuoRailDivider(),
      ...nymbotRailChips(context),
    ]);
  }

  Widget _beside(bool desktop, Widget chat) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (desktop) ...[
          SizedBox(
            key: const ValueKey('docked-sidebar'),
            width: kSidebarWidth,
            child: _ChatDrawer(
                onJump: _jumpFromLibrary, onMenu: _rowMenu, docked: true),
          ),
          const VerticalDivider(width: 1),
        ],
        Expanded(child: chat),
      ],
    );
  }

  List<String> _findHits(AppController app) {
    final term = (_findTerm ?? '').toLowerCase().trim();
    if (term.isEmpty) return const [];
    return [
      for (final m in app.messages)
        if (m.content.toLowerCase().contains(term)) m.id,
    ];
  }

  void _stepFind(AppController app, int delta) {
    final hits = _findHits(app);
    if (hits.isEmpty) return;
    setState(() => _findAt = (_findAt + delta + hits.length) % hits.length);
    _scrollToMessage(hits[_findAt]);
  }

  Widget _findBar(BuildContext context, AppController app) {
    final hits = _findHits(app);
    final at = hits.isEmpty ? 0 : _findAt.clamp(0, hits.length - 1);
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: Theme.of(context).dividerColor)),
      ),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              autofocus: true,
              decoration: InputDecoration(
                isDense: true,
                hintText: t('Find in this chat'),
              ),
              onChanged: (v) {
                setState(() {
                  _findTerm = v;
                  _findAt = 0;
                });
                final first = _findHits(app);
                if (first.isNotEmpty) _scrollToMessage(first.first);
              },
              onSubmitted: (_) => _stepFind(app, 1),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Text(
              _findTerm!.trim().isEmpty
                  ? ''
                  : hits.isEmpty
                      ? t('none')
                      : t('{n} of {total}', {'n': at + 1, 'total': hits.length}),
              style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
            ),
          ),
          IconButton(
            icon: const NymGlyph('up', size: 20),
            tooltip: t('Previous match'),
            onPressed: hits.isEmpty ? null : () => _stepFind(app, -1),
          ),
          IconButton(
            icon: const NymGlyph('down', size: 20),
            tooltip: t('Next match'),
            onPressed: hits.isEmpty ? null : () => _stepFind(app, 1),
          ),
          IconButton(
            icon: const NymGlyph('close', size: 18),
            tooltip: t('Close find'),
            onPressed: () => setState(() => _findTerm = null),
          ),
        ],
      ),
    );
  }

  Widget _runProgress(BuildContext context, AppController app, ChatTurn run,
      String selfPubkey, bool latest, bool avatarBelow) {
    final Widget progress;
    if (run.team != null) {
      progress = TeamProgress(
        label: run.status ?? t('Nymbot is leading a team'),
        showAvatar: app.settings.avatars,
        steps: run.steps,
        workers: (run.team?['workers'] as num?)?.toInt() ?? 0,
      );
    } else if (run.research != null) {
      progress = ResearchProgress(
        label: run.status ?? t('Nymbot is researching'),
        showAvatar: app.settings.avatars,
        steps: run.steps,
      );
    } else {
      final legs = app.reposOf(run.conv).isNotEmpty || app.connectorsOf(run.conv).isNotEmpty;
      final label = run.status ??
          (app.reposOf(run.conv).isNotEmpty && app.modelOf(run.conv) != null
              ? t('Nymbot is reading your repositories')
              : t('Nymbot is thinking'));
      final Widget status = timedSteps(run.steps)
          ? ElapsedTicker(
              active: true,
              builder: (context, now) => TypingIndicator(
                label: label,
                showAvatar: app.settings.avatars,
                said: run.said,
                steps: timedProgressLines(run.steps, now: now, legs: legs),
              ),
            )
          : TypingIndicator(
              label: label,
              showAvatar: app.settings.avatars,
              said: run.said,
              steps: _progressLines(run.steps, legs: legs),
            );
      final partial = run.draft?.trim() ?? '';
      if (partial.isEmpty) {
        progress = status;
      } else {
        final model = run.model ?? app.modelOf(run.conv);
        final bubble = MessageBubble(
          key: latest
              ? const ValueKey('reply-draft')
              : ValueKey('reply-draft-${run.key}'),
          message: ChatMessage(
            id: 'reply-draft',
            role: ChatRole.bot,
            content: partial,
            pro: model != null,
            model: model?['label'] as String?,
          ),
          draft: true,
          selfPubkey: selfPubkey,
          settings: app.settings,
          onAction: (_, _) {},
          grouped: false,
          avatarGroup: 'reply-draft-${run.key}',
          avatarBelow: avatarBelow,
          modelCatalog: app.mentionCatalog,
        );
        progress = Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            latest ? KeyedSubtree(key: _draftKey, child: bubble) : bubble,
            status,
          ],
        );
      }
    }
    return progress;
  }

  Widget _runEntry(BuildContext context, AppController app, ChatTurn run,
      String selfPubkey, bool latest, bool avatarBelow) {
    return Column(
      key: ValueKey('run-card-${run.key}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        _runProgress(context, app, run, selfPubkey, latest, avatarBelow),
        RunControls(run: run),
      ],
    );
  }

  static Set<Object> _avatarsBelow(List<Object> entries, List<ChatMessage> messages,
      List<int> groupStart, bool Function(Object entry) drafting) {
    final out = <Object>{};
    Object? taken;
    for (final entry in entries.reversed) {
      if (entry is int) {
        final role = messages[entry].role;
        if (role == ChatRole.self) taken = null;
        if (role != ChatRole.bot) continue;
        taken ??= groupStart[entry];
        if (taken != groupStart[entry]) out.add(entry);
      } else if (drafting(entry)) {
        if (taken != null) out.add(entry);
        taken ??= entry;
      }
    }
    return out;
  }

  static const int _splitOver = 40;
  static const int _splitTail = 10;
  static const _tailKey = ValueKey('message-tail');
  String? _splitConv;
  String? _splitId;
  int _splitIndex = 0;

  int _splitOf(String? convId, List<ChatMessage> messages) {
    if (messages.isEmpty) return 0;
    if (_splitConv != convId) {
      _splitConv = convId;
      _splitId = null;
      if (messages.length > _splitOver) {
        _splitIndex = messages.length - _splitTail;
        _splitId = messages[_splitIndex].id;
      }
    }
    final id = _splitId;
    if (id == null) return 0;
    if (_splitIndex < messages.length && messages[_splitIndex].id == id) return _splitIndex;
    final at = messages.lastIndexWhere((m) => m.id == id);
    if (at != -1) return _splitIndex = at;
    if (messages.length <= _splitOver) {
      _splitId = null;
      _settleBottom(++_settling, 4);
      return 0;
    }
    _splitIndex = math.min(_splitIndex, messages.length - _splitTail);
    _splitId = messages[_splitIndex].id;
    return _splitIndex;
  }

  Widget _messages(BuildContext context, AppController app) {
    final runs = [...app.runsIn(app.current), ...app.backgroundCardsIn(app.current)];
    if (app.messages.isEmpty &&
        runs.isEmpty &&
        (app.current == null || app.remoteRunsIn(app.current!).isEmpty)) {
      return _empty(context, app);
    }
    // Anonymous chats show the throwaway key's nym, never the published profile.
    final anonymous = app.current?.anon ?? false;
    final selfPubkey =
        anonymous ? (app.shownAnonPk ?? app.identity.pubkey) : app.identity.pubkey;
    final me = anonymous ? null : app.profiles.of(selfPubkey);
    final offer = _followingUp || _revealId != null
        ? -1
        : latestFollowUps(app.messages);
    final messages = app.messages;
    if (app.mentionCatalog == null &&
        !_makerLookup &&
        messages.any((m) =>
            m.role == ChatRole.bot && m.model != null && m.modelMaker == null && (m.pro ?? true))) {
      _makerLookup = true;
      unawaited(app.ensureMentionCatalog());
    }
    final groupStart = List<int>.filled(messages.length, 0);
    for (var j = 1; j < messages.length; j++) {
      final m = messages[j];
      final previous = messages[j - 1];
      final together = previous.role == m.role &&
          (m.role == ChatRole.self || m.role == ChatRole.bot) &&
          m.at.difference(previous.at).inMinutes.abs() < 10 &&
          DayMark.sameDay(m.at, previous.at);
      groupStart[j] = together ? groupStart[j - 1] : j;
    }
    final before = <int, List<ChatTurn>>{};
    for (final run in runs) {
      final ask = run.askId == null
          ? -1
          : messages.indexWhere((m) => m.id == run.askId);
      var at = messages.length;
      if (ask != -1) {
        final link = run.runId;
        at = ask + 1;
        while (at < messages.length &&
            messages[at].role != ChatRole.self &&
            link.isNotEmpty &&
            messages[at].replyTo == link) {
          at++;
        }
      }
      (before[at] ??= []).add(run);
    }
    final remoteBefore = <int, List<RemoteRun>>{};
    final openConv = app.current;
    for (final r in openConv == null ? const <RemoteRun>[] : app.remoteRunsIn(openConv)) {
      if (runs.any((x) => x.runId == r.replyTo)) continue;
      final ask = messages.indexWhere((m) => m.role == ChatRole.self && m.wire == r.replyTo);
      var at = messages.length;
      if (ask != -1) {
        at = ask + 1;
        while (at < messages.length &&
            messages[at].role != ChatRole.self &&
            messages[at].replyTo == r.replyTo) {
          at++;
        }
      }
      (remoteBefore[at] ??= []).add(r);
    }
    final entries = <Object>[];
    final splitAt = _splitOf(app.current?.id, messages);
    var split = 0;
    for (var i = 0; i <= messages.length; i++) {
      if (i == splitAt) split = entries.length;
      entries.addAll(before[i] ?? const <ChatTurn>[]);
      entries.addAll(remoteBefore[i] ?? const <RemoteRun>[]);
      if (i < messages.length) {
        if (i == 0 || !DayMark.sameDay(messages[i].at, messages[i - 1].at)) {
          entries.add(messages[i].at);
        }
        entries.add(i);
      }
    }
    final latest = runs.isEmpty ? null : runs.last;
    final conv = app.current;
    final streams = <String, ChatTurn>{
      if (conv != null)
        for (final list in remoteBefore.values)
          for (final r in list)
            if (app.liveView(r.replyTo) case final view?) r.replyTo: app.liveCard(view, conv),
    };
    final below = _avatarsBelow(entries, messages, groupStart, (e) {
      final turn = e is ChatTurn ? e : e is RemoteRun ? streams[e.replyTo] : null;
      return turn != null && turn.team == null && turn.research == null && (turn.draft?.trim().isNotEmpty ?? false);
    });
    final transcriptIndex = conv == null
        ? (ids: <String>{}, runs: <String>{})
        : app.transcripts.index(conv.id);

    final inset = readingInset(context);
    _trackDraft(app);
    if (_bubbleConv != conv?.id || _bubbles.length > messages.length * 2 + 64) {
      _bubbleConv = conv?.id;
      _bubbles.clear();
    }
    Widget row(BuildContext context, int e) {
            final entry = entries[e];
            if (entry is DateTime) {
              return SelectionContainer.disabled(child: DayMark(day: entry));
            }
            if (entry is ChatTurn) {
              return SelectionContainer.disabled(
                  child: _runEntry(context, app, entry, selfPubkey,
                      identical(entry, latest), below.contains(entry)));
            }
            if (entry is RemoteRun) {
              final stream = streams[entry.replyTo];
              return SelectionContainer.disabled(
                child: Column(
                  key: ValueKey('remote-card-${entry.replyTo}'),
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (stream != null)
                      _runProgress(context, app, stream, selfPubkey, false, below.contains(entry))
                    else TypingIndicator(
                      label: entry.progress.isNotEmpty
                          ? entry.progress
                          : (entry.label.isNotEmpty ? entry.label : t('Nymbot is working')),
                      showAvatar: app.settings.avatars,
                    ),
                    RemoteRunControls(run: entry, conv: conv),
                  ],
                ),
              );
            }
            final i = entry as int;
            final m = messages[i];
            final grouped = groupStart[i] != i;
            final lastInGroup =
                i + 1 >= messages.length || groupStart[i + 1] != groupStart[i];
            final key = _keys.putIfAbsent(m.id, () => GlobalKey());
            final selfName = app.selfNameIn(app.current, me?.name);
            final covered = m.role == ChatRole.bot && TranscriptBook.covers(transcriptIndex, m);
            final reusable = m.checkpoint == null &&
                m.pendingTool == null &&
                m.prWatch == null &&
                m.proposal == null &&
                m.ask == null &&
                m.staged == null;
            final carries = m.resume != null && app.canCarryOn(m);
            final sig = [
              carries,
              _openActions == m.id,
              _voice.speakingId == m.id,
              _highlighted == m.id,
              i == offer,
              _revealId == m.id,
              grouped,
              lastInGroup,
              below.contains(i),
              messages[groupStart[i]].id,
              app.settings,
              app.settingsRev,
              me?.picture,
              selfName,
              selfPubkey,
              anonymous,
              app.mentionCatalog,
              app.artifactsOf(m.id).length,
              covered,
            ];
            final hit = _bubbles[m.id];
            if (reusable && hit != null && identical(hit.$1, m) && listEquals(hit.$2, sig)) {
              return hit.$3;
            }
            MessageBubble make(int? reveal) => MessageBubble(
              message: m,
              artifacts: app.artifactsOf(m.id),
              actionsOpen: _openActions == m.id,
              onToggleActions: () => _toggleActions(m.id),
              onOpenArtifact: (a) => showArtifact(this.context, a),
              onUndoCheckpoint: m.checkpoint == null ? null : () => _undo(m),
              onBranchAction: m.checkpoint == null ? null : (job, op) => _branch(m, job, op),
              onClosePull: m.checkpoint == null ? null : (pr) => _closePull(m, pr),
              prWatchOf: m.checkpoint == null ? null : (job) => app.prChip(app.current, job),
              onPrWatch: m.checkpoint == null ? null : (job) => _prWatch(m, job),
              onPrFix: m.prWatch?['offer'] == true ? () => _prFix(m) : null,
              prFixCap: PrWatch.fixCap(app.settings.prFixCap),
              approvalCost: (m.pendingTool != null && (m.pendingTool!['state'] ?? 'waiting') == 'waiting') ||
                      (m.proposal != null && Plan.pending(m.proposal))
                  ? app.approvalCost(m)
                  : null,
              onAllowTool: m.pendingTool == null ? null : () => app.allowPendingTool(m),
              onDenyTool: m.pendingTool == null ? null : () => app.denyPendingTool(m),
              onAnswer: m.ask == null ? null : (raw) => app.answerQuestion(m, raw),
              onPlan: m.proposal == null ? null : (raw) => app.decidePlan(m, raw),
              onRevisePlan: m.proposal == null ? null : (text) => app.revisePlan(m, text),
              onAlwaysAllowTool:
                  app.canAlwaysAllow(m.pendingTool) ? () => app.allowPendingToolAlways(m) : null,
              onApplyStaged: m.staged == null ? null : () => _applyStaged(m),
              onDiscardStaged: m.staged == null ? null : () => app.discardStaged(m),
              selfPubkey: selfPubkey,
              selfName: selfName,
              showSelfName: anonymous,
              selfPicture: me?.picture ?? '',
              settings: app.settings,
              grouped: grouped,
              lastInGroup: lastInGroup,
              avatarGroup: messages[groupStart[i]].id,
              avatarBelow: below.contains(i),
            modelCatalog: app.mentionCatalog,
              speaking: _voice.speakingId == m.id,
              highlighted: _highlighted == m.id,
              onAction: _messageAction,
              followUps: i == offer ? m.followUps : const [],
              onFollowUp: (text) => _followUp(m, text),
              onEditFollowUp: _editFollowUp,
              reveal: reveal,
              hasTranscript: covered,
            );
            final Widget bubble = _revealId == m.id
                ? ValueListenableBuilder<int>(
                    valueListenable: _revealAt,
                    builder: (_, at, _) => make(at),
                  )
                : make(null);
            final credit = CreditNote.of(m);
            final extra = m.pending != null
                ? PendingActions(message: m, onEdit: _takePending)
                : m.runCap != null
                    ? RunCapActions(message: m)
                    : m.role == ChatRole.bot && m.steerOffer != null
                        ? SteerOfferActions(message: m)
                        : carries && credit != null
                            ? Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  CreditActions(message: m, note: credit),
                                  CarryOnActions(message: m),
                                ],
                              )
                            : carries
                                ? CarryOnActions(message: m)
                                : credit != null
                                    ? CreditActions(message: m, note: credit)
                                    : null;
            final out = KeyedSubtree(
              key: key,
              child: extra == null
                  ? bubble
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisSize: MainAxisSize.min,
                      children: [bubble, SelectionContainer.disabled(child: extra)],
                    ),
            );
            if (reusable) _bubbles[m.id] = (m, sig, out);
            return out;
    }

    return StickyAvatarScope(
      child: NotificationListener<ScrollNotification>(
        onNotification: _threadScrolled,
        child: SelectionArea(
          child: ThreadView(
            key: const ValueKey('message-list'),
            controller: _scroll,
            physics: const AlwaysScrollableScrollPhysics(),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            center: _tailKey,
            anchor: split == 0 ? 0 : 1,
            slivers: [
              SliverPadding(
                padding: EdgeInsets.fromLTRB(inset, split == 0 ? 0 : 12, inset, 0),
                sliver: SliverList.builder(
                  itemCount: split,
                  itemBuilder: (context, i) => row(context, split - 1 - i),
                ),
              ),
              SliverPadding(
                key: _tailKey,
                padding: EdgeInsets.fromLTRB(inset, split == 0 ? 12 : 0, inset, 16),
                sliver: SliverList.builder(
                  itemCount: entries.length - split,
                  itemBuilder: (context, i) => row(context, split + i),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  final Map<String, (ChatMessage, List<Object?>, Widget)> _bubbles = {};
  String? _bubbleConv;

  void _takePending(String text) {
    _input.setMarkdown(text);
    _lastInput = _input.text;
    setState(() => _hasText = text.trim().isNotEmpty);
    _inputFocus.requestFocus();
  }

  Widget _supportEmpty(BuildContext context) =>
      NotificationListener<ScrollNotification>(
        onNotification: _threadScrolled,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.all(20),
          child: ReadingColumn(
            child: Column(
              key: const ValueKey('support-empty'),
              mainAxisSize: MainAxisSize.min,
              children: [
                const SizedBox(height: 20),
                Text(t('Nymbot support'),
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                Text(
                  t('Messages here go to the Nymbot developer as end-to-end '
                      'encrypted private messages from your own key. Replies show '
                      'up here.'),
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).hintColor, fontSize: NymType.md),
                ),
              ],
            ),
          ),
        ),
      );

  Widget _empty(BuildContext context, AppController app) {
    if (app.current?.support ?? false) return _supportEmpty(context);
    final bot = app.activeBot;
    final starters = bot != null && bot.starters.isNotEmpty
        ? [for (final s in bot.starters) (bot.name, s)]
        : <(String, String)>[
      (
        t('Explain something'),
        t('Explain how compound interest works, with a simple example.')
      ),
      (
        t('Work in a repo'),
        t('Read the repositories I connected and tell me where the retry logic gives up too early.')
      ),
      (
        t('Write code'),
        t('Write a script that renames every photo in a folder by the date it was taken.')
      ),
      (
        t('Compare options'),
        t('Compare an electric car and a hybrid, and tell me when each one makes sense.')
      ),
      (t('Generate a picture'), '?image a lighthouse at dusk, long exposure, muted palette'),
          ];

    return NotificationListener<ScrollNotification>(
      onNotification: _threadScrolled,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.all(20),
        child: ReadingColumn(
          key: const ValueKey('empty-column'),
          child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 20),
            const NymAvatar(seed: 'nymbot', size: 52, bot: true),
            const SizedBox(height: 12),
            Text(bot?.name ?? t('Ask Nymbot anything'),
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Text(
              bot != null
                  ? (bot.tagline.isNotEmpty
                      ? bot.tagline
                      : t('This chat answers the way that bot was written to.'))
                  : t('End-to-end encrypted, paid a reply at a time. Type ? for '
                      'commands, or start with one of these.'),
              textAlign: TextAlign.center,
              style: TextStyle(color: Theme.of(context).hintColor, fontSize: NymType.md),
            ),
            const SizedBox(height: 16),
            for (final s in starters)
              Card(
                margin: const EdgeInsets.only(bottom: 6),
                child: ListTile(
                  dense: true,
                  title: Text(s.$1, style: const TextStyle(fontSize: NymType.base)),
                  subtitle: Text(s.$2, style: const TextStyle(fontSize: NymType.sm)),
                  onTap: () {
                    _input.setMarkdown(s.$2);
                    setState(() {});
                    _focusComposer();
                  },
                ),
              ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              alignment: WrapAlignment.center,
              children: [
                for (final tip in const ['?help', '?balance', '?model', '?git', '?prompt', '?anon'])
                  ActionChip(
                    label: Text(tip, style: const TextStyle(fontSize: NymType.sm)),
                    onPressed: () {
                      _input.setMarkdown(tip);
                      setState(() => _suggestTerm = tip);
                      _focusComposer();
                    },
                  ),
              ],
            ),
          ],
          ),
        ),
      ),
    );
  }

  Widget _composer(BuildContext context, AppController app) {
    final support = app.current?.support ?? false;
    final estimate = app.estimate(_input.markdown);
    final beside = desktopLayout(context) && !_sidebarHidden;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final tablet = MediaQuery.sizeOf(context).shortestSide >= 600;
    return SafeArea(
      top: false,
      left: !tablet && (!beside || rtl),
      right: !tablet && (!beside || !rtl),
      child: Container(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: Theme.of(context).dividerColor)),
        ),
        padding: EdgeInsets.fromLTRB(12, 8, 12, support ? 8 : 0),
        child: ReadingColumn(
          key: const ValueKey('composer-column'),
          child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (Mentions.typing(support ? '' : _suggestTerm) case final query?)
              MentionSuggestions(
                query: query,
                catalog: app.mentionCatalog,
                onPick: (m) => _completeMention(m, query.fresh),
              ),
            if (!support &&
                _suggestTerm.startsWith('?') &&
                !_suggestTerm.contains(' '))
              CommandSuggestions(
                term: _suggestTerm,
                onPick: (c) {
                  _input.setMarkdown('?${c.name}${c.args.isEmpty ? '' : ' '}');
                  setState(() => _suggestTerm = c.args.isEmpty ? '' : '?${c.name} ');
                  if (c.args.isEmpty) _send();
                },
              ),
            if (!support && RegExp(r'^/[A-Za-z0-9-]*$').hasMatch(_suggestTerm))
              SkillSuggestions(
                term: _suggestTerm,
                skills: app.allSkills,
                onPick: (s) {
                  _input.setMarkdown('/${Skills.slugOf(s)} ');
                  setState(() => _suggestTerm = '');
                },
              ),
            DocTray(convId: app.current?.id),
            if (app.attachments.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    // Pictures upload as soon as they are attached, since the message carries the link.
                    for (final a in app.attachments)
                      InputChip(
                        avatar: a.uploading
                            ? const SizedBox(
                                width: 13,
                                height: 13,
                                child: CircularProgressIndicator(strokeWidth: 2))
                            : a.uploadError != null
                                ? Icon(Icons.error_outline,
                                    size: 15,
                                    color: Theme.of(context).colorScheme.error)
                                : ViewerItem.attachment(a) != null
                                ? AttachmentThumb(attachment: a, size: 24)
                                : NymGlyph(
                                    switch (a.kind) {
                                      AttachmentKind.image => 'picture',
                                      AttachmentKind.video => 'film',
                                      AttachmentKind.text => 'artifacts',
                                      AttachmentKind.archive => 'archive',
                                    },
                                    size: 15),
                        tooltip: a.uploadError,
                        label: Semantics(
                          label: a.viewable ? t('Open {name}', {'name': a.name}) : null,
                          excludeSemantics: a.viewable,
                          child: Text(
                            a.uploading
                                ? '${a.name} · ${t('uploading…')}'
                                : (a.uploadError != null
                                    ? '${a.name} · ${t('not uploaded')}'
                                    : '${a.name} · ${a.measure}'),
                            style: TextStyle(
                              fontSize: NymType.xs,
                              color: a.uploadError != null
                                  ? Theme.of(context).colorScheme.error
                                  : null,
                            ),
                          ),
                        ),
                        onPressed: ViewerItem.attachment(a) != null
                            ? () => MediaViewer.openAttachments(
                                context, app.attachments, a)
                            : a.viewable
                                ? () => showAttachmentText(context, a)
                                : null,
                        deleteButtonTooltipMessage: t('Remove'),
                        onDeleted: () => app.removeAttachment(a.id),
                      ),
                  ],
                ),
              ),
            if (app.quote != null)
              Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.fromLTRB(8, 4, 4, 4),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(
                        color: Theme.of(context).colorScheme.secondary, width: 2),
                  ),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        app.quote!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                            fontSize: NymType.sm, color: Theme.of(context).hintColor),
                      ),
                    ),
                    IconButton(
                      icon: const NymGlyph('close', size: 15),
                      tooltip: t('Remove the quote'),
                      visualDensity: VisualDensity.compact,
                      onPressed: () => app.setQuote(null),
                    ),
                  ],
                ),
              ),
            if (_dictation == 'recording' || _dictation == 'sending')
              _dictationStrip(context),
            Row(
              key: const ValueKey('composer-row'),
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                IconButton(
                  icon: const NymGlyph('attach', size: 20),
                  tooltip: support
                      ? t('Attachments cannot be sent to support.')
                      : t('Attach a file'),
                  onPressed: support ? null : _attach,
                ),
                Expanded(
                  child: CodeFrame(
                    controller: _input,
                    scroll: _inputScroll,
                    child: ImagePasteScope(
                      limit: Attachments.maxImageSourceBytes,
                      onImage: _onPastedImage,
                      child: TextField(
                      controller: _input,
                      focusNode: _inputFocus,
                      scrollController: _inputScroll,
                      textCapitalization: TextCapitalization.sentences,
                      contentInsertionConfiguration:
                          ImagePasteScope.keyboardInsertion(_onPastedImage),
                      contextMenuBuilder: (context, state) =>
                          ImagePasteScope.contextMenu(context, state,
                              limit: Attachments.maxImageSourceBytes,
                              onImage: _onPastedImage),
                      minLines: 1,
                      maxLines: 6,
                      textInputAction: TextInputAction.newline,
                      onChanged: (v) {
                        // Only a paste can add this much in one change; it becomes an attachment.
                        final run = _insertedRun(_lastInput, v);
                        if (run != null && Attachments.pasteIsLong(run)) {
                          final rest = _input.markdown.replaceFirst(run, '');
                          final refused = Attachments.pasteRefused(run);
                          if (refused == null) {
                            app.addAttachment(Attachments.fromText(run,
                                id: bytesToHex(randomBytes(8))));
                          }
                          _input.setMarkdown(rest);
                          _lastInput = _input.text;
                          final conv = app.current;
                          if (conv != null) app.store.setDraft(conv.id, rest);
                          if (refused != null) _say(refused);
                          return;
                        }
                        _lastInput = v;
                        final conv = app.current;
                        if (conv != null) app.store.draftSoon(conv.id, _input.markdown);
                        final mentioning = Mentions.typing(v) != null;
                        if (mentioning && app.mentionCatalog == null) {
                          unawaited(app.ensureMentionCatalog());
                        }
                        final next = (v.startsWith('?') || v.startsWith('/') || mentioning) ? v : '';
                        final has = v.trim().isNotEmpty;
                        if (next != _suggestTerm || has != _hasText) {
                          setState(() {
                            _suggestTerm = next;
                            _hasText = has;
                          });
                        }
                      },
                      decoration: InputDecoration(
                        hintText: support
                            ? t('Write to the Nymbot developer')
                            : _composerHint(app.activeMediaModel, app.attachments,
                                desktopLayout(context) && _mouse
                                    ? app.settings.sendOnEnter
                                    : null),
                        hintMaxLines: 1,
                        hintStyle: TextStyle(
                          fontSize: NymType.sm,
                          color: Theme.of(context).hintColor.withValues(alpha: 0.7),
                        ),
                        suffixIcon: !support &&
                                Dictation.supported &&
                                (_dictation != null || _inputEmpty)
                            ? IconButton(
                                key: const ValueKey('mic'),
                                onPressed: _dictation == 'starting' ||
                                        _dictation == 'sending'
                                    ? null
                                    : _toggleDictation,
                                tooltip: _dictation == 'recording'
                                    ? t('Stop and transcribe')
                                    : t('Dictate a message'),
                                isSelected: _dictation == 'recording',
                                icon: const NymGlyph('mic', size: 20),
                                selectedIcon: NymGlyph('mic',
                                    size: 20, color: Theme.of(context).danger),
                              )
                            : null,
                      ),
                    ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                if (app.sending) ...[
                  IconButton.filledTonal(
                    onPressed: () => app.stop(),
                    tooltip: t('Stop every reply in this chat'),
                    style: IconButton.styleFrom(
                      foregroundColor: Theme.of(context).danger,
                      backgroundColor:
                          Theme.of(context).danger.withValues(alpha: 0.16),
                    ),
                    icon: const NymGlyph('stop', size: 20, filled: true),
                  ),
                  const SizedBox(width: 6),
                ],
                IconButton.filledTonal(
                  key: const ValueKey('send'),
                  onPressed: _inputEmpty ? null : () => _send(),
                  tooltip: t('Send'),
                  icon: const NymGlyph('send', size: 20),
                ),
              ],
            ),
            LayoutBuilder(
              builder: (context, box) {
                final hints = Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                    if (support)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          t('Sent to the developer as an encrypted private message. Free.'),
                          key: const ValueKey('support-hint'),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (app.researchHint(_input.markdown) != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          app.researchHint(_input.markdown)!,
                          key: const ValueKey('research-hint'),
                          style:
                              TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (_mentionFor(app) case final mentioned?)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          mentionHint(mentioned, app.catalogPricing),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (PictureEdit.editing(
                            _input.markdown, app.attachments, app.activeMediaModel) &&
                        PictureEdit.instruction(_input.markdown).isEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          PictureEdit.hint(),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (app.repoNeedsPro)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Wrap(
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 6,
                          children: [
                            Text(
                              t('Only a Pro model can read a repository — pick one with ?model, or this chat answers without it.'),
                              style:
                                  TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                            ),
                            TextButton(
                              key: const ValueKey('repo-pick-pro'),
                              style: TextButton.styleFrom(
                                visualDensity: VisualDensity.compact,
                                textStyle: const TextStyle(fontSize: NymType.sm),
                              ),
                              onPressed: () => unawaited(showModelsSheet(context)),
                              child: Text(t('Pick a Pro model')),
                            ),
                          ],
                        ),
                      )
                    else if (app.settings.showCostEstimate &&
                        _input.markdown.trim().isNotEmpty &&
                        app.onFreeReplies)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          app.freeLeft == null
                              ? t('Free reply')
                              : t('Free reply · {n} left today', {'n': figure(app.freeLeft)}),
                          key: const ValueKey('free-hint'),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (app.settings.showCostEstimate && _input.markdown.trim().isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          withCapRoom(app, ChatEngine.estimateLine(estimate)),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (_input.markdown.trim().isNotEmpty && app.capRoomLine.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          app.capRoomLine,
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      )
                    else if (_inputEmpty && app.attachments.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          t('Write a message to send with the attachment.'),
                          key: const ValueKey('attachment-only-hint'),
                          style: TextStyle(fontSize: NymType.xs, color: Theme.of(context).hintColor),
                        ),
                      ),
                    ],
                  );
                final meter = support
                    ? null
                    : ConstrainedBox(
                        constraints: BoxConstraints(maxWidth: box.maxWidth * 0.6),
                        child: Builder(builder: (context) {
                          final use = app.contextUse(_input.markdown);
                          return ContextMeter(
                            use: use,
                            live: app.liveContext(use),
                            onTap: () => unawaited(showContextSheet(context, draft: _input.markdown)),
                          );
                        }),
                      );
                if (!support && box.maxWidth < 560 && app.activeRepos.isNotEmpty) {
                  return Column(
                    key: const ValueKey('composer-foot-stacked'),
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          ConstrainedBox(
                            constraints: BoxConstraints(maxWidth: box.maxWidth * 0.4),
                            child: const RepoPill(),
                          ),
                          const Spacer(),
                          ?meter,
                        ],
                      ),
                      hints,
                    ],
                  );
                }
                return Row(children: [
                  if (!support && app.activeRepos.isNotEmpty) ...[
                    ConstrainedBox(
                      constraints: BoxConstraints(maxWidth: math.min(288, box.maxWidth * 0.4)),
                      child: const RepoPill(),
                    ),
                    const SizedBox(width: 2),
                  ],
                  Expanded(child: hints),
                  ?meter,
                ]);
              },
            ),
          ],
          ),
        ),
      ),
    );
  }

  Future<void> _rename() async {
    final app = AppScope.read(context);
    final conv = app.current;
    if (conv == null) return;
    await renameChatDialog(context, app, conv);
  }

  Future<void> _menu(AppController app, {Conversation? target, Offset? at}) async {
    final conv = target ?? app.current;
    if (conv == null) return;
    final choice = await showChatMenu(context, conv, at: at);
    if (choice == null || !mounted) return;
    if (choice == 'find') {
      if (conv.id != app.current?.id) await app.open(conv);
      if (!mounted) return;
      _scaffoldKey.currentState?.closeDrawer();
      setState(() => _findTerm = '');
      return;
    }
    await runChatMenuChoice(context, app, conv, choice);
  }

  Future<void> _rowMenu(Conversation conv, Offset? at) =>
      _menu(AppScope.read(context), target: conv, at: at);
}

/// Runs a chat-menu item against [conv], which may not be the chat on screen.
Future<void> runChatMenuChoice(BuildContext context, AppController app,
    Conversation conv, String choice) async {
  final elsewhere = conv.id != app.current?.id;
  final messenger = ScaffoldMessenger.of(context);
  // Selecting is awaited, so the context must be rechecked afterwards.
  Future<bool> select() async {
    if (elsewhere) await app.open(conv);
    return context.mounted;
  }

  switch (choice) {
    case 'rename':
      await renameChatDialog(context, app, conv);
    case 'pin':
      await app.togglePin(target: conv);
    case 'archive':
      await app.toggleArchive(target: conv);
    case 'duplicate':
      await app.duplicateCurrent(target: conv);
    case 'system':
      if (await select() && context.mounted) await showSystemPromptSheet(context);
    case 'tags':
      if (await select() && context.mounted) await showTagsSheet(context);
    case 'stats':
      if (await select() && context.mounted) await showStatsSheet(context);
    case 'caps':
      await showCapsSheet(context, conv);
    case 'permissions':
      await showChatPermissions(context, conv);
    case 'share-link':
      await showShareChatSheet(context, app, conv,
          elsewhere ? app.store.messages(conv.id) : app.messages);
    case 'share':
      await SharePlus.instance.share(ShareParams(
        text: Transcript.markdown(conv,
            shownMessages(elsewhere ? app.store.messages(conv.id) : app.messages),
            repos: reposOf(app, conv)),
        subject: conv.title.isEmpty ? 'Nymbot' : conv.title,
      ));
    case 'export-md':
      await exportChat(app, conv, 'md');
    case 'export-txt':
      await exportChat(app, conv, 'txt');
    case 'export-json':
      await exportChat(app, conv, 'json');
    case 'copy':
      await Clipboard.setData(ClipboardData(text: Transcript.markdown(
          conv,
          shownMessages(elsewhere ? app.store.messages(conv.id) : app.messages),
          repos: reposOf(app, conv))));
      messenger
        ..clearSnackBars()
        ..showSnackBar(SnackBar(
            content: UiText(t('Copied.')),
            duration: const Duration(seconds: 3)));
    case 'clear':
      final before = await app.clearCurrent(target: conv);
      if (before != null) {
        messenger
          ..clearSnackBars()
          ..showSnackBar(SnackBar(
            persist: false,
            content: UiText(t('Cleared.')),
            duration: const Duration(seconds: 8),
            action: SnackBarAction(
                label: t('Undo'), onPressed: () => app.restore(before)),
          ));
      }
    case 'delete':
      await confirmDeleteChat(context, app, conv);
  }
}

List<GitRepo> reposOf(AppController app, Conversation conv) =>
    app.repos.where((r) => conv.repoIds.contains(r.id)).toList();

Future<void> exportChat(
    AppController app, Conversation conv, String format) async {
  final messages =
      conv.id == app.current?.id ? app.messages : app.store.messages(conv.id);
  final title = conv.title.isEmpty ? t('New chat') : conv.title;
  switch (format) {
    case 'json':
      await ShareFile.text(Backup.chat(conv, messages, transcripts: app.transcripts.listFor(conv.id)),
          name: Backup.fileName(title, 'json'),
          mime: 'application/json',
          subject: title);
    case 'txt':
      await ShareFile.text(Transcript.plain(conv, shownMessages(messages)),
          name: Backup.fileName(title, 'txt'),
          mime: 'text/plain',
          subject: title);
    default:
      await ShareFile.text(
          Transcript.markdown(conv, shownMessages(messages), repos: reposOf(app, conv)),
          name: Backup.fileName(title, 'md'),
          mime: 'text/markdown',
          subject: title);
  }
}

Future<void> renameChatDialog(
    BuildContext context, AppController app, Conversation conv) async {
  final controller = TextEditingController(text: conv.title);
  controller.selection =
      TextSelection(baseOffset: 0, extentOffset: controller.text.length);
  final value = await showNymDialog<String>(
    context: context,
    builder: (context) => AlertDialog(
      scrollable: true,
      title: Text(t('Name this chat')),
      content: TextField(
        controller: controller,
        autofocus: true,
        textCapitalization: TextCapitalization.sentences,
        textInputAction: TextInputAction.done,
        onSubmitted: (value) => Navigator.pop(context, value),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context), child: Text(t('Cancel'))),
        FilledButton(
          onPressed: () => Navigator.pop(context, controller.text),
          child: Text(t('Save')),
        ),
      ],
    ),
  );
  if (value != null) await app.renameCurrent(value, target: conv);
}

Future<void> confirmDeleteChat(
    BuildContext context, AppController app, Conversation conv) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(t('Delete this chat?')),
      content: Text(
        t('Its messages are encrypted to your key and cannot be recovered.'),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(t('Cancel'))),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: Theme.of(context).danger),
          onPressed: () => Navigator.pop(context, true),
          child: Text(t('Delete')),
        ),
      ],
    ),
  );
  if (ok == true) await app.deleteCurrent(target: conv);
}

class _ChatDrawer extends StatefulWidget {
  const _ChatDrawer(
      {super.key,
      required this.onJump,
      this.onMenu,
      this.docked = false,
      this.railed = false});

  final bool railed;

  final Future<void> Function(Conversation conv, Offset? at)? onMenu;

  final Future<void> Function(ArtifactJump jump) onJump;
  final bool docked;

  @override
  State<_ChatDrawer> createState() => _ChatDrawerState();
}

class _ChatDrawerState extends State<_ChatDrawer> {
  static const _menuOpenKey = 'menuOpen';
  static const double _headStart = 16;
  static const double _headEnd = 24;
  static const double _headGap = 16;
  static const double _markSize = 26;
  bool _libraryOpen = false;
  int? _artifactCount;
  final Map<String, (List<Object?>, Widget)> _rowCache = {};
  late final TextEditingController _search;

  @override
  void initState() {
    super.initState();
    final app = AppScope.read(context);
    _libraryOpen = app.store.getBool(_menuOpenKey);
    _search = TextEditingController(text: app.convSearch);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      setState(() => _artifactCount = artifactIndex(AppScope.read(context)).length);
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _chatMenu(Conversation conv, Offset? at) async {
    final app = AppScope.read(context);
    final menu = widget.onMenu;
    if (menu != null) {
      await menu(conv, at);
      return;
    }
    final choice = await showChatMenu(context, conv, at: at);
    if (choice == null || !mounted) return;
    await runChatMenuChoice(context, app, conv, choice);
  }

  Future<void> _refresh() async {
    final round = await AppScope.read(context).refreshSync();
    if (!mounted || round.isOk) return;
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(
        content: UiText(round.state == 'skipped'
            ? t('Sync is off, so there is nothing to bring in.')
            : t('Could not sync just now. Try again in a moment.')),
        duration: const Duration(seconds: 3),
      ));
  }

  Future<void> _openArtifactLibrary() async {
    final jump = await showArtifactLibrarySheet(context);
    if (!mounted) return;
    setState(() => _artifactCount = artifactIndex(AppScope.read(context)).length);
    if (jump == null) return;
    _close();
    await widget.onJump(jump);
  }

  int? _menuCount(AppController app, String entry) => switch (entry) {
        'workspace' => app.workspaces.length,
        'bot' => app.bots.length,
        'artifacts' => _artifactCount,
        'scheduled' => app.schedules.where((s) => s.enabled).length,
        'running' => app.runningCount,
        _ => null,
      };

  void _close() {
    if (!widget.docked && mounted) Navigator.pop(context);
  }

  void _toggleMenu() {
    setState(() => _libraryOpen = !_libraryOpen);
    unawaited(AppScope.read(context).store.setBool(_menuOpenKey, _libraryOpen));
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.watch(context, _drawerPick);
    final folders = {for (final f in app.folders) f.id: f.name};

    String groupOf(Conversation c) {
      if (c.pinned) return t('Pinned');
      switch (app.settings.grouping) {
        case SidebarGrouping.flat:
          return '';
        case SidebarGrouping.folder:
          return folders[c.folderId] ?? t('No folder');
        case SidebarGrouping.date:
          final now = DateTime.now();
          bool since(int days) => !c.updatedAt.isBefore(DateTime(now.year, now.month, now.day - days));
          if (since(0)) return t('Today');
          if (since(1)) return t('Yesterday');
          if (since(6)) return t('This week');
          if (since(29)) return t('This month');
          return t('Older');
      }
    }

    final byGroup = <String, List<Conversation>>{};
    for (final conv in app.visibleConversations) {
      byGroup.putIfAbsent(groupOf(conv), () => []).add(conv);
    }
    final list = [for (final group in byGroup.values) ...group];

    final theme = Theme.of(context);
    final rows = <Widget>[];
    String? group;
    for (final conv in list) {
      final label = groupOf(conv);
      if (label.isNotEmpty && label != group) {
        group = label;
        rows.add(Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Text(
            label.toUpperCase(),
            style: TextStyle(
              fontSize: NymType.xxs,
              letterSpacing: 1.1,
              color: Theme.of(context).hintColor,
            ),
          ),
        ));
      }
      final repos = app.repos.where((r) => conv.repoIds.contains(r.id)).toList();
      final bits = <String>[];
      if (repos.isNotEmpty) bits.add(repos.map((r) => r.display).join(', '));
      if (conv.tags.isNotEmpty) bits.add(conv.tags.map((x) => '#$x').join(' '));
      final busy = app.sendingIn(conv);
      final sig = [
        conv,
        theme,
        app.settings,
        app.settingsRev,
        conv.id == app.current?.id,
        conv.pinned,
        conv.title,
        conv.anon,
        conv.support,
        conv.unread,
        busy,
        bits.join(' · '),
      ];
      final held = _rowCache[conv.id];
      if (held != null && listEquals(held.$1, sig)) {
        rows.add(held.$2);
        continue;
      }
      final row = GestureDetector(
        excludeFromSemantics: true,
        onSecondaryTapUp: (details) => _chatMenu(conv, details.globalPosition),
        child: ListTile(
        dense: true,
        selected: conv.id == app.current?.id,
        selectedTileColor:
            Theme.of(context).colorScheme.primary.withValues(alpha: 0.10),
        leading: conv.pinned
            ? NymGlyph('pin',
                size: 15, filled: true, color: Theme.of(context).lightning)
            : null,
        horizontalTitleGap: conv.pinned ? null : 0,
        title: Text(
          conv.support
              ? t('Support')
              : conv.title.isEmpty
                  ? t('New chat')
                  : conv.title,
          overflow: TextOverflow.ellipsis,
        ),
        subtitle: bits.isEmpty
            ? null
            : Text(bits.join(' · '),
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                    fontSize: NymType.xs, color: Theme.of(context).nym.textFaint)),
        // The chat header's menu, on the row, so a chat need not be opened first.
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (busy)
              const Padding(
                padding: EdgeInsets.only(right: 3),
                child: BusyDots(key: ValueKey('chat-busy')),
              ),
            if (conv.anon)
              const Padding(
                padding: EdgeInsets.only(left: 4),
                child: AnonBadge(),
              ),
            if (conv.support)
              const Padding(
                padding: EdgeInsets.only(left: 4),
                child: SupportBadge(),
              ),
            if (conv.support && conv.unread > 0)
              Padding(
                padding: const EdgeInsets.only(left: 4),
                child: UnreadBadge(count: conv.unread),
              ),
            Builder(
              builder: (button) => IconButton(
                icon: const NymGlyph('more', size: 18, filled: true),
                tooltip: t('Chat options'),
                visualDensity: const VisualDensity(horizontal: -1, vertical: -1),
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                onPressed: () => _chatMenu(conv, chatMenuAnchor(button)),
              ),
            ),
          ],
        ),
        onTap: () async {
          await app.open(conv);
          _close();
        },
        ),
      );
      _rowCache[conv.id] = (sig, row);
      rows.add(row);
    }
    if (_rowCache.length > list.length * 2 + 64) _rowCache.clear();

    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 3.0);
    final head = <Widget>[
      LayoutBuilder(builder: (context, box) {
        final fresh = t('New');
        final room = box.maxWidth -
            _headStart -
            _headEnd -
            _headGap -
            kMinInteractiveDimension * (creditPurchasesDisabled ? 1 : 2) -
            _markSize;
        return ListTile(
          contentPadding: const EdgeInsetsDirectional.only(
              start: _headStart, end: _headEnd),
          horizontalTitleGap: _headGap,
          title: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Semantics(
              label: 'Nymbot',
              image: true,
              child: const NymbotMark(key: ValueKey('drawer-brand'), size: _markSize),
            ),
          ),
          trailing: widget.railed ? null : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              IconButton(
                icon: const NymGlyph('info', size: 20),
                tooltip: t('About Nymbot'),
                onPressed: () => showAboutSheet(context),
              ),
              if (!creditPurchasesDisabled)
                IconButton(
                  key: const ValueKey('drawer-wallet'),
                  icon: const NymGlyph('wallet', size: 20),
                  tooltip: t('Wallet'),
                  onPressed: () => showWalletSheet(context),
                ),
              LabelButton(
                key: const ValueKey('drawer-new-chat'),
                icon: const NymGlyph('plus', size: 20),
                label: fresh,
                filled: true,
                tooltip: t('New chat'),
                labelled: LabelButton.widthOf(context, fresh, iconSize: 20) <= room,
                onPressed: () async {
                  await app.newConversation();
                  _close();
                },
              ),
            ],
          ),
        );
      }),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: TextField(
          key: const ValueKey('drawer-search'),
          controller: _search,
          decoration: InputDecoration(
            isDense: true,
            hintText: t('Search chats'),
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(
                    key: const ValueKey('drawer-search-clear'),
                    icon: const NymGlyph('close', size: 16),
                    tooltip: t('Clear search'),
                    onPressed: () {
                      _search.clear();
                      app.setSearch('');
                      setState(() {});
                    },
                  ),
          ),
          onChanged: (term) {
            app.setSearch(term);
            setState(() {});
          },
        ),
      ),
      SizedBox(
        height: math.max(44, 42 * scale),
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          children: [
            for (final filter in <(String, String)>[
              ('all', t('All')),
              ('pinned', t('Pinned')),
              ('repos', t('Repos')),
              ('anon', t('Anon')),
              ('archived', t('Archive')),
            ])
              Padding(
                padding: const EdgeInsets.only(right: 5),
                child: ChoiceChip(
                  label: Text(filter.$2, style: const TextStyle(fontSize: NymType.xs)),
                  selected: app.convFilter == filter.$1,
                  visualDensity: const VisualDensity(horizontal: -2, vertical: -1),
                  materialTapTargetSize: MaterialTapTargetSize.padded,
                  onSelected: (_) => app.setFilter(filter.$1),
                ),
              ),
          ],
        ),
      ),
    ];
    final toggle = widget.railed ? <Widget>[] : <Widget>[
      const Divider(height: 1),
      InkWell(
        key: const ValueKey('drawer-menu-toggle'),
        onTap: _toggleMenu,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  t('Menu'),
                  style: TextStyle(
                    fontSize: NymType.xs,
                    letterSpacing: 0.4,
                    color: Theme.of(context).hintColor,
                  ),
                ),
              ),
              AnimatedRotation(
                turns: _libraryOpen ? 0 : -0.25,
                duration: reducedMotion(context)
                    ? Duration.zero
                    : const Duration(milliseconds: 150),
                child: const NymGlyph('chevron', size: 16),
              ),
            ],
          ),
        ),
      ),
    ];
    final menu = <Widget>[
      if (_libraryOpen)
        for (final entry in <(String, String, Future<void> Function())>[
          ('repositories', t('Repositories'),
              () => showReposSheet(context)),
          ('connectors', t('Connectors'),
              () => showConnectorsSheet(context)),
          ('prompt-library', t('Prompt library'), () async {
            final picked = await showPromptsSheet(context);
            if (picked != null) app.queueInput(picked);
            if (picked != null) _close();
          }),
          ('personas', t('Personas'), () => showPersonasSheet(context)),
          ('skills', t('Skills'), () async {
            final picked = await showSkillsSheet(context);
            if (picked != null) app.queueInput(picked);
            if (picked != null) _close();
          }),
          ('workspace', t('Workspaces'), () => showWorkspacesSheet(context)),
          ('bot', t('Bots'), () => showBotsSheet(context)),
          ('artifacts', t('Artifacts'), _openArtifactLibrary),
          ('scheduled', t('Scheduled'), () async {
            final went = await showSchedulesSheet(context);
            if (went != null) _close();
          }),
          ('running', t('Running now'), () => showRunningNow(context)),
          ('saved-messages', t('Saved messages'), () async {
            await showSavedMessagesSheet(context);
          }),
          ('memory', t('Memory'), () => showMemorySheet(context)),
          ('api', t('API'), () => showApiSheet(context)),
          ('settings', t('Settings'), () => showAppearanceSheet(context)),
          ('help', t('Help'), () => showHelpSheet(context)),
          ('keyboard', t('Getting around'),
              () => showShortcutsSheet(context)),
        ])
          ListTile(
            dense: true,
            visualDensity: VisualDensity.compact,
            key: ValueKey('drawer-menu-${entry.$1}'),
            leading: NymGlyph.has(entry.$1)
                ? NymGlyph(entry.$1, size: 18)
                : entry.$1 == 'running'
                    ? const NymGlyph('tasks', size: 18)
                    : const Icon(Icons.keyboard_outlined, size: 18),
            title: Text(entry.$2, style: const TextStyle(fontSize: NymType.md)),
            trailing: switch (_menuCount(app, entry.$1)) {
              final int n when n > 0 => Text('$n',
                  key: ValueKey('drawer-count-${entry.$1}'),
                  style: TextStyle(
                      fontSize: NymType.sm, color: Theme.of(context).hintColor)),
              _ => null,
            },
            onTap: entry.$3,
          ),
    ];
    final profile = <Widget>[
      const Divider(height: 1),
      ListTile(
        key: const ValueKey('drawer-profile'),
        leading: Stack(
          clipBehavior: Clip.none,
          children: [
            NymAvatar(
              seed: app.identity.pubkey,
              size: 28,
              picture: app.profiles.of(app.identity.pubkey).picture,
            ),
            Positioned(
              right: -5.5,
              bottom: -5.5,
              child: NymGlyph(
                'dot',
                size: 18,
                filled: true,
                color: app.relaysUp > 0
                    ? Theme.of(context).colorScheme.primary
                    : Theme.of(context).disabledColor,
              ),
            ),
          ],
        ),
        title: Builder(builder: (context) {
          if (app.identity.pubkey.isEmpty) return const Text('');
          final who = app.profiles.of(app.identity.pubkey);
          final nick = app.nickname;
          return Row(
            children: [
              Flexible(
                child: Text(
                  nick.isNotEmpty ? nick : who.name,
                  key: const ValueKey('drawer-identity-name'),
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontFamily: who.hasProfile || nick.isNotEmpty ? null : 'monospace',
                    fontSize: NymType.md,
                    color: Theme.of(context).textTheme.bodyMedium?.color,
                  ),
                ),
              ),
              if (who.nip05.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: NymGlyph('verified',
                      size: 12, color: Theme.of(context).colorScheme.secondary),
                ),
            ],
          );
        }),
        subtitle: widget.railed || app.standardBalance == null
            ? Text(t('{n} relays', {'n': app.relaysUp}), style: const TextStyle(fontSize: NymType.xs))
            : Align(
                alignment: AlignmentDirectional.centerStart,
                child: Semantics(
                  button: true,
                  child: InkWell(
                    key: const ValueKey('drawer-balance'),
                    borderRadius: BorderRadius.circular(NymRadius.xs),
                    onTap: () => showCreditsSheet(context),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Text(
                        t('{standard} Standard · {pro} Pro', {
                          'standard': creditFigure(app.standardBalance),
                          'pro': creditFigure(app.proBalance),
                        }),
                        style: const TextStyle(fontSize: NymType.xs),
                      ),
                    ),
                  ),
                ),
              ),
        onTap: () => showIdentitySheet(context),
      ),
    ];
    final empty = Center(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Text(t('Nothing here.'),
            style: TextStyle(color: Theme.of(context).hintColor)),
      ),
    );

    final rtl = Directionality.of(context) == TextDirection.rtl;
    return Drawer(
      width: widget.docked ? kSidebarWidth : null,
      elevation: widget.docked ? 0 : null,
      shape: widget.docked ? const RoundedRectangleBorder() : null,
      child: SafeArea(
        left: !rtl,
        right: rtl,
        child: MediaQuery.removePadding(
        context: context,
        removeLeft: rtl,
        removeRight: !rtl,
        child: LayoutBuilder(
          builder: (context, box) {
            final needed = 380.0 * scale;
            if (box.maxHeight >= needed) {
              return Column(
                children: [
                  ...head,
                  Expanded(
                    child: _FadedChatList(
                      onRefresh: _refresh,
                      children: rows.isEmpty ? [empty] : rows,
                    ),
                  ),
                  ...toggle,
                  if (menu.isNotEmpty)
                    ConstrainedBox(
                      constraints: BoxConstraints(
                        maxHeight: math.min(
                            box.maxHeight * 0.4, box.maxHeight - needed + 60 * scale),
                      ),
                      child: ListView(
                        key: const ValueKey('drawer-menu-list'),
                        shrinkWrap: true,
                        padding: EdgeInsets.zero,
                        children: menu,
                      ),
                    ),
                  ...profile,
                ],
              );
            }
            return RefreshIndicator.adaptive(
              onRefresh: _refresh,
              child: CustomScrollView(
                key: const ValueKey('drawer-scroll'),
                physics: const AlwaysScrollableScrollPhysics(),
                slivers: [
                  SliverList(
                    delegate: SliverChildListDelegate([
                      ...head,
                      if (rows.isEmpty) empty,
                      ...rows,
                      ...toggle,
                      ...menu,
                      ...profile,
                    ]),
                  ),
                ],
              ),
            );
          },
        ),
        ),
      ),
    );
  }
}

class _FadedChatList extends StatefulWidget {
  const _FadedChatList({required this.children, required this.onRefresh});

  final List<Widget> children;
  final Future<void> Function() onRefresh;

  @override
  State<_FadedChatList> createState() => _FadedChatListState();
}

class _FadedChatListState extends State<_FadedChatList> {
  static const _fade = 32.0;
  final _scroll = ScrollController();
  bool _more = false;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_measure);
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
  }

  @override
  void didUpdateWidget(covariant _FadedChatList oldWidget) {
    super.didUpdateWidget(oldWidget);
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _measure() {
    if (!mounted || !_scroll.hasClients) return;
    final more = _scroll.position.extentAfter > 2;
    if (more != _more) setState(() => _more = more);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final base = DrawerTheme.of(context).backgroundColor ??
        theme.colorScheme.surfaceContainerLow;
    return NotificationListener<ScrollMetricsNotification>(
      onNotification: (_) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
        return false;
      },
      child: Stack(
        children: [
          RefreshIndicator.adaptive(
            onRefresh: widget.onRefresh,
            child: ListView(
              key: const ValueKey('drawer-chat-list'),
              controller: _scroll,
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.only(bottom: _fade),
              children: widget.children,
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: _fade,
            child: IgnorePointer(
              child: ExcludeSemantics(
                child: AnimatedOpacity(
                  key: const ValueKey('drawer-fade'),
                  opacity: _more ? 1 : 0,
                  duration: reducedMotion(context)
                      ? Duration.zero
                      : const Duration(milliseconds: 150),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          base.withValues(alpha: 0),
                          base.withValues(alpha: 0.7),
                          base,
                        ],
                        stops: const [0, 0.55, 1],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Steps that still say something new, never the same line twice in a row.
List<String> _progressLines(List<TurnStep> steps, {bool legs = false}) {
  final out = <String>[];
  for (final s in trimProgress(steps)) {
    if (s.kind == 'say') continue;
    final line = progressLine(s, legs: legs);
    if (line.isEmpty || (out.isNotEmpty && out.last == line)) continue;
    out.add(line);
  }
  return out;
}

List<Object?> _shellPick(AppController app) {
  final c = app.current;
  return [
    c,
    c?.id,
    c?.title,
    c?.pinned,
    c?.anon,
    c?.support,
    c?.unread,
    app.jumpTo,
    app.pendingInput,
    app.messages.isEmpty,
    app.settings,
    app.settingsRev,
    app.identity.pubkey,
  ];
}

List<Object?> _composerPick(AppController app) {
  final c = app.current;
  return [
    c,
    c?.id,
    c?.support,
    app.settings,
    app.settingsRev,
    app.mentionCatalog,
    app.catalogPricing,
    app.allSkills.length,
    app.quote,
    app.sending,
    app.activeModel,
    app.activeMediaModel,
    app.activeBot,
    app.repoNeedsPro,
    app.capRoomLine,
    app.messages.isEmpty,
    app.messages.length,
    c?.contextSize,
    app.contextRev,
    for (final a in app.attachments) a,
  ];
}

List<Object?> _drawerPick(AppController app) {
  final me = app.profiles.of(app.identity.pubkey);
  return [
    app.current?.id,
    app.convFilter,
    app.settings,
    app.settingsRev,
    app.identity.pubkey,
    me.picture,
    app.nickname,
    app.relaysUp,
    app.standardBalance,
    app.proBalance,
    app.runningCount,
    app.workspaces.length,
    app.bots.length,
    app.schedules.where((s) => s.enabled).length,
    for (final f in app.folders) ...[f.id, f.name],
    for (final r in app.repos) r,
    for (final c in app.visibleConversations) ...[
      c,
      c.title,
      c.pinned,
      c.updatedAt,
      c.folderId,
      c.repoIds.length,
      c.tags.length,
      c.support,
      c.anon,
      c.unread,
      app.sendingIn(c),
    ],
  ];
}
