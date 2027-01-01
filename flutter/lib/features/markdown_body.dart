import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:share_plus/share_plus.dart';

import 'artifact_preview.dart';
import 'code_highlight.dart';
import 'diff_view.dart';
import 'file_card.dart';
import 'i18n/i18n.dart';
import 'media_viewer.dart';
import 'nym_glyph.dart';
import 'run_output.dart';
import 'server_run_sheet.dart';
import '../app.dart';
import '../config.dart';
import '../core/theme/theme.dart';
import '../core/utils/safe_url.dart';
import '../core/utils/tex_text.dart';
import '../services/bot_files.dart';
import '../services/media_cache.dart';
import '../services/sandbox_host.dart';
import '../services/sandbox_protocol.dart';
import '../services/server_runs.dart';
import '../state/app_controller.dart';

Widget mediaWaiting(BuildContext context, ImageChunkEvent? progress,
    {double width = 260, double height = 180}) {
  final theme = Theme.of(context);
  final total = progress?.expectedTotalBytes;
  final done = progress?.cumulativeBytesLoaded;
  return Container(
    width: width,
    height: height,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: theme.tint(0.5),
      border: Border.all(color: theme.dividerColor),
      borderRadius: BorderRadius.circular(NymRadius.md),
    ),
    child: SizedBox(
      width: 26,
      height: 26,
      child: CircularProgressIndicator(
        strokeWidth: 2,
        value: (total != null && total > 0 && done != null) ? done / total : null,
      ),
    ),
  );
}

class MarkdownBody extends StatefulWidget {
  const MarkdownBody(
    this.source, {
    super.key,
    this.wrapCode = false,
    this.monospace = false,
    this.media,
    this.runnable = false,
    this.lineNumbers = false,
    this.item = false,
  });

  final bool lineNumbers;
  final bool item;

  final String source;
  final bool runnable;
  final String? media;
  final bool wrapCode;
  final bool monospace;

  static final _bullet = RegExp(r'^(\s*)([-*+]|\d+[.)])\s+');
  static final _fence = RegExp(r'^\s*(`{3,}|~{3,})(.*)$');
  static final _mathOpen = RegExp(r'^\s*(\$\$|\\\[)\s*(.*)$');
  static final _listLine = RegExp(r'^(\s*)([-*+]|\d+[.)])\s+(.*)$');
  static final _lead = RegExp(r'^\s*');
  static final _fenceInfo = RegExp(r'^[\w+#.-]*$');
  static final _fenceLead = RegExp(r'^([A-Za-z][\w+#.-]{0,15})\s+(.+)$');
  static const _fenceLangs = {
    'js', 'javascript', 'ts', 'typescript', 'jsx', 'tsx', 'py', 'python', 'dart', 'json',
    'bash', 'sh', 'shell', 'zsh', 'html', 'css', 'scss', 'sql', 'go', 'rust', 'rs', 'java',
    'c', 'cpp', 'h', 'cs', 'csharp', 'kotlin', 'kt', 'swift', 'ruby', 'rb', 'php', 'yaml',
    'yml', 'toml', 'xml', 'md', 'markdown', 'diff', 'patch', 'text', 'txt', 'plaintext',
    'lua', 'r', 'scala', 'perl', 'ini', 'dockerfile', 'makefile', 'nix', 'graphql',
  };
  static final _heading = RegExp(r'^(#{1,6})\s+(.*)$');
  static final _rule = RegExp(r'^\s*(?:[-*_]\s*){3,}$');
  static final _quote = RegExp(r'^\s*>\s?');
  static final _callout = RegExp(r'^\s*>\s*\[!(\w+)\]\s*(.*)$');
  static final _divider = RegExp(r'^\s*\|?[\s:-]*-[\s|:-]*\|?\s*$');
  static final _imageUrl =
      RegExp(r'\.(png|jpe?g|gif|webp|avif|bmp)(\?|$)', caseSensitive: false);
  static final _clipUrl =
      RegExp(r'\.(mp4|webm|mov|mp3|wav|ogg|m4a|opus|flac)(\?|$)', caseSensitive: false);
  static final _anyExt = RegExp(r'\.[a-z0-9]{2,5}(\?|$)', caseSensitive: false);
  static final _bareUrl = RegExp(r'^https?://\S+$');

  static String? imageSource(String url) {
    final u = Uri.tryParse(url);
    if (u == null || u.scheme.toLowerCase() != 'https' || u.host.isEmpty) return null;
    if (u.host.toLowerCase() == NymbotConfig.apiHost) return url;
    return 'https://${NymbotConfig.apiHost}/api/proxy?url=${Uri.encodeComponent(url)}';
  }

  static bool trustedMedia(String url) {
    final u = Uri.tryParse(url.trim());
    if (u == null || u.scheme.toLowerCase() != 'https' || u.host.isEmpty) return false;
    if (u.userInfo.isNotEmpty || u.hasPort) return false;
    final host = u.host.toLowerCase();
    if (host == NymbotConfig.apiHost) return true;
    for (final h in NymbotConfig.mediaHosts) {
      if (h.startsWith('.') ? host.endsWith(h) : host == h) return true;
    }
    return false;
  }

  static final _hostLike = RegExp(
      r'^(?:[a-z][a-z0-9+.-]*://)?((?:[a-z0-9-]+\.)+[a-z]{2,})\.?(?::\d+)?(?:[/?#]\S*)?$',
      caseSensitive: false);

  static String? misleadingHost(String label, String href) {
    final m = _hostLike.firstMatch(label.trim());
    if (m == null) return null;
    String bare(String h) => h.toLowerCase().replaceFirst(RegExp(r'^www\.'), '');
    final target = Uri.tryParse(href)?.host ?? '';
    if (target.isNotEmpty && bare(m.group(1)!) == bare(target)) return null;
    return target.isEmpty ? href : target.toLowerCase();
  }

