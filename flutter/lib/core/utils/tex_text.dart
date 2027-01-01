const Map<String, String> _symbols = {
  'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'delta': 'δ', 'epsilon': 'ϵ', 'varepsilon': 'ε',
  'zeta': 'ζ', 'eta': 'η', 'theta': 'θ', 'vartheta': 'ϑ', 'iota': 'ι', 'kappa': 'κ', 'lambda': 'λ',
  'mu': 'μ', 'nu': 'ν', 'xi': 'ξ', 'pi': 'π', 'varpi': 'ϖ', 'rho': 'ρ', 'varrho': 'ϱ', 'sigma': 'σ',
  'varsigma': 'ς', 'tau': 'τ', 'upsilon': 'υ', 'phi': 'ϕ', 'varphi': 'φ', 'chi': 'χ', 'psi': 'ψ',
  'omega': 'ω', 'Gamma': 'Γ', 'Delta': 'Δ', 'Theta': 'Θ', 'Lambda': 'Λ', 'Xi': 'Ξ', 'Pi': 'Π',
  'Sigma': 'Σ', 'Upsilon': 'Υ', 'Phi': 'Φ', 'Psi': 'Ψ', 'Omega': 'Ω', 'hbar': 'ℏ', 'ell': 'ℓ',
  'infty': '∞', 'partial': '∂', 'nabla': '∇', 'emptyset': '∅', 'varnothing': '∅', 'aleph': 'ℵ',
  'Re': 'ℜ', 'Im': 'ℑ', 'imath': 'ı', 'jmath': 'ȷ', 'angle': '∠', 'triangle': '△', 'square': '□',
  'top': '⊤', 'bot': '⊥', 'degree': '°', 'ldots': '…', 'dots': '…', 'cdots': '⋯', 'vdots': '⋮',
  'ddots': '⋱', 'prime': '′', 'forall': '∀', 'exists': '∃', 'nexists': '∄', 'neg': '¬', 'lnot': '¬',
  'checkmark': '✓', 'dagger': '†', 'star': '⋆', 'circ': '∘', 'bullet': '∙', 'cdot': '⋅',
  'times': '×', 'div': '÷', 'pm': '±', 'mp': '∓', 'ast': '∗', 'oplus': '⊕', 'ominus': '⊖',
  'otimes': '⊗', 'odot': '⊙', 'cup': '∪', 'cap': '∩', 'setminus': '∖', 'wedge': '∧', 'land': '∧',
  'vee': '∨', 'lor': '∨', 'leq': '≤', 'le': '≤', 'geq': '≥', 'ge': '≥', 'neq': '≠', 'ne': '≠',
  'approx': '≈', 'equiv': '≡', 'sim': '∼', 'simeq': '≃', 'cong': '≅', 'propto': '∝', 'll': '≪',
  'gg': '≫', 'prec': '≺', 'succ': '≻', 'preceq': '⪯', 'succeq': '⪰', 'in': '∈', 'notin': '∉',
  'ni': '∋', 'subset': '⊂', 'supset': '⊃', 'subseteq': '⊆', 'supseteq': '⊇', 'nsubseteq': '⊈',
  'to': '→', 'rightarrow': '→', 'leftarrow': '←', 'gets': '←', 'leftrightarrow': '↔',
  'Rightarrow': '⇒', 'Leftarrow': '⇐', 'Leftrightarrow': '⇔', 'implies': '⟹', 'impliedby': '⟸',
  'iff': '⟺', 'mapsto': '↦', 'longrightarrow': '⟶', 'longleftarrow': '⟵', 'uparrow': '↑',
  'downarrow': '↓', 'nearrow': '↗', 'searrow': '↘', 'hookrightarrow': '↪', 'rightharpoonup': '⇀',
  'rightleftharpoons': '⇌', 'perp': '⊥', 'parallel': '∥', 'mid': '∣', 'nmid': '∤', 'vdash': '⊢',
  'models': '⊨', 'therefore': '∴', 'because': '∵', 'colon': ':', 'langle': '⟨', 'rangle': '⟩',
  'lfloor': '⌊', 'rfloor': '⌋', 'lceil': '⌈', 'rceil': '⌉', 'lbrace': '{', 'rbrace': '}',
  'lvert': '|', 'rvert': '|', 'lVert': '‖', 'rVert': '‖', 'vert': '|', 'Vert': '‖',
  'backslash': '\\', 'triangleq': '≜', 'doteq': '≐', 'lesssim': '≲', 'gtrsim': '≳', 'asymp': '≍',
  'bowtie': '⋈', 'lt': '<', 'gt': '>', 'sum': '∑', 'prod': '∏', 'coprod': '∐', 'bigcup': '⋃',
  'bigcap': '⋂', 'bigoplus': '⨁', 'bigotimes': '⨂', 'bigvee': '⋁', 'bigwedge': '⋀', 'int': '∫',
  'iint': '∬', 'iiint': '∭', 'oint': '∮',
};

