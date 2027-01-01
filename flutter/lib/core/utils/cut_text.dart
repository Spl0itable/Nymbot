String cutText(String text, int max) {
  if (text.length <= max) return text;
  return text.substring(0, cutPoint(text, max));
}

int cutPoint(String text, int at) {
  if (at <= 0) return 0;
  if (at >= text.length) return text.length;
  final before = text.codeUnitAt(at - 1);
  final after = text.codeUnitAt(at);
  final split =
      before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF;
  return split ? at - 1 : at;
}