  static Future<void> openLink(BuildContext context, String label, String href) async {
    final real = misleadingHost(label, href);
    if (real != null) {
      final go = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(t('Open this link?')),
          content: Text(t('The link reads {label}, but it goes to {host}.',
              {'label': label, 'host': real})),
          actions: [
            TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: Text(t('Cancel'))),
            FilledButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: Text(t('Open {host}', {'host': real}))),
          ],
        ),
      );
      if (go != true) return;
    }
    await launchSafeUrl(href);
  }

  static String plain(String source) => source
      .replaceAll(RegExp(r'```[\s\S]*?```'), ' ')
      .replaceAll(RegExp(r'`([^`]+)`'), r'$1')
      .replaceAll(RegExp(r'!\[[^\]]*\]\([^)]*\)'), '')
      .replaceAllMapped(RegExp(r'\[([^\]]+)\]\([^)]*\)'), (m) => m.group(1)!)
      .replaceAll(RegExp(r'[#*_>|~]'), '')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();

  @override
  State<MarkdownBody> createState() => _MarkdownBodyState();

  Widget _build(BuildContext context) {
    final blocks = <Widget>[];
    final lines = source.replaceAll('\r\n', '\n').split('\n');
    var i = 0;

    void gap() {
      if (blocks.isNotEmpty) blocks.add(SizedBox(height: item ? 4 : 10));
    }

    while (i < lines.length) {
      final line = lines[i];

      final fence = _fence.firstMatch(line);
      if (fence != null) {
        final mark = fence.group(1)!;
        final endRe = RegExp('^(.*?)\\s*${RegExp.escape(mark)}${mark[0]}*\\s*\$');
        var rest = fence.group(2) ?? '';
        var lang = '';
        final body = <String>[];
        var closed = false;
        if (rest.trim().isNotEmpty) {
          final single = endRe.firstMatch(rest);
          if (single != null) {
            rest = single.group(1) ?? '';
            closed = true;
          }
        }
        final info = rest.trim();
        if (_fenceInfo.hasMatch(info)) {
          lang = info;
        } else {
          final first = _fenceLead.firstMatch(info);
          if (first != null && _fenceLangs.contains(first.group(1)!.toLowerCase())) {
            lang = first.group(1)!;
            body.add(first.group(2)!);
          } else {
            body.add(rest.replaceFirst(RegExp(r'^\s'), ''));
          }
        }
        i++;
        if (!closed) {
          while (i < lines.length) {
            final end = endRe.firstMatch(lines[i]);
            if (end != null) {
              final last = end.group(1) ?? '';
              if (last.trim().isNotEmpty) body.add(last);
              i++;
              break;
            }
            body.add(lines[i++]);
          }
        }
        gap();
        final fileInfo = (fence.group(2) ?? '').replaceFirst(RegExp(r'^[`~]+'), '');
        if (BotFile.isPending(fileInfo)) {
          blocks.add(PendingFileCard(name: BotFile.pendingName(fileInfo)));
        } else if (lang == 'diff' || lang == 'patch') {
          blocks.add(DiffView(source: body.join('\n')));
        } else {
          blocks.add(CodeBlock(
              code: body.join('\n'),
              language: lang,
              wrap: wrapCode,
              runnable: runnable,
              lineNumbers: lineNumbers));
        }
        continue;
      }

      if (_tableAt(lines, i)) {
        final head = _row(line);
        final align = _row(lines[i + 1]).map(_alignOf).toList();
        final rows = <List<String>>[];
        i += 2;
        while (i < lines.length &&
            lines[i].contains('|') &&
            lines[i].trim().isNotEmpty) {
          rows.add(_row(lines[i++]));
        }
        gap();
        blocks.add(_Table(head: head, rows: rows, align: align, parent: this));
        continue;
      }

      final heading = _heading.firstMatch(line);
      if (heading != null) {
        gap();
        final level = heading.group(1)!.length;
        blocks.add(_inline(
          context,
          heading.group(2)!,
          style: (level <= 2
                  ? Theme.of(context).textTheme.titleMedium
                  : Theme.of(context).textTheme.titleSmall)
              ?.copyWith(fontWeight: FontWeight.w700),
        ));
        i++;
        continue;
      }

      if (_rule.hasMatch(line)) {
        gap();
        blocks.add(const Divider());
        i++;
        continue;
      }

      final callout = _callout.firstMatch(line);
      if (callout != null) {
        final kind = callout.group(1)!.toLowerCase();
        final body = <String>[];
        final first = callout.group(2) ?? '';
        if (first.isNotEmpty) body.add(first);
        i++;
        while (i < lines.length && _quote.hasMatch(lines[i])) {
          body.add(lines[i++].replaceFirst(_quote, ''));
        }
        gap();
        blocks.add(_Callout(kind: kind, body: body.join('\n'), parent: this));
        continue;
      }

      if (_quote.hasMatch(line)) {
        final body = <String>[];
        while (i < lines.length && _quote.hasMatch(lines[i])) {
          body.add(lines[i++].replaceFirst(_quote, ''));
        }
        gap();
        blocks.add(_Quote(body.join('\n'), parent: this));
        continue;
      }

      if (_bullet.hasMatch(line)) {
        final list = _list(lines, i);
        i = list.next;
        gap();
        for (final item in list.items) {
          blocks.add(_Bullet(item: item, parent: this));
        }
        continue;
      }

      if (line.trim().isEmpty) {
        i++;
        continue;
      }

      final opener = _mathOpen.firstMatch(line);
      if (opener != null) {
        final closer = opener.group(1) == r'$$' ? r'$$' : r'\]';
        final body = <String>[];
        var rest = opener.group(2)!;
        var j = i;
        var closed = false;
        while (true) {
          final end = rest.indexOf(closer);
          if (end != -1) {
            closed = rest.substring(end + closer.length).trim().isEmpty;
            body.add(rest.substring(0, end));
            break;
          }
          body.add(rest);
          j++;
          if (j >= lines.length || j - i > 60) break;
          rest = lines[j];
        }
        final tex = body.join('\n').trim();
        if (closed && tex.isNotEmpty) {
          gap();
          blocks.add(_Formula(texToText(tex)));
          i = j + 1;
          continue;
        }
      }

      final para = <String>[];
      while (i < lines.length &&
          lines[i].trim().isNotEmpty &&
          !_fence.hasMatch(lines[i]) &&
          !_heading.hasMatch(lines[i]) &&
          !_quote.hasMatch(lines[i]) &&
          !_bullet.hasMatch(lines[i]) &&
          !_tableAt(lines, i)) {
        para.add(lines[i++]);
      }
      if (para.isEmpty) para.add(lines[i++]);
      final text = para.join('\n');
      gap();
      final bare = text.trim();
      final linked = !item && _bareUrl.hasMatch(bare);
      final unlabelled = linked && !_anyExt.hasMatch(bare);
      final files = item ? null : BotFile.paragraph(bare);
      if (files != null) {
        blocks.add(FileCards(files: files));
      } else if (linked &&
          imageSource(bare) != null &&
          (_imageUrl.hasMatch(bare) || (unlabelled && media == 'image'))) {
        blocks.add(MediaBlock(url: bare, image: true));
      } else if (linked &&
          (_clipUrl.hasMatch(bare) ||
              (unlabelled && (media == 'video' || media == 'speak')))) {
        blocks.add(MediaBlock(url: bare, image: false));
      } else {
        blocks.add(_inline(context, text));
      }
    }

    final column = Column(crossAxisAlignment: CrossAxisAlignment.start, children: blocks);
    return MediaViewerScope.present(context) ? column : MediaViewerScope(child: column);
  }

  static List<String> _row(String line) => line
      .replaceFirst(RegExp(r'^\s*\|'), '')
      .replaceFirst(RegExp(r'(?<!\\)\|\s*$'), '')
      .split(RegExp(r'(?<!\\)\|'))
      .map((c) => c.trim().replaceAll(r'\|', '|'))
      .toList();

  static bool _standsAlone(String text) =>
      _fence.hasMatch(text) ||
      _heading.hasMatch(text) ||
      _quote.hasMatch(text) ||
      _bullet.hasMatch(text) ||
      _mathOpen.hasMatch(text);

  static int _indent(String line) => _lead.firstMatch(line)!.end;

  static bool _shutsFence(String line, String mark) {
    final text = line.trim();
    return text.startsWith(mark) && text.replaceAll(mark[0], '').isEmpty;
  }

  static bool _tableAt(List<String> lines, int i) {
    final line = lines[i];
    if (!line.contains('|') || i + 1 >= lines.length) return false;
    final next = lines[i + 1];
    if (!next.contains('-') || !_divider.hasMatch(next)) return false;
    if (line.trimLeft().startsWith('|')) return true;
    return next.contains('|') && !_bullet.hasMatch(line) && _row(line).length == _row(next).length;
  }

  static ({List<_ListItem> items, int next}) _list(List<String> lines, int start) {
    final items = <_ListItem>[];
    final base = _indent(lines[start]);
    final ordered = _startsWithDigit(lines[start].trimLeft());
    var i = start;
    var number = 1;
    while (i < lines.length) {
      final m = _listLine.firstMatch(lines[i]);
      if (m == null || m.group(1)!.length != base || _startsWithDigit(m.group(2)!) != ordered) break;
      final mark = m.group(2)!;
      if (items.isEmpty && ordered) number = int.tryParse(mark.substring(0, mark.length - 1)) ?? 1;
      final inset = base + mark.length + 1;
      final body = <String>[m.group(3)!];
      var fence = _fence.firstMatch(body.first)?.group(1);
      i++;
      while (i < lines.length) {
        final cur = lines[i];
        final depth = _indent(cur);
        if (fence != null) {
          body.add(cur.substring(depth < inset ? depth : inset));
          i++;
          if (_shutsFence(cur, fence)) fence = null;
          continue;
        }
        if (cur.trim().isEmpty) {
          var j = i;
          while (j < lines.length && lines[j].trim().isEmpty) {
            j++;
          }
          if (j >= lines.length || _indent(lines[j]) <= base) break;
          body.add('');
          i = j;
          continue;
        }
        if (depth <= base) break;
        fence = _fence.firstMatch(cur)?.group(1);
        body.add(cur.substring(depth < inset ? depth : inset));
        i++;
      }
      items.add(_ListItem(text: body.join('\n'), number: ordered ? number++ : null));
      var j = i;
      while (j < lines.length && lines[j].trim().isEmpty) {
        j++;
      }
      if (j > i && j < lines.length && _bullet.hasMatch(lines[j])) i = j;
    }
    return (items: items, next: i);
  }

  static bool _startsWithDigit(String s) =>
      s.isNotEmpty && s.codeUnitAt(0) >= 48 && s.codeUnitAt(0) <= 57;

  static TextAlign _alignOf(String cell) {
    if (cell.startsWith(':') && cell.endsWith(':')) return TextAlign.center;
    if (cell.endsWith(':')) return TextAlign.right;
    return TextAlign.left;
  }

  Widget _inline(BuildContext context, String text, {TextStyle? style}) {
    var base = style ?? DefaultTextStyle.of(context).style;
    if (monospace && style == null) {
      base = base.copyWith(fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback, fontSize: (base.fontSize ?? 14) - 1);
    }
    return Text.rich(
      TextSpan(style: base, children: _spans(context, text, base)),
    );
  }

  static final _token = RegExp(
    r'`([^`\n]+)`'
    r'|!\[([^\]\n]*)\]\((https?://[^)\s]+)\)'
    r'|\[((?:`[^`\n]+`|[^\[\]\n])*)\]\((?:<([^\s>]+)>|((?:[^\s()]|\([^\s()]*\))+))\)'
    r'|\[(https?://[^\s\[\]]+)\](?!\()'
    r'|<(https?://[^\s<>]+)>'
    r'|(\*\*\*)([^*\n]+)\*\*\*'
    r'|(\*\*)(?![\s*])((?:[^*\n]|\*(?![\s*])[^*\n]*[^*\s]\*|\*(?=\s))+)(?<!\s)\*\*'
    r'|(?<![*\w])\*(?![\s*])([^*\n]+)(?<!\s)\*(?![*\w])'
    r'|~~(?!\s)([^~\n]+)(?<!\s)~~'
    r'|(?<![=!<>])==(?![\s=])([^=\n]+)(?<!\s)==(?!=)'
    '|(https?://[^\\s<>"、。〈-】！（），．：；？‘’“”«»…]+)'
    r'|(?<![_\p{L}\p{N}])__([^_\n]+)__(?![_\p{L}\p{N}])'
    r'|(?<![_\p{L}\p{N}])_([^_\n]+)_(?![_\p{L}\p{N}])'
    r'|\$\$([^$\n]{1,2000})\$\$'
    r'|\\\[([^\n]{1,2000}?)\\\]'
    r'|\\\(([^\n]{1,1000}?)\\\)'
    r'|(?<![\\$\w])\$(?!\s)([^$\n]{1,200})(?<!\s)\$(?![\w$])'
    r'|\^\(([^)\n]+)\)'
    r'|\[\^(\d+)\]',
    unicode: true,
  );

  static final _priceRange = RegExp(r'^[\d.,]+\s*(?:and|or|to|vs\.?|[-–/,+])\s*$', caseSensitive: false);

  static final _httpLink = RegExp(r'^https?://.', caseSensitive: false);

  static final _payLink = RegExp(r'^(?:lightning|bitcoin):', caseSensitive: false);

  static List<MdSegment> inlineSegments(String text) {
    final out = <MdSegment>[];
    var ids = 0;
    void add(String s, MdSegment st) {
      if (s.isNotEmpty) out.add(st.withText(s));
    }

    void walk(String s, MdSegment st, bool label) {
      var at = 0;
      for (final m in _token.allMatches(s)) {
        if (m.start > at) add(s.substring(at, m.start), st);
        at = m.end;
        if (m.group(1) != null) {
          add(m.group(1)!, st.styled(code: true));
        } else if (m.group(3) != null) {
          out.add(MdSegment(m.group(2) ?? '', href: m.group(3), link: ids++, image: true));
        } else if (m.group(5) != null || m.group(6) != null) {
          final target = (m.group(5) ?? m.group(6)!).trim();
          final title = m.group(4) ?? '';
          if (_payLink.hasMatch(target)) {
            add(m.group(0)!, st);
            continue;
          }
          final mail = target.toLowerCase().startsWith('mailto:') && title.isNotEmpty;
          if (!mail && !_httpLink.hasMatch(target)) {
            walk(title, st, label);
            continue;
          }
          final id = ids++;
          final start = out.length;
          walk(title, st, true);
          final shown = out.sublist(start).map((x) => x.text).join();
          if (!mail && _linkLabelDisguises(shown, target)) {
            out.removeRange(start, out.length);
            out.add(st.withText(target).linked(target, id));
          } else {
            for (var i = start; i < out.length; i++) {
              out[i] = out[i].linked(target, id);
            }
          }
        } else if (label && (m.group(7) != null || m.group(8) != null || m.group(16) != null)) {
          add(m.group(0)!, st);
        } else if (m.group(7) != null || m.group(8) != null) {
          walk(m.group(7) ?? m.group(8)!, st, label);
        } else if (m.group(9) != null) {
          walk(m.group(10)!, st.styled(bold: true, italic: true), label);
        } else if (m.group(11) != null) {
          walk(m.group(12)!, st.styled(bold: true), label);
        } else if (m.group(13) != null) {
          walk(m.group(13)!, st.styled(italic: true), label);
        } else if (m.group(14) != null) {
          walk(m.group(14)!, st.styled(strike: true), label);
        } else if (m.group(15) != null) {
          walk(m.group(15)!, st.styled(mark: true), label);
        } else if (m.group(16) != null) {
          final url = m.group(16)!;
          final link = _trimLinkEnd(url);
          if (_httpLink.hasMatch(link)) {
            out.add(st.withText(link).linked(link, ids++));
          } else {
            add(link, st);
          }
          add(url.substring(link.length), st);
        } else if (m.group(17) != null) {
          walk(m.group(17)!, st.styled(bold: true), label);
        } else if (m.group(18) != null) {
          walk(m.group(18)!, st.styled(italic: true), label);
        } else if (m.group(22) case final body? when _priceRange.hasMatch(body)) {
          add(m.group(0)!, st);
        } else if ((m.group(19) ?? m.group(20) ?? m.group(21) ?? m.group(22)) case final body?) {
          add(texToText(body), st);
        } else if ((m.group(23) ?? m.group(24)) case final body?) {
          add(body, st.styled(raised: true));
        }
      }
      if (at < s.length) add(s.substring(at), st);
    }

    walk(text, const MdSegment(''), false);
    return out;
  }

  List<InlineSpan> _spans(BuildContext context, String text, TextStyle base) {
    final theme = Theme.of(context);
    final segments = inlineSegments(text);
    final titles = <int, String>{};
    for (final s in segments) {
      if (s.href != null && !s.image) titles[s.link] = (titles[s.link] ?? '') + s.text;
    }
    final taps = <int, TapGestureRecognizer>{};
    final spans = <InlineSpan>[];
    for (final s in segments) {
      final href = s.href;
      if (s.image && href != null) {
        if (imageSource(href) == null) {
          spans.add(_link(context, s.text.isEmpty ? href : s.text, href, base));
          continue;
        }
        spans.add(WidgetSpan(
          child: MediaGate(
            url: href,
            child: ViewableImage(
              item: ViewerItem.network(href, label: s.text),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 240),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(NymRadius.md),
                  child: Image(image: CachedMediaImage(imageSource(href)!),
                      loadingBuilder: (c, child, p) => p == null
                          ? child
                          : mediaWaiting(c, p, width: 200, height: 140),
                      errorBuilder: (c, e, st) => Text(s.text)),
                ),
              ),
            ),
          ),
        ));
        continue;
      }
      var style = base;
      if (s.code) {
        style = style.copyWith(
          fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback,
          backgroundColor: theme.dividerColor,
        );
      }
      if (s.raised) {
        style = style.copyWith(
          fontSize: (style.fontSize ?? 14) * 0.72,
          fontFeatures: const [FontFeature.superscripts()],
        );
      }
      if (s.bold) style = style.copyWith(fontWeight: FontWeight.bold);
      if (s.italic) style = style.copyWith(fontStyle: FontStyle.italic);
      if (s.mark) style = style.copyWith(backgroundColor: Theme.of(context).nym.markBg);
      final lines = <TextDecoration>[
        if (s.strike) TextDecoration.lineThrough,
        if (href != null) TextDecoration.underline,
      ];
      if (lines.isNotEmpty) style = style.copyWith(decoration: TextDecoration.combine(lines));
      if (href == null) {
        spans.add(identical(style, base) ? TextSpan(text: s.text) : TextSpan(text: s.text, style: style));
        continue;
      }
      final tap = taps.putIfAbsent(s.link,
          () => TapGestureRecognizer()..onTap = () => openLink(context, titles[s.link] ?? href, href));
      spans.add(TextSpan(
          text: s.text,
          style: style.copyWith(color: theme.colorScheme.secondary),
          recognizer: tap));
    }
    return spans;
  }

  InlineSpan _link(BuildContext context, String label, String href, TextStyle base) {
    return TextSpan(
      text: label,
      style: base.copyWith(
        color: Theme.of(context).colorScheme.secondary,
        decoration: TextDecoration.underline,
      ),
      recognizer: TapGestureRecognizer()
        ..onTap = () => openLink(context, label, href),
    );
  }
}