const Map<String, String> _double = {
  'C': 'ℂ', 'H': 'ℍ', 'N': 'ℕ', 'P': 'ℙ', 'Q': 'ℚ', 'R': 'ℝ', 'Z': 'ℤ',
};

const Map<String, String> _raised = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ', 'd': 'ᵈ', 'e': 'ᵉ',
  'f': 'ᶠ', 'g': 'ᵍ', 'h': 'ʰ', 'i': 'ⁱ', 'j': 'ʲ', 'k': 'ᵏ', 'l': 'ˡ', 'm': 'ᵐ', 'n': 'ⁿ', 'o': 'ᵒ',
  'p': 'ᵖ', 'r': 'ʳ', 's': 'ˢ', 't': 'ᵗ', 'u': 'ᵘ', 'v': 'ᵛ', 'w': 'ʷ', 'x': 'ˣ', 'y': 'ʸ', 'z': 'ᶻ',
  'T': 'ᵀ', '′': '′', '∗': '*', '∘': '°',
};

const Map<String, String> _lowered = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '−': '₋', '=': '₌', '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
  'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ', 'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
  'v': 'ᵥ', 'x': 'ₓ',
};

const Map<String, String> _accents = {
  'hat': '\u0302', 'widehat': '\u0302', 'bar': '\u0304', 'overline': '\u0305', 'vec': '\u20D7',
  'tilde': '\u0303', 'widetilde': '\u0303', 'dot': '\u0307', 'ddot': '\u0308', 'check': '\u030C',
  'underline': '\u0332',
};

const Map<String, (String, String)> _frames = {
  'pmatrix': ('(', ')'), 'bmatrix': ('[', ']'), 'Bmatrix': ('{', '}'), 'vmatrix': ('|', '|'),
  'Vmatrix': ('‖', '‖'), 'cases': ('{ ', ''),
};

const Set<String> _plainArg = {
  'text', 'textrm', 'textnormal', 'textbf', 'textit', 'texttt', 'mbox', 'hbox',
};

const Set<String> _styleArg = {
  'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'mathscr', 'mathfrak', 'boldsymbol',
  'bm', 'operatorname', 'boxed', 'overbrace', 'underbrace', 'overrightarrow',
};

const Set<String> _silent = {
  'left', 'right', 'middle', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl',
  'biggr', 'Biggl', 'Biggr', 'bigm', 'Bigm', 'displaystyle', 'textstyle', 'scriptstyle', 'limits',
  'nolimits', 'rm', 'bf', 'it', 'nonumber', 'notag', 'hline',
};

final RegExp _spaced = RegExp(r'^[=<>≤≥≠≈≡∼≃≅∝≪≫∈∉⊂⊃⊆⊇→←↔⇒⇐⇔⟹⟸⟺↦⟶⟵×÷±∓⋅∧∨∪∩≜≐⊢⊨∣∥⊥]$');

final RegExp _word = RegExp(r'[A-Za-z]');

final RegExp _simple = RegExp(r'^[\p{L}\p{N}\p{M}.′ⁿ⁰-⁹²³¹₀-₉]*$', unicode: true);

final RegExp _single = RegExp(r'^(?:\p{N}+(?:\.\p{N}+)?|\p{L}[\p{M}′⁰-⁹²³¹₀-₉ⁿ]*)$', unicode: true);

String texToText(String source) {
  final text = source.trim();
  if (text.isEmpty || text.length > 6000) return text;
  try {
    final out = _Tex(text).all();
    return out.isEmpty ? text : out;
  } catch (_) {
    return text;
  }
}

class _Tex {
  _Tex(this.s);

  final String s;
  int at = 0;
  int deep = 0;

  String all() => _tidy(_until(const {}));

  static String _tidy(String v) => v
      .split('\n')
      .map((l) => l.replaceAll(RegExp(r'[ \t]+'), ' ').trim())
      .where((l) => l.isNotEmpty)
      .join('\n');

  String _until(Set<String> ends) {
    if (++deep > 120) throw StateError('deep');
    final out = StringBuffer();
    while (at < s.length) {
      if (ends.any((e) => s.startsWith(e, at))) break;
      out.write(_piece(out));
    }
    deep--;
    return out.toString();
  }

  String _arg() {
    while (at < s.length && s[at].trim().isEmpty) {
      at++;
    }
    if (at >= s.length) return '';
    if (s[at] != '{') return _atom();
    at++;
    final inner = _until(const {'}'});
    if (at < s.length) at++;
    return inner.trim();
  }

