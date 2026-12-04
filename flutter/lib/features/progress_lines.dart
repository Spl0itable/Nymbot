import '../services/chat_engine.dart';
import '../services/connectors.dart';
import 'i18n/i18n.dart';

/// The client words each progress step from the worker's facts so it translates and matches the web app.
String progressLine(TurnStep step) {
  switch (step.kind) {
    case 'routing':
      return step.text.isNotEmpty && step.text != 'auto'
          ? t('Routing to {model}', {'model': step.text})
          : t('Routing this one');
    case 'stage':
      switch (step.text) {
        case 'reading':
          return t('Reading this conversation back off the relays');
        case 'encrypting':
          return t('Encrypting your message end-to-end');
        case 'opening':
          return t("Opening your message on Nymbot's server");
        case 'sealing':
          return t('Encrypting the reply to you');
        default:
          return '';
      }
    case 'route':
      return step.flag
          ? t('Sending the picture to a model that can see it')
          : t('Taking the {task} route', {'task': routeLabel(step.text)});
    case 'search':
      return t('Searching the web for “{query}”', {'query': step.text});
    case 'page':
      return t('Reading {url}', {'url': step.text});
    case 'vision':
      return step.call > 1
          ? t('Looking at {n} pictures', {'n': step.call})
          : t('Looking at the picture');
    case 'model':
      return step.of > 1
          ? t('Model call {n} of {total}', {'n': step.call, 'total': step.of})
          : t('Asking {model}', {'model': step.text});
    case 'effort':
      return step.text == 'planning'
          ? t('Planning the answer before writing it')
          : t('Reading the answer back against the question');
    case 'tool':
      return step.text.isNotEmpty
          ? '${toolLabel(step.tool)}: ${step.text}'
          : toolLabel(step.tool);
    case 'connector':
    case 'connector-tool':
      return Connectors.progressLine(step);
    case 'thinking':
      return step.text;
    case 'check':
      return step.tool == 'nudge' && step.text.isNotEmpty
          ? t('Progress check: {note}', {'note': step.text})
          : t('Progress check: on track');
    default:
      return '';
  }
}

/// Drops steps that repeat the line above.
List<TurnStep> trimProgress(List<TurnStep> steps) {
  final out = <TurnStep>[];
  for (final step in steps) {
    final before = out.isEmpty ? null : out.last;
    if (step.kind == 'model' &&
        step.of <= 1 &&
        before != null &&
        before.kind == 'routing' &&
        before.text == step.text) {
      continue;
    }
    out.add(step);
  }
  return out;
}

String routeLabel(String task) {
  switch (task) {
    case 'coding':
      return t('coding');
    case 'reasoning':
      return t('reasoning');
    case 'creative':
      return t('creative');
    case 'translation':
      return t('translation');
    default:
      return t('general');
  }
}

String toolLabel(String name) {
  switch (name) {
    case 'list_directory':
    case 'list_files':
      return t('Listing files');
    case 'read_file':
      return t('Reading');
    case 'search_code':
      return t('Searching the code');
    case 'glob':
      return t('Finding files');
    case 'write_file':
      return t('Writing');
    case 'edit_file':
      return t('Editing');
    case 'delete_file':
      return t('Deleting');
    case 'move_file':
      return t('Moving');
    case 'git_diff':
      return t('Reviewing the changes');
    case 'commit':
      return t('Committing');
    case 'ci_status':
      return t('Checking CI');
    case 'ci_logs':
      return t('Reading CI logs');
    case 'read_issue':
      return t('Reading the issue');
    case 'read_pull_request':
      return t('Reading the pull request');
    case 'explore':
      return t('Exploring');
    case 'create_branch':
      return t('Creating a branch');
    case 'open_pull_request':
      return t('Opening a pull request');
    case 'recall':
      return t('Looking back through this chat');
    case 'create_file':
      return t('Making a file');
    default:
      return t('Working');
  }
}