class _MarkdownBodyState extends State<MarkdownBody> {
  Widget? _built;
  List<Object?> _inputs = const [];

  @override
  Widget build(BuildContext context) {
    final w = widget;
    final text = DefaultTextStyle.of(context);
    final inputs = <Object?>[
      w.source,
      w.wrapCode,
      w.monospace,
      w.media,
      w.runnable,
      w.lineNumbers,
      w.item,
      Theme.of(context),
      text.style,
      text.textAlign,
      text.softWrap,
      text.overflow,
      text.maxLines,
      text.textWidthBasis,
      MediaViewerScope.present(context),
    ];
    final built = _built;
    if (built != null && listEquals(inputs, _inputs)) return built;
    _inputs = inputs;
    return _built = w._build(context);
  }
}

class _Formula extends StatelessWidget {
  const _Formula(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 12),
        child: ScrollIfWide(child: Text(text, softWrap: false)),
      );
}

class _ListItem {
  const _ListItem({required this.text, this.number});

  final String text;
  final int? number;
}

class _Bullet extends StatelessWidget {
  const _Bullet({required this.item, required this.parent});

  final _ListItem item;
  final MarkdownBody parent;

  static final _task = RegExp(r'^\[([ xX])\]\s+');

  @override
  Widget build(BuildContext context) {
    final task = _task.firstMatch(item.text);
    final text = task == null ? item.text : item.text.substring(task.end);
    final number = item.number;
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (task != null)
            Padding(
              padding: const EdgeInsets.only(right: 6, top: 2),
              child: Icon(
                task.group(1)!.toLowerCase() == 'x'
                    ? Icons.check_box_outlined
                    : Icons.check_box_outline_blank,
                size: 15,
                color: Theme.of(context).colorScheme.primary,
              ),
            )
          else
            ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 22),
              child: Padding(
                padding: const EdgeInsets.only(right: 4),
                child: Text(number == null ? '•' : '$number.'),
              ),
            ),
          Expanded(
            child: text.contains('\n') || MarkdownBody._standsAlone(text)
                ? MarkdownBody(text,
                    wrapCode: parent.wrapCode,
                    monospace: parent.monospace,
                    runnable: parent.runnable,
                    lineNumbers: parent.lineNumbers,
                    item: true)
                : parent._inline(context, text),
          ),
        ],
      ),
    );
  }
}