  String _raw() {
    while (at < s.length && s[at].trim().isEmpty) {
      at++;
    }
    if (at >= s.length || s[at] != '{') return '';
    var level = 0;
    final from = at + 1;
    for (; at < s.length; at++) {
      if (s[at] == r'\') {
        at++;
      } else if (s[at] == '{') {
        level++;
      } else if (s[at] == '}' && --level == 0) {
        return s.substring(from, at++);
      }
    }
    return s.substring(from);
  }

  String _script(String value, Map<String, String> to, String mark) {
    final v = value.replaceAll(' ', '');
    if (v.isEmpty) return '';
    final chars = v.split('');
    if (chars.every(to.containsKey)) return chars.map((c) => to[c]!).join();
    return v.runes.length == 1 ? '$mark$v' : '$mark($v)';
  }

  String _piece(StringBuffer before) {
    final ch = s[at];
    if (ch == '^' || ch == '_') {
      at++;
      final v = _arg();
      return ch == '^' ? _script(v, _raised, '^') : _script(v, _lowered, '_');
    }
    if (ch == '%') {
      while (at < s.length && s[at] != '\n') {
        at++;
      }
      return '';
    }
    final got = _atom();
    if (got == '−' || got == '+') {
      final had = before.toString().trimRight();
      final sign = had.isEmpty || RegExp(r'[=<>(\[{,≤≥≈→⇒/⋅×]$').hasMatch(had);
      return sign ? got : ' $got ';
    }
    return _spaced.hasMatch(got) ? ' $got ' : got;
  }

  String _atom() {
    final ch = s[at];
    if (ch == '{') {
      at++;
      final inner = _until(const {'}'});
      if (at < s.length) at++;
      return inner;
    }
    if (ch == r'\') return _command();
    at++;
    return switch (ch) {
      '}' => '',
      '&' => ' ',
      '~' => ' ',
      '-' => '−',
      '*' => '∗',
      "'" => '′',
      _ when ch.trim().isEmpty => ' ',
      _ => ch,
    };
  }

  String _group(String v) => _simple.hasMatch(v) ? v : '($v)';

  String _command() {
    at++;
    if (at >= s.length) return '';
    if (!_word.hasMatch(s[at])) {
      final c = s[at++];
      return switch (c) {
        r'\' => '\n',
        ',' || ':' || ';' || ' ' => ' ',
        '!' => '',
        '|' => '‖',
        _ => c,
      };
    }
    final from = at;
    while (at < s.length && _word.hasMatch(s[at])) {
      at++;
    }
    final name = s.substring(from, at);
    if (at < s.length && s[at] == '*') at++;
    final symbol = _symbols[name];
    if (symbol != null) return symbol;
    if (_silent.contains(name)) {
      if ((name == 'left' || name == 'right') && at < s.length && s[at] == '.') at++;
      return '';
    }
    if (_plainArg.contains(name)) return _raw();
    if (_styleArg.contains(name)) return _arg();
    final accent = _accents[name];
    if (accent != null) {
      final v = _arg();
      return v.runes.length == 1 ? '$v$accent' : v;
    }
    switch (name) {
      case 'frac' || 'dfrac' || 'tfrac' || 'cfrac':
        final top = _arg();
        final bottom = _arg();
        return '${_group(top)}/${_single.hasMatch(bottom) ? bottom : '($bottom)'}';
      case 'binom' || 'dbinom' || 'tbinom':
        final top = _arg();
        final bottom = _arg();
        return 'C($top, $bottom)';
      case 'sqrt':
        var index = '';
        if (at < s.length && s[at] == '[') {
          at++;
          index = _script(_until(const {']'}), _raised, '^');
          if (at < s.length) at++;
        }
        return '$index√${_group(_arg())}';
      case 'mathbb':
        return _raw().split('').map((c) => _double[c] ?? c).join();
      case 'overset' || 'stackrel' || 'underset':
        final over = _arg();
        final base = _arg();
        return name == 'underset' ? '$base${_script(over, _lowered, '_')}' : '$base${_script(over, _raised, '^')}';
      case 'not':
        return '${_arg()}\u0338';
      case 'pmod':
        return ' (mod ${_arg()})';
      case 'bmod' || 'mod':
        return ' mod ';
      case 'quad' || 'qquad' || 'enspace' || 'thinspace':
        return '  ';
      case 'label' || 'tag':
        _raw();
        return '';
      case 'begin':
        return _table(_raw().trim());
      case 'end':
        _raw();
        return '';
    }
    return name;
  }

  String _table(String name) {
    if (name == 'array') _raw();
    final inner = _tidy(_until(const {r'\end'}));
    if (at < s.length) {
      at += 4;
      _raw();
    }
    final frame = _frames[name];
    if (frame == null) return '\n$inner\n';
    final rows = inner.split('\n');
    if (name == 'cases') return '{ ${rows.join('; ')}';
    return '${frame.$1}${rows.join('; ')}${frame.$2}';
  }
}