class _Table extends StatelessWidget {
  _Table({
    required this.head,
    required this.rows,
    required this.align,
    required this.parent,
  });

  final _ColumnMemo _memo = _ColumnMemo();


  final List<String> head;
  final List<List<String>> rows;
  final List<TextAlign> align;
  final MarkdownBody parent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    Widget cell(String text, int i, {bool header = false}) => Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          child: DefaultTextStyle.merge(
            style: TextStyle(
              fontSize: NymType.md,
              fontWeight: header ? FontWeight.w600 : FontWeight.normal,
            ),
            textAlign: i < align.length ? align[i] : TextAlign.left,
            child: parent._inline(context, text),
          ),
        );

    _memo.check(MediaQuery.textScalerOf(context));
    return ScrollIfWide(
      child: Container(
        decoration: BoxDecoration(
          border: Border.all(color: theme.dividerColor),
          borderRadius: BorderRadius.circular(NymRadius.md),
        ),
        child: Table(
          defaultColumnWidth: _OnceColumnWidth(_memo),
          border: TableBorder(
            horizontalInside: BorderSide(color: theme.dividerColor),
          ),
          children: [
            TableRow(
              decoration: BoxDecoration(color: theme.tint(0.4)),
              children: [
                for (var i = 0; i < head.length; i++) cell(head[i], i, header: true),
              ],
            ),
            for (final row in rows)
              TableRow(children: [
                for (var i = 0; i < head.length; i++)
                  cell(i < row.length ? row[i] : '', i),
              ]),
          ],
        ),
      ),
    );
  }
}

class _Callout extends StatelessWidget {
  const _Callout({required this.kind, required this.body, required this.parent});

  final String kind;
  final String body;
  final MarkdownBody parent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final accent = switch (kind) {
      'warning' => theme.lightning,
      'danger' || 'caution' => theme.colorScheme.error,
      'tip' || 'success' => theme.colorScheme.primary,
      _ => theme.colorScheme.secondary,
    };
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: BoxDecoration(
        border: Border(left: BorderSide(color: accent, width: 3)),
        color: theme.tint(0.35),
        borderRadius: const BorderRadius.horizontal(right: Radius.circular(NymRadius.md)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            kind.toUpperCase(),
            style: TextStyle(
              fontSize: NymType.xxs,
              letterSpacing: 1.2,
              fontWeight: FontWeight.w700,
              color: accent,
            ),
          ),
          const SizedBox(height: 4),
          MarkdownBody(body,
              wrapCode: parent.wrapCode,
              monospace: parent.monospace,
              runnable: parent.runnable,
              lineNumbers: parent.lineNumbers),
        ],
      ),
    );
  }
}

class _Quote extends StatelessWidget {
  const _Quote(this.text, {required this.parent});

  final String text;
  final MarkdownBody parent;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.only(left: 10),
      decoration: BoxDecoration(
        border: Border(
          left: BorderSide(color: Theme.of(context).colorScheme.primary, width: 2),
        ),
      ),
      child: MarkdownBody(text,
          wrapCode: parent.wrapCode,
          monospace: parent.monospace,
          runnable: parent.runnable,
          lineNumbers: parent.lineNumbers),
    );
  }
}

class CodeBlock extends StatefulWidget {
  const CodeBlock({
    super.key,
    required this.code,
    this.language = '',
    this.wrap = false,
    this.runnable = false,
    this.lineNumbers = false,
  });

  final String code;
  final String language;
  final bool wrap;
  final bool runnable;
  final bool lineNumbers;

  @override
  State<CodeBlock> createState() => _CodeBlockState();
}

class _CodeBlockState extends State<CodeBlock> {
  late bool _wrap = widget.wrap;
  bool _copied = false;
  RunCodeController? _run;
  AppController? _app;
  Object? _seenRunner;

  void _appChanged() {
    if (mounted && !identical(_app?.runner, _seenRunner)) setState(() {});
  }

  AppController? _listen() {
    final el = widget.runnable
        ? context.getElementForInheritedWidgetOfExactType<AppScope>()
        : null;
    final app = el == null ? null : (el.widget as AppScope).notifier;
    if (!identical(app, _app)) {
      _app?.removeListener(_appChanged);
      _app = app?..addListener(_appChanged);
    }
    _seenRunner = app?.runner;
    return app;
  }

  RunCodeController? _runnerFor(bool server) {
    if (!widget.runnable) return null;
    final local = SandboxHost.supported ? SandboxProtocol.languageOf(widget.language) : null;
    final remote = server ? ServerRuns.languageOf(widget.language) : null;
    if (local == null && remote == null) return _run;
    return _run ??= RunCodeController(local, serverLanguage: ServerRuns.languageOf(widget.language));
  }

  @override
  void dispose() {
    _app?.removeListener(_appChanged);
    _run?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final app = _listen();
    final server = widget.runnable &&
        !DetachedRuns.of(context) &&
        app != null &&
        app.runnerAvailable;
    final runner = _runnerFor(server);
    final local = runner?.language != null &&
        (SandboxProtocol.localOk(runner!.language, widget.code) ||
            !(server && ServerRuns.canRun(app.runner, runner.serverLanguage, widget.code)));
    final lines = widget.code.split('\n').length;
    final code = HighlightedCode(
      code: widget.code,
      language: widget.language,
      wrap: _wrap,
    );
    final body = widget.lineNumbers && !_wrap
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                [for (var i = 1; i <= lines; i++) '$i'].join('\n'),
                key: const ValueKey('code-gutter'),
                textAlign: TextAlign.right,
                style: TextStyle(
                  fontFamily: kMonoFamily,
                  fontFamilyFallback: kMonoFallback,
                  fontSize: NymType.md,
                  height: 1.45,
                  color: theme.hintColor,
                ),
              ),
              const SizedBox(width: 10),
              code,
            ],
          )
        : code;

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: theme.tint(0.5),
        border: Border.all(color: theme.dividerColor),
        borderRadius: BorderRadius.circular(NymRadius.md),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(10, 4, 4, 4),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: theme.dividerColor)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          widget.language.isEmpty ? 'text' : widget.language.toLowerCase(),
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontFamily: kMonoFamily, fontFamilyFallback: kMonoFallback, fontSize: NymType.xs),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          lines == 1 ? t('1 line') : t('{n} lines', {'n': lines}),
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: NymType.xs, color: theme.hintColor),
                        ),
                      ),
                    ],
                  ),
                ),
                if (local) RunButton(controller: runner, code: widget.code),
                if (server && runner?.serverLanguage != null)
                  ServerRunButton(controller: runner!, code: widget.code),
                if (ArtifactPreview.codePreviewable(widget.language))
                  IconButton(
                    key: const ValueKey('code-preview'),
                    icon: NymGlyph('globe', size: 15, color: theme.colorScheme.primary),
                    tooltip: t('Preview'),
                    onPressed: () => showCodePreview(context, widget.code, widget.language),
                    visualDensity: const VisualDensity(horizontal: -1, vertical: -1),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(minWidth: 30, minHeight: 28),
                  ),
                _tiny(
                  icon: 'terse',
                  on: _wrap,
                  tooltip: t('Wrap long lines'),
                  onTap: () => setState(() => _wrap = !_wrap),
                ),
                _tiny(
                  icon: _copied ? 'check' : 'copy',
                  tooltip: t('Copy'),
                  onTap: () async {
                    await Clipboard.setData(ClipboardData(text: widget.code));
                    if (!mounted) return;
                    setState(() => _copied = true);
                    Future.delayed(const Duration(seconds: 2), () {
                      if (mounted) setState(() => _copied = false);
                    });
                  },
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(10),
            child: _wrap
                ? body
                : ScrollIfWide(child: body),
          ),
          if (runner != null)
            RunOutputView(
              controller: runner,
              onMoreTime: (sec) => runCodeOnServer(context, runner, widget.code, timeoutSec: sec),
            ),
        ],
      ),
    );
  }

  Widget _tiny(
          {required String icon,
          required String tooltip,
          required VoidCallback onTap,
          bool on = false}) =>
      IconButton(
        icon: NymGlyph(icon,
            size: 15,
            color: on ? Theme.of(context).colorScheme.primary : null),
        tooltip: tooltip,
        onPressed: onTap,
        visualDensity: const VisualDensity(horizontal: -1, vertical: -1),
        padding: EdgeInsets.zero,
        constraints: const BoxConstraints(minWidth: 30, minHeight: 28),
      );
}

class MediaBlock extends StatefulWidget {
  const MediaBlock({super.key, required this.url, required this.image});

  final String url;
  final bool image;

  static String fileName(String url, String? mime) {
    final path = url.split(RegExp(r'[?#]')).first;
    var tail = path.substring(path.lastIndexOf('/') + 1);
    if (tail.isEmpty) tail = 'nymbot';
    if (RegExp(r'\.[a-z0-9]{2,5}$', caseSensitive: false).hasMatch(tail)) return tail;
    const byType = {
      'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
      'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm',
      'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
      'audio/ogg': 'ogg', 'audio/mp4': 'm4a',
    };
    final ext = byType[(mime ?? '').split(';').first.toLowerCase()];
    return ext == null ? tail : '$tail.$ext';
  }

  @override
  State<MediaBlock> createState() => _MediaBlockState();
}

class _MediaBlockState extends State<MediaBlock> {
  bool _saving = false;

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _saving = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final res = await http.get(Uri.parse(MarkdownBody.imageSource(widget.url) ?? widget.url));
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw Exception('HTTP ${res.statusCode}');
      }
      final file = File(
          '${Directory.systemTemp.path}/${MediaBlock.fileName(widget.url, res.headers['content-type'])}');
      await file.writeAsBytes(res.bodyBytes);
      await SharePlus.instance.share(ShareParams(files: [XFile(file.path)]));
    } catch (_) {
      await launchSafeUrl(widget.url);
      messenger.showSnackBar(
          SnackBar(content: UiText(t('Opened it outside the app — save it from there.'))));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final save = Material(
      color: Colors.black54,
      borderRadius: BorderRadius.circular(NymRadius.md),
      child: IconButton(
        iconSize: 18,
        visualDensity: VisualDensity.compact,
        tooltip: t('Save this file'),
        color: Colors.white,
        icon: _saving
            ? const SizedBox(
                width: 16, height: 16,
                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
            : const NymGlyph('save', size: 18),
        onPressed: _saving ? null : _save,
      ),
    );
    if (!widget.image) {
      return Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 6, 10),
        decoration: BoxDecoration(
          border: Border.all(color: theme.dividerColor),
          borderRadius: BorderRadius.circular(NymRadius.lg),
        ),
        child: Row(children: [
          NymGlyph('film', size: 18, color: theme.hintColor),
          const SizedBox(width: 8),
          Expanded(child: Text(t('Tap to save what this made'),
              style: TextStyle(fontSize: NymType.sm, color: theme.hintColor))),
          IconButton(
            iconSize: 18,
            tooltip: t('Open'),
            icon: const NymGlyph('link', size: 18),
            onPressed: () => launchSafeUrl(widget.url),
          ),
          IconButton(
            iconSize: 18,
            tooltip: t('Save this file'),
            icon: _saving
                ? const SizedBox(
                    width: 16, height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : const NymGlyph('save', size: 18),
            onPressed: _saving ? null : _save,
          ),
        ]),
      );
    }
    final src = MarkdownBody.imageSource(widget.url);
    if (src == null) {
      return Text(widget.url, style: TextStyle(fontSize: NymType.sm, color: theme.hintColor));
    }
    return MediaGate(
      url: widget.url,
      child: Stack(children: [
        ViewableImage(
          item: ViewerItem.network(widget.url),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(NymRadius.md),
            child: Image(image: CachedMediaImage(src),
                loadingBuilder: (c, child, p) => p == null ? child : mediaWaiting(c, p),
                errorBuilder: (c, e, s) => Text(widget.url,
                    style: TextStyle(fontSize: NymType.sm, color: theme.hintColor))),
          ),
        ),
        Positioned(top: 6, right: 6, child: save),
      ]),
    );
  }
}

class MediaGate extends StatefulWidget {
  const MediaGate({super.key, required this.url, required this.child});

  final String url;
  final Widget child;

  @override
  State<MediaGate> createState() => _MediaGateState();
}

class _MediaGateState extends State<MediaGate> {
  late bool _shown = MarkdownBody.trustedMedia(widget.url);

  @override
  void didUpdateWidget(MediaGate old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url) _shown = MarkdownBody.trustedMedia(widget.url);
  }

  @override
  Widget build(BuildContext context) {
    if (_shown) return widget.child;
    final theme = Theme.of(context);
    final host = Uri.tryParse(widget.url)?.host ?? '';
    return OutlinedButton.icon(
      key: const ValueKey('media-gate'),
      style: OutlinedButton.styleFrom(
        visualDensity: VisualDensity.compact,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      ),
      icon: NymGlyph('picture', size: 16, color: theme.colorScheme.primary),
      label: Text.rich(
        TextSpan(children: [
          TextSpan(text: t('Load image')),
          if (host.isNotEmpty)
            TextSpan(
              text: '  $host',
              style: TextStyle(fontSize: NymType.sm, color: theme.hintColor),
            ),
        ]),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      onPressed: () => setState(() => _shown = true),
    );
  }
}

class MdSegment {
  const MdSegment(
    this.text, {
    this.href,
    this.link = -1,
    this.image = false,
    this.code = false,
    this.bold = false,
    this.italic = false,
    this.strike = false,
    this.mark = false,
    this.raised = false,
  });

  final String text;
  final String? href;
  final int link;
  final bool image;
  final bool code;
  final bool bold;
  final bool italic;
  final bool strike;
  final bool mark;
  final bool raised;

  MdSegment withText(String value) => MdSegment(value,
      href: href, link: link, image: image, code: code, bold: bold,
      italic: italic, strike: strike, mark: mark, raised: raised);

  MdSegment styled({bool code = false, bool bold = false, bool italic = false,
          bool strike = false, bool mark = false, bool raised = false}) =>
      MdSegment(text,
          href: href, link: link, image: image, code: this.code || code,
          bold: this.bold || bold, italic: this.italic || italic,
          strike: this.strike || strike, mark: this.mark || mark,
          raised: this.raised || raised);

  MdSegment linked(String target, int id) => MdSegment(text,
      href: target, link: id, code: code, bold: bold, italic: italic,
      strike: strike, mark: mark, raised: raised);
}

final RegExp _rxLinkHost = RegExp(
    r'(?<![a-z0-9-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59}))(?![a-z0-9])');

final RegExp _rxLinkIgnorable = RegExp(
    '[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]');

final RegExp _rxLinkFullwidth = RegExp('[\uFF01-\uFF5E]');

final RegExp _rxLinkDots = RegExp('[\u2024\u3002\uFE12\uFE52\uFF61]');

final RegExp _rxLinkMarkers = RegExp('[*_~|`\\\\\u201C\u201D\u00AB\u00BB]');

final RegExp _rxLinkRun = RegExp(r'[\p{L}\p{N}\p{M}.-]+', unicode: true);

final RegExp _rxLetterDotLetter = RegExp(r'\p{L}\.\p{L}', unicode: true);

final RegExp _rxNonAscii = RegExp(r'[^\x00-\x7F]');

const Set<String> _linkFileExts = {
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'json', 'md', 'mdx', 'py', 'ipynb',
  'rb', 'php', 'kt', 'kts', 'swift', 'dart', 'go', 'cpp', 'hpp', 'cs', 'css',
  'scss', 'sass', 'less', 'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'ini',
  'cfg', 'conf', 'env', 'txt', 'csv', 'tsv', 'log', 'lock', 'sql', 'bash',
  'zsh', 'bat', 'cmd', 'vue', 'svelte', 'lua', 'scala', 'exs', 'erl', 'hs',
  'clj', 'gradle', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'tar',
  'gz', 'tgz', 'exe', 'dll', 'dmg', 'apk', 'ipa', 'wasm', 'wav',
};

String _linkHost(String url) {
  final host = Uri.tryParse(url)?.host.toLowerCase() ?? '';
  return host.startsWith('www.') ? host.substring(4) : host;
}

String _linkLabelText(String label) => label
    .replaceAll(_rxLinkIgnorable, '')
    .replaceAllMapped(_rxLinkFullwidth,
        (m) => String.fromCharCode(m[0]!.codeUnitAt(0) - 0xFEE0))
    .replaceAll(_rxLinkDots, '.')
    .replaceAll(_rxLinkMarkers, '')
    .trim()
    .toLowerCase();

bool _linkLabelDisguises(String label, String target) {
  final host = _linkHost(target);
  final text = _linkLabelText(label);
  if (host.isEmpty ||
      text.isEmpty ||
      text.startsWith('http://') ||
      text.startsWith('https://')) {
    return true;
  }
  final tld = host.substring(host.lastIndexOf('.') + 1);
  for (final m in _rxLinkHost.allMatches(text)) {
    var named = m[1]!;
    if (named.startsWith('www.')) named = named.substring(4);
    final ext = named.substring(named.lastIndexOf('.') + 1);
    if (_linkFileExts.contains(ext) && ext != tld) continue;
    if (host != named && !host.endsWith('.$named')) return true;
  }
  final rest = text.replaceAll(_rxLinkHost, ' ');
  return _rxLinkRun.allMatches(rest).any((m) =>
      _rxLetterDotLetter.hasMatch(m[0]!) && _rxNonAscii.hasMatch(m[0]!));
}

String _trimLinkEnd(String url) {
  var u = url;
  int count(String ch) => ch.allMatches(u).length;
  while (u.isNotEmpty) {
    final last = u[u.length - 1];
    if ('.,;:!?\''.contains(last)) {
      u = u.substring(0, u.length - 1);
    } else if (last == ')' && count('(') < count(')')) {
      u = u.substring(0, u.length - 1);
    } else if (last == ']' && count('[') < count(']')) {
      u = u.substring(0, u.length - 1);
    } else if (last == '}' && count('{') < count('}')) {
      u = u.substring(0, u.length - 1);
    } else {
      break;
    }
  }
  return u;
}

class _ColumnMemo {
  TextScaler? _scaler;
  Expando<double> max = Expando<double>();
  Expando<double> min = Expando<double>();

  void check(TextScaler scaler) {
    if (scaler == _scaler) return;
    _scaler = scaler;
    max = Expando<double>();
    min = Expando<double>();
  }
}

class _OnceColumnWidth extends TableColumnWidth {
  const _OnceColumnWidth(this.memo);

  final _ColumnMemo memo;

  @override
  double maxIntrinsicWidth(Iterable<RenderBox> cells, double containerWidth) {
    if (cells.isEmpty) return 0;
    return memo.max[cells.first] ??=
        const IntrinsicColumnWidth().maxIntrinsicWidth(cells, containerWidth);
  }

  @override
  double minIntrinsicWidth(Iterable<RenderBox> cells, double containerWidth) {
    if (cells.isEmpty) return 0;
    return memo.min[cells.first] ??=
        const IntrinsicColumnWidth().minIntrinsicWidth(cells, containerWidth);
  }

  @override
  bool operator ==(Object other) =>
      other is _OnceColumnWidth && identical(other.memo, memo);

  @override
  int get hashCode => identityHashCode(memo);
}

class ScrollIfWide extends StatefulWidget {
  const ScrollIfWide({super.key, required this.child});

  final Widget child;

  @override
  State<ScrollIfWide> createState() => _ScrollIfWideState();
}

class _ScrollIfWideState extends State<ScrollIfWide> {
  bool _wide = false;

  void _overflowed() => _switch(true);

  void _fits() => _switch(false);

  void _switch(bool wide) {
    if (_wide == wide) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _wide != wide) setState(() => _wide = wide);
    });
  }

  @override
  Widget build(BuildContext context) => _wide
      ? _WideFit(
          onFit: _fits,
          child: SingleChildScrollView(scrollDirection: Axis.horizontal, child: widget.child),
        )
      : _FitWidth(onOverflow: _overflowed, child: widget.child);
}

class _WideFit extends SingleChildRenderObjectWidget {
  const _WideFit({required this.onFit, required super.child});

  final VoidCallback onFit;

  @override
  _RenderWideFit createRenderObject(BuildContext context) => _RenderWideFit(onFit);

  @override
  void updateRenderObject(BuildContext context, _RenderWideFit renderObject) {
    renderObject.onFit = onFit;
  }
}

class _RenderWideFit extends RenderProxyBox {
  _RenderWideFit(this.onFit);

  VoidCallback onFit;

  @override
  void performLayout() {
    super.performLayout();
    final c = child;
    if (c == null || !constraints.hasBoundedWidth) return;
    if (c.getMaxIntrinsicWidth(double.infinity) <= constraints.maxWidth - 1) onFit();
  }
}

class _FitWidth extends SingleChildRenderObjectWidget {
  const _FitWidth({required this.onOverflow, required super.child});

  final VoidCallback onOverflow;

  @override
  _RenderFitWidth createRenderObject(BuildContext context) => _RenderFitWidth(onOverflow);

  @override
  void updateRenderObject(BuildContext context, _RenderFitWidth renderObject) {
    renderObject.onOverflow = onOverflow;
  }
}

class _RenderFitWidth extends RenderProxyBox {
  _RenderFitWidth(this.onOverflow);

  VoidCallback onOverflow;
  bool _over = false;

  BoxConstraints _inner(BoxConstraints c) =>
      BoxConstraints(minHeight: c.minHeight, maxHeight: c.maxHeight);

  @override
  Size computeDryLayout(BoxConstraints constraints) {
    final c = child;
    if (c == null) return constraints.smallest;
    return constraints.constrain(c.getDryLayout(_inner(constraints)));
  }

  @override
  void performLayout() {
    final c = child;
    if (c == null) {
      size = constraints.smallest;
      _over = false;
      return;
    }
    c.layout(_inner(constraints), parentUsesSize: true);
    size = constraints.constrain(c.size);
    _over = c.size.width > size.width + 0.5;
    if (_over) onOverflow();
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (!_over) {
      super.paint(context, offset);
      return;
    }
    context.pushClipRect(needsCompositing, offset, Offset.zero & size, super.paint);
  }
}
