import {ContextTracker, ExternalTokenizer, InputStream, Stack} from "@lezer/lr"
import {Tree, SyntaxNode} from "@lezer/common"
import {
  BlockComment, DocComment, LineComment, Pod, Heredoc, rawHeredoc, interpolatingHeredoc, heredocStart,
  heredocElement, interpolatingHeredocElement,
  podStart, podEnd, podEndDirective, podText, PodDirective, PodHeading, PodStrong, PodEmphasis, PodCode, PodLink,
  PodFormat,
  MethodName, Version, regexLiteral, Regex, transliteration, Operator, Number as NumberTerm, radixNumber, PairKey,
  VariableName, AttributeName, SpecialVariable, operatorVariable, namedCapture,
  Identifier, TypeName, StringLiteral, Interpolation, NestedDelimiters, self, True, False, Nil, multi, proto, only,
  PackageName, RoutineName, methodRoutineName, RegexName, EnumName, SubsetName, ConstantName,
  methodDot, declaredName, declaredMethodName, declaredVariable, smiley, noSmiley, plainName, multiName, multiRoutineName, wordOperator,
  rawString, quoteStart, quoteContent, quoteNestOpen, quoteNestClose, quoteEnd, quotedString, interpolatingWordList,
  regexBody, regexStart, regexBodyEnd, regexLitOpen, regexLitClose,
  regexText, CharacterClass, Assertion, regexQuote, regexOperator, regexComment,
  regexBlockComment, regexCapture
} from "./syntax.grammar.terms"

const enum Ch {
  Tab = 9,
  Newline = 10,
  Return = 13,
  Space = 32,
  Bang = 33,
  DoubleQuote = 34,
  Hash = 35,
  Dollar = 36,
  Percent = 37,
  Amp = 38,
  Apostrophe = 39,
  ParenOpen = 40,
  ParenClose = 41,
  Star = 42,
  Plus = 43,
  Comma = 44,
  Hyphen = 45,
  Dot = 46,
  Slash = 47,
  _0 = 48,
  _9 = 57,
  Colon = 58,
  Semicolon = 59,
  Less = 60,
  Equals = 61,
  Greater = 62,
  Question = 63,
  At = 64,
  A = 65,
  D = 68,
  Q = 81,
  R = 82,
  U = 85,
  X = 88,
  Z = 90,
  BracketOpen = 91,
  Backslash = 92,
  BracketClose = 93,
  Caret = 94,
  Underscore = 95,
  Backtick = 96,
  a = 97,
  q = 113,
  v = 118,
  z = 122,
  BraceOpen = 123,
  Pipe = 124,
  BraceClose = 125,
  Tilde = 126,
  GuillemetOpen = 0xab,
  GuillemetClose = 0xbb,
}

// Opening bracket -> closing bracket, for the delimiters of quotes and
// embedded comments. Raku accepts any Unicode bracket pair; this lists
// the ones that are likely to be typed.
export const brackets: {[open: number]: number} = {}
for (let pair of ["()", "[]", "{}", "<>", "«»", "｢｣", "「」", "『』", "（）", "［］", "｛｝", "【】", "〈〉", "《》", "〔〕"])
  brackets[pair.charCodeAt(0)] = pair.charCodeAt(1)

function isAsciiLetter(ch: number) { return ch >= Ch.a && ch <= Ch.z || ch >= Ch.A && ch <= Ch.Z }

function isDigit(ch: number) { return ch >= Ch._0 && ch <= Ch._9 }

// The characters of the grammar's whitespace token, the byte order mark among them.
function isSpace(ch: number) {
  return ch == Ch.Space || ch >= Ch.Tab && ch <= Ch.Return || ch == 0x85 || ch == 0xa0 || ch == 0x1680 ||
    ch >= 0x2000 && ch <= 0x200a || ch == 0x2028 || ch == 0x2029 || ch == 0x202f || ch == 0x205f || ch == 0x3000 ||
    ch == 0xfeff
}

// Keep these ranges in sync with identifierStart in syntax.grammar. The
// input is read in UTF-16 code units, so the astral planes show up here
// as the surrogate range.
function isIdentifierStart(ch: number) {
  return isAsciiLetter(ch) || ch == Ch.Underscore ||
    ch == 0xaa || ch == 0xb5 || ch == 0xba ||
    ch >= 0xc0 && ch <= 0x1fff && ch != 0xd7 && ch != 0xf7 && ch != 0x1680 ||
    ch >= 0x2071 && ch <= 0x2184 && isLetterAmongSymbols(ch) ||
    ch >= 0x2c00 && ch <= 0x2fef ||
    ch >= 0x3005 && ch <= 0x303c && (ch <= 0x3006 || ch >= 0x302a && ch <= 0x3035 && ch != 0x3030 || ch >= 0x303b) ||
    ch >= 0x3040 && ch <= 0xdfff && !isEnclosedCjkNumber(ch) ||
    ch >= 0xf900 && ch <= 0xfdff ||
    ch >= 0xfe70 && ch <= 0xfefc ||
    ch >= 0xff21 && ch <= 0xff3a || ch >= 0xff41 && ch <= 0xff5a || ch >= 0xff66 && ch <= 0xffdc
}

// The letters among the superscripts, subscripts, letterlike symbols
// and number forms: ⁿ ₐ ℂ ℝ ℵ ⅅ Ↄ.
function isLetterAmongSymbols(ch: number) {
  return ch == 0x2071 || ch == 0x207f || ch >= 0x2090 && ch <= 0x209c ||
    ch == 0x2102 || ch == 0x2107 || ch >= 0x210a && ch <= 0x2113 || ch == 0x2115 ||
    ch >= 0x2119 && ch <= 0x211d || ch == 0x2124 || ch == 0x2126 || ch == 0x2128 ||
    ch >= 0x212a && ch <= 0x212d || ch >= 0x212f && ch <= 0x2139 || ch >= 0x213c && ch <= 0x213f ||
    ch >= 0x2145 && ch <= 0x2149 || ch == 0x214e || ch == 0x2183 || ch == 0x2184
}

// The numbers in the CJK blocks, which the grammar's Number takes: ㆒ ㈠ ㉑ ㊀ ㊱
function isEnclosedCjkNumber(ch: number) {
  return ch >= 0x3192 && ch <= 0x3195 || ch >= 0x3220 && ch <= 0x3229 || ch >= 0x3248 && ch <= 0x324f ||
    ch >= 0x3251 && ch <= 0x325f || ch >= 0x3280 && ch <= 0x3289 || ch >= 0x32b1 && ch <= 0x32bf
}

// The characters that Operator runs are made of in syntax.grammar,
// leaving out the non-ASCII ones.
function isOperatorChar(ch: number) {
  return ch == Ch.Plus || ch == Ch.Hyphen || ch == Ch.Star || ch == Ch.Slash || ch == Ch.Tilde ||
    ch == Ch.Caret || ch == Ch.Pipe || ch == Ch.Less || ch == Ch.Greater || ch == Ch.Equals ||
    ch == Ch.Bang || ch == Ch.Question || ch == Ch.Percent || ch == Ch.Amp
}

// Keep these in sync with operatorChar in syntax.grammar: the characters
// that a run of them makes one Operator token of.
function isOperatorRunChar(ch: number) {
  if (ch < 0x80)
    return ch == Ch.Plus || ch == Ch.Hyphen || ch == Ch.Star || ch == Ch.Slash || ch == Ch.Tilde || ch == Ch.Caret ||
      ch == Ch.Pipe || ch == Ch.Less || ch == Ch.Greater || ch == Ch.Equals || ch == Ch.Bang || ch == Ch.Question ||
      ch == Ch.Backslash
  return ch >= 0xa1 && ch <= 0xa9 || ch == 0xab || ch == 0xac || ch >= 0xae && ch <= 0xb1 || ch == 0xb4 ||
    ch >= 0xb6 && ch <= 0xb8 || ch == 0xbb || ch == 0xbf || ch == 0xd7 || ch == 0xf7 ||
    ch >= 0x2010 && ch <= 0x2017 || ch >= 0x2020 && ch <= 0x2027 || ch >= 0x2030 && ch <= 0x205e ||
    ch >= 0x2190 && ch <= 0x2bff && ch != 0x2205 /* ∅ */ && ch != 0x221e /* ∞ */ &&
      // The circled numbers: ① ⑴ ⒈ ⓪ ❶
      !(ch >= 0x2460 && ch <= 0x249b || ch >= 0x24ea && ch <= 0x24ff || ch >= 0x2776 && ch <= 0x2793)
}

// Whether the character at offset `pos` would continue a name that ends
// right before it.
function continuesName(input: InputStream, pos: number) {
  let ch = input.peek(pos)
  return isIdentifierStart(ch) || isDigit(ch) ||
    (ch == Ch.Hyphen || ch == Ch.Apostrophe) && isIdentifierStart(input.peek(pos + 1))
}

// The offset after the (possibly `::`-qualified) name that starts at
// offset `pos`, or -1 when there is no name there.
function nameEnd(input: InputStream, pos: number) {
  if (!isIdentifierStart(input.peek(pos))) return -1
  for (pos++;;) {
    let ch = input.peek(pos)
    if (continuesName(input, pos)) pos++
    else if (ch == Ch.Colon && input.peek(pos + 1) == Ch.Colon && isIdentifierStart(input.peek(pos + 2))) pos += 3
    else return pos
  }
}

function repeats(input: InputStream, pos: number, ch: number, count: number) {
  for (let i = 0; i < count; i++) if (input.peek(pos + i) != ch) return false
  return true
}

function word(input: InputStream, from: number, to: number) {
  let result = ""
  for (let i = from; i < to; i++) result += String.fromCharCode(input.peek(i))
  return result
}

// ---- Context ----
//
// The grammar does not parse expressions, so whether `/` divides or
// starts a regex, and whether `<` compares or starts a word list, is
// decided from the token before it.

const enum Mode {
  // A term is expected: at the start, after an operator, a keyword, an
  // opening bracket or a separator.
  Term,
  // The last token ended a term.
  AfterTerm,
  // The last token was a bare name, which can be a term, a call that
  // takes arguments, or a type in front of what it declares. Spacing
  // decides: `say /x/` and `Int %h` against `pi / 2`.
  AfterName,
  // The last token was a closing brace. A line break after it ends the
  // statement.
  AfterBlock,
  // The last token was `multi`, `proto` or `only`. A term is expected,
  // and a name with a signature or a body declares a sub.
  AfterMulti,
  // The last token was a lone `*` where a term was expected: the
  // whatever star. Spacing decides what follows, as after a name, but
  // double angles that an operator character follows start a hyper
  // infix: * «+« 1
  AfterStar,
}

// The things that a quote can interpolate, as bits. `"…"` and qq take
// all of them, and adverbs switch them one by one: q:c, qq:!s
const enum Interpolate {
  Closure = 1,
  Scalar = 2,
  Array = 4,
  Hash = 8,
  Function = 16,
  Backslash = 32,
  All = 63,
}

// A quote that is being read piece by piece because it interpolates.
class Quote {
  hash: number
  constructor(readonly parent: Quote | null,
              readonly open: number,
              readonly close: number,
              readonly count: number,
              readonly interpolates: number,
              // Whether a backslash that does not start an escape still
              // takes the delimiter after it out of play: q:c[a \] b]
              readonly escapes: boolean) {
    let hash = parent ? parent.hash : 7
    for (let part of [open, count, interpolates, escapes ? 1 : 0]) hash = (hash * 31 + part) | 0
    this.hash = hash
  }
}

// A heredoc that was opened, and whose text has not started yet.
interface OpenHeredoc {
  // The line that ends it holds only this.
  readonly terminator: string
  // Whether it interpolates everything, as qq:to does.
  readonly interpolates: boolean
}

const noHeredocs: readonly OpenHeredoc[] = []

// The quote that the text of a heredoc is read as. It has no
// delimiters, and ends where the text does.
const heredocQuote = new Quote(null, -1, -1, 1, Interpolate.All, true)

const enum PodKind {
  // =begin name ... =end name
  Delimited,
  // =for name, =head1, =TITLE: up to the next blank line or directive.
  Paragraph,
  // =finish: the rest of the file.
  Finish,
}

// The body of a regex declaration, or the inside of a regex literal,
// that is being read piece by piece.
class RegexBody {
  hash: number
  constructor(// The body around the block of code that this one is in.
              readonly parent: RegexBody | null,
              // How many braces are open in a block of code in the
              // regex. Zero in the regex itself.
              readonly braces: number,
              // For a regex literal, the position in the document of
              // the delimiter that closes it. It is not part of the
              // hash, which is to be the same before and after an edit
              // that moves the literal.
              readonly literalEnd = -1) {
    this.hash = ((parent ? parent.hash * 31 : 0) + 7919 * (braces + 1) + (literalEnd < 0 ? 0 : 104729)) | 0
  }

  withBraces(braces: number) { return new RegexBody(this.parent, braces, this.literalEnd) }
}

// A Pod block that is being read piece by piece.
class PodBlock {
  hash: number
  constructor(readonly kind: PodKind,
              // What follows `=begin`, which `=end` has to repeat.
              readonly name: string,
              // Whether it holds code, in which formatting codes are not read.
              readonly code: boolean) {
    let hash = 101 + kind * 7 + (code ? 3 : 0)
    for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0
    this.hash = hash
  }
}

class Context {
  // An old node is only reused where this is the same as where it was
  // made. The mode is left out: it changes with every token, which
  // would rule out nearly all reuse, and `reuse` works it out again.
  readonly hash: number
  constructor(readonly mode: Mode,
              readonly quote: Quote | null,
              // The heredocs that were opened on the current line, whose
              // text starts on the next one.
              readonly heredocs: readonly OpenHeredoc[],
              readonly pod: PodBlock | null,
              // The body of a regex declaration that this is in.
              readonly regex: RegexBody | null,
              hash = -1) {
    if (hash < 0) {
      hash = (quote ? quote.hash : 0) ^ (pod ? pod.hash : 0) ^ (regex ? regex.hash : 0)
      for (let {terminator, interpolates} of heredocs) {
        hash = (hash * 31 + (interpolates ? 19 : 17)) | 0
        for (let i = 0; i < terminator.length; i++) hash = (hash * 31 + terminator.charCodeAt(i)) | 0
      }
      // Negative values stand for "not worked out yet".
      hash &= 0x7fffffff
    }
    this.hash = hash
  }
  withMode(mode: Mode) {
    return mode == this.mode ? this : new Context(mode, this.quote, this.heredocs, this.pod, this.regex, this.hash)
  }
  withHeredocs(heredocs: readonly OpenHeredoc[]) {
    return heredocs == this.heredocs ? this : new Context(this.mode, this.quote, heredocs, this.pod, this.regex)
  }
  withQuote(mode: Mode, quote: Quote | null, heredocs = this.heredocs) {
    return new Context(mode, quote, heredocs, this.pod, this.regex)
  }
  withPod(pod: PodBlock | null) { return new Context(this.mode, this.quote, this.heredocs, pod, this.regex) }
  withRegex(regex: RegexBody | null) {
    return new Context(this.mode, this.quote, this.heredocs, this.pod, regex)
  }
}

// The nodes of a string: a quote, the token of a word list that
// interpolates, and the tree of its inside, which takes the place of
// that token.
const stringTerms = new Set([quotedString, interpolatingWordList, StringLiteral])

// The mode after a token or a node, for those where the term settles
// it. Shifting a token and reusing a node both look here, so that they
// agree.
const termModes = new Map<number, Mode>()
for (let term of [VariableName, AttributeName, SpecialVariable, operatorVariable, namedCapture, NumberTerm, radixNumber, Version, MethodName,
                  PairKey, rawString, quoteEnd, ...stringTerms, regexLiteral, transliteration, regexBody,
                  // The tree of the inside of a regex literal, which takes the
                  // place of the literal's token in a node that is reused.
                  Regex, self, True, False, Nil,
                  // The pieces of a regex. What follows them is more of
                  // the regex, or the brace that closes it.
                  regexText, CharacterClass, Assertion, regexQuote, regexOperator, regexComment,
                  regexBlockComment, regexCapture])
  termModes.set(term, Mode.AfterTerm)
for (let term of [Identifier, TypeName, smiley, noSmiley, declaredName, declaredMethodName, declaredVariable, PackageName, RoutineName,
                  methodRoutineName, multiName, multiRoutineName, RegexName, EnumName, SubsetName, ConstantName])
  termModes.set(term, Mode.AfterName)
// The `}` of "{...}" in a string does not take a subscript.
for (let term of [quoteContent, quoteNestOpen, quoteNestClose, NestedDelimiters, Interpolation])
  termModes.set(term, Mode.Term)
for (let term of [multi, proto, only]) termModes.set(term, Mode.AfterMulti)

// The mode after the operator at offset `offset`, from its first three
// characters. `after` is the mode before it.
function modeAfterOperator(input: InputStream, offset: number, first: number, second: number, third: number,
                           after: Mode) {
  // A lone `*` is as often the whatever star as a multiplication. After
  // a term, it is the multiplication: in `$x * «-1 2»`, a word list follows.
  if (first == Ch.Star && !isOperatorChar(second))
    return after == Mode.AfterTerm || after == Mode.AfterBlock && !atLineStart(input, offset) ? Mode.AfterName : Mode.AfterStar
  // A power in superscript, $x², leaves the term complete. These are
  // the characters that the grammar's Operator token takes for one.
  // So does the empty set, ∅, which is a term.
  if (first == 0xb2 || first == 0xb3 || first == 0xb9 || first == 0x2070 || first >= 0x2074 && first <= 0x207b ||
      first == 0x2205 && second < 0)
    return Mode.AfterTerm
  // Postfix increment and decrement leave the term complete. After a
  // block, only on its line: the statement ends at the line break.
  if ((first == Ch.Plus || first == Ch.Hyphen) && second == first && !isOperatorChar(third) &&
      (after == Mode.AfterTerm || after == Mode.AfterBlock && !atLineStart(input, offset))) return Mode.AfterTerm
  return Mode.Term
}

// The mode after a token that the terms file has no name for, from its
// first character. Keywords and identifiers come through here alike;
// an identifier gets its mode when the Identifier node is reduced,
// unless modeAfter has found it to be a term that takes no arguments.
function modeAfterChar(first: number) {
  if (first == Ch.ParenClose || first == Ch.BracketClose || first == Ch.Dollar || first == Ch.At) return Mode.AfterTerm
  // A capitalized name, taken to be a type.
  if (first >= Ch.A && first <= Ch.Z) return Mode.AfterName
  return first == Ch.BraceClose ? Mode.AfterBlock : Mode.Term
}

// The built-in names that stand for a value and take no arguments. The
// constant `e` is left out: a routine or a variable of one's own is too
// often named that.
const termWords = /^(pi|π|tau|τ|now|time|rand)$/

// Whether the `<` at offset `at` follows the key of a pair, as in
// :ver<1> and :auth<zef:me>, and not a qualified name: Foo::Bar<x>
function isPairValue(input: InputStream, at: number) {
  let pos = at - 1
  while (pos > at - maxGap && continuesName(input, pos)) pos--
  return pos < at - 1 && input.peek(pos) == Ch.Colon && input.peek(pos - 1) != Ch.Colon &&
    isIdentifierStart(input.peek(pos + 1))
}

// The mode after the token of the given term at the input's position.
// `before` is the mode before it, and `size` the token's length, which
// only an operator needs: one can be cut short of the operator
// characters after it, as the `*` of `*/2` and the `++` of `$i++/2`.
function modeAfter(term: number, input: InputStream, offset: number, before: Mode, size = 0) {
  let mode = termModes.get(term)
  // A term that takes no arguments is followed by an operator: pi /2
  // The token of a name has no term to go by, and is looked at when it
  // is shifted, so that the Identifier node can keep the mode when it
  // is reduced (trackContext.reduce).
  // A token of no length, which error recovery inserts, is no name.
  if (term == Identifier || mode == null && size > 0 && term != Operator && term != wordOperator) {
    let end = nameEnd(input, offset)
    // Most names are longer than these, and are not looked at further.
    if (end > offset && end - offset <= 4 && (term == Identifier || end - offset <= size) &&
        termWords.test(word(input, offset, end))) return Mode.AfterTerm
  }
  // The value of a pair, as in :ver<1>, can be followed by a term: the
  // import list of `use Foo:ver<1> <a b>`. Spacing decides, as after a name.
  if ((term == rawString || term == quotedString) && input.peek(offset) == Ch.Less && isPairValue(input, offset))
    return Mode.AfterName
  if (mode != null) return mode
  let first = input.peek(offset)
  if (term == Operator || term == wordOperator)
    return modeAfterOperator(input, offset, first, size > 1 ? input.peek(offset + 1) : -1,
                             size > 2 ? input.peek(offset + 2) : -1, before)
  return modeAfterChar(first)
}

// The context at the start of a parse. The tokens that start the parse
// of the inside of another token are only looked for while the context
// is still this one, which spares asking the parser whether they can
// be shifted at every other token.
const startContext = new Context(Mode.Term, null, noHeredocs, null, null)

// The tokens of the text of a heredoc, and the tree of its inside,
// which takes the place of the token of one that interpolates.
const heredocTerms = new Set([rawHeredoc, interpolatingHeredoc, heredocElement, interpolatingHeredocElement, Heredoc])

const skippedTerms = new Set([LineComment, DocComment, BlockComment, ...heredocTerms, Pod, podStart, podEnd, podEndDirective,
                              podText, PodDirective, PodHeading, PodStrong, PodEmphasis, PodCode, PodLink, PodFormat])

// The heredoc that the quote at offset `at` opens, when it opens one.
// Its terminator is what the quote holds: END for q:to/END/
function heredocAt(input: InputStream, at: number): OpenHeredoc | null {
  let first = input.peek(at)
  if (first != Ch.q && first != Ch.Q) return null
  let opening = readOpening(input, at)
  if (!opening || !opening.heredoc) return null
  let end = opening.start
  while (input.peek(end) != opening.close && input.peek(end) != Ch.Newline && input.peek(end) >= 0) end++
  // An empty one, as in the `q:to//` of a quote that is being typed,
  // would end the heredoc at the next blank line.
  let terminator = word(input, opening.start, end).trim()
  return terminator ? {terminator, interpolates: opening.interpolates == Interpolate.All} : null
}

// `heredocs`, with the heredoc that the quote at offset `at` opens, if
// it opens one.
function withHeredocAt(heredocs: readonly OpenHeredoc[], input: InputStream, at: number) {
  let heredoc = heredocAt(input, at)
  return heredoc ? heredocs.concat(heredoc) : heredocs
}

function hasNewline(input: InputStream, from: number, to: number) {
  for (let i = from; i < to; i++) if (input.peek(i) == Ch.Newline) return true
  return false
}

// The heredocs that are open after a reused node, of which the input is
// at the start. As when tokens are shifted, a line break between tokens
// and the text of a heredoc close the ones before them. `inQuote` tells
// that the node is a run of pieces of a quote.
function heredocsAfter(node: Tree, input: InputStream, before: readonly OpenHeredoc[], inQuote: boolean) {
  // Most reused nodes are single tokens.
  if (!node.children.length && !stringTerms.has(node.type.id) && !heredocTerms.has(node.type.id)) return before
  let cursor = node.cursor(), found: {pos: number, heredoc: OpenHeredoc}[] = [], closedAt = -1
  // Goes over the node at the cursor, and tells whether the heredocs
  // before some point in it are closed. It sets `closedAt` to the last
  // such point in the node, or to -1.
  function scan(text = false): boolean {
    closedAt = -1
    let type = cursor.type.id, {from, to} = cursor
    if (heredocTerms.has(type)) { closedAt = to; return true }
    let isString = stringTerms.has(type)
    if (isString) {
      let heredoc = heredocAt(input, from)
      if (heredoc) found.push({pos: from, heredoc})
    }
    // The tree of the inside of a regex literal or of a word list. It
    // was one token when it was shifted, which opens no heredoc.
    if (type == Regex || type == StringLiteral) return false
    // Between the pieces of a string lies its text, not whitespace.
    if (isString || text || type == NestedDelimiters) {
      // Nothing between the pieces closes the heredocs, so there is no
      // point at which a walk from the end could stop. The children are
      // gone over from the start instead, as going back to the previous
      // one in a buffer is a search from its start. The last child that
      // closes the heredocs sets the point.
      if (!cursor.firstChild()) return false
      let last = -1
      do {
        if (scan()) last = closedAt
      } while (cursor.nextSibling())
      closedAt = last
      cursor.parent()
      return closedAt >= 0
    }
    // Between the children of anything else lie tokens, and a line
    // break there closes the heredocs, so the walk goes from the end and
    // stops at the last one.
    if (!cursor.lastChild()) return false
    for (let gapEnd = to;;) {
      if (hasNewline(input, cursor.to, gapEnd)) { closedAt = gapEnd; break }
      if (scan()) break
      gapEnd = cursor.from
      if (!cursor.prevSibling()) {
        if (hasNewline(input, from, gapEnd)) closedAt = gapEnd
        break
      }
    }
    cursor.parent()
    return closedAt >= 0
  }
  // A piece on its own, such as an Interpolation, is a named node.
  scan(inQuote && node.type.isAnonymous)
  if (!found.length && closedAt < 0) return before
  let after = found.filter(opener => opener.pos >= closedAt).sort((a, b) => a.pos - b.pos).map(opener => opener.heredoc)
  return closedAt < 0 ? before.concat(after) : after.length ? after : noHeredocs
}

// The last token in `node` that says what the mode after it is: one
// that is not a comment or Pod, which leave the mode as it was. A node
// that settles the mode by itself counts as a token. Null when the
// node holds nothing but comments.
function lastToken(node: SyntaxNode): SyntaxNode | null {
  if (termModes.has(node.type.id) || !node.lastChild) return skippedTerms.has(node.type.id) ? null : node
  for (let child: SyntaxNode | null = node.lastChild; child; child = child.prevSibling) {
    let found = skippedTerms.has(child.type.id) ? null : lastToken(child)
    if (found) return found
  }
  return null
}

// The token before `token` in `top`, by the same rule as lastToken.
// Null when there is none in it.
function tokenBefore(token: SyntaxNode, top: SyntaxNode): SyntaxNode | null {
  for (let node: SyntaxNode = token; node != top && node.parent; node = node.parent)
    for (let sibling = node.prevSibling; sibling; sibling = sibling.prevSibling) {
      let found = skippedTerms.has(sibling.type.id) ? null : lastToken(sibling)
      if (found) return found
    }
  return null
}

// The mode after a reused node, which `before` is the mode before. Only
// an operator's mode depends on the mode before it (a `++` is postfix
// after a term), so the operators at the end of the node are gone back
// over to the token before them, and their modes are worked out from
// there, as shifting them did. Null when the node holds no token.
function modeAfterNode(top: SyntaxNode, input: InputStream, before: Mode): Mode | null {
  let last = lastToken(top)
  if (!last) return null
  let operators: SyntaxNode[] = [], token: SyntaxNode | null = last
  while (token && (token.type.id == Operator || token.type.id == wordOperator)) {
    operators.push(token)
    token = tokenBefore(token, top)
  }
  // The node's positions count from its start, where the input is.
  let mode = token ? modeAfter(token.type.id, input, token.from, before, token.to - token.from) : before
  for (let i = operators.length - 1; i >= 0; i--)
    mode = modeAfter(operators[i].type.id, input, operators[i].from, mode, operators[i].to - operators[i].from)
  return mode
}

export const trackContext = new ContextTracker<Context>({
  start: startContext,
  shift(context, term, stack, input) {
    if (heredocTerms.has(term)) return context.withHeredocs(noHeredocs)
    // The text of a heredoc that interpolates is read by a parser of
    // its own, as a quote without delimiters.
    if (term == heredocStart) return context.withQuote(Mode.Term, heredocQuote)
    // Error recovery can insert a podStart of no length where there is
    // no directive. That starts no block, or the text up to the next
    // blank line would become Pod.
    if (term == podStart) {
      let end = podDirectiveEnd(input)
      return end > 0 ? context.withPod(readPodStart(input, end)) : context
    }
    if (term == podEnd || term == podEndDirective) return context.withPod(null)
    if (skippedTerms.has(term)) return context
    let {regex} = context
    if (term == regexStart) return context.withRegex(new RegexBody(regex, 0))
    if (term == regexBodyEnd) return context.withRegex(regex && regex.parent).withMode(termModes.get(regexBody)!)
    // The inside of a regex literal is read by a parser of its own, of
    // which these are the first and the last token. The closing
    // delimiter is found the way termToken found it when it made the
    // literal one token, so that the two agree on where the regex ends.
    if (term == regexLitOpen) {
      let opening = regexOpening(input), end = opening ? regexEnd(input, opening) : -1
      // Without one, which takes a parse that does not start from a
      // literal, the regex runs to the end of what is parsed.
      return context.withRegex(new RegexBody(null, 0, end < 0 ? Infinity : input.pos + end))
    }
    if (term == regexLitClose) return context.withRegex(null)
    // The braces of a block of code in a regex, and of the blocks in it.
    // The tokens `{` and `}` have no term to go by.
    if (regex && !termModes.has(term)) {
      if (input.next == Ch.BraceOpen) context = context.withRegex(regex.withBraces(regex.braces + 1))
      else if (input.next == Ch.BraceClose && regex.braces > 0) context = context.withRegex(regex.withBraces(regex.braces - 1))
    }
    switch (term) {
      case quoteStart: {
        let opening = wordListOpening(input, 0) || readOpening(input)
        if (!opening) return context
        let quote = new Quote(context.quote, opening.open, opening.close, opening.count,
                              opening.interpolates, opening.escapes)
        return context.withQuote(Mode.Term, quote, withHeredocAt(context.heredocs, input, 0))
      }
      case quoteEnd:
        return context.withQuote(Mode.AfterTerm, context.quote && context.quote.parent)
    }
    // The whitespace token has no term to go by. It is the only token
    // that starts with a space. A line break in it leaves the heredocs
    // that found no terminator behind.
    if (!termModes.has(term) && isSpace(input.next)) {
      if (!context.heredocs.length) return context
      for (let pos = 0; isSpace(input.peek(pos)); pos++)
        if (input.peek(pos) == Ch.Newline) return context.withHeredocs(noHeredocs)
      return context
    }
    if (term == rawString) context = context.withHeredocs(withHeredocAt(context.heredocs, input, 0))
    // In the body of a regex, a line break is in the text of the regex,
    // which is no node. Like a line break between tokens, it leaves the
    // heredocs that found no terminator behind, as heredocsAfter takes
    // a line break between nodes to do.
    if (term == regexText && context.heredocs.length && hasNewline(input, 0, stack.pos - input.pos))
      context = context.withHeredocs(noHeredocs)
    // The input is at the start of the token, and the stack at its end.
    return context.withMode(modeAfter(term, input, 0, context.mode, stack.pos - input.pos))
  },
  // This takes neither the stack nor the input: @lezer/lr moves the input
  // to the start of the node before every reduce when it takes either
  // (it looks at the number of parameters), and that costs
  // a chunk of the document on each move (lezer issue 80). The shift of
  // the name's token has looked at how it is spelled.
  reduce(context, term) {
    if (term == Identifier) return context.mode == Mode.AfterTerm ? context : context.withMode(Mode.AfterName)
    return term == Interpolation ? context.withMode(termModes.get(term)!) : context
  },
  // A node that is reused leaves the quote and the regex of the context
  // as they are: the grammar pairs the delimiters that nest in a quote
  // (NestedDelimiters) and the braces of a block, so a node closes what
  // it opens.
  reuse(context, node, stack, input) {
    let inQuote = context.quote != null && inQuoteText(stack)
    context = context.withHeredocs(heredocsAfter(node, input, context.heredocs, inQuote))
    let mode = modeAfterNode(node.topNode, input, context.mode)
    return mode == null ? context : context.withMode(mode)
  },
  hash: context => context.hash
})

function context(stack: Stack): Context { return stack.context }

// Whether a token of `size` characters at the current position is where
// a term starts, as opposed to an infix operator.
function inTermPosition(input: InputStream, mode: Mode, size: number) {
  if (mode == Mode.Term || mode == Mode.AfterMulti) return true
  if (mode == Mode.AfterTerm) return false
  if (mode == Mode.AfterName || mode == Mode.AfterStar) return isSpace(input.peek(-1)) && !isSpace(input.peek(size))
  return atLineStart(input)
}

// ---- Comments and Pod ----

// #`( ... ), with any bracket pair. A repeated opening bracket, as in
// #`(( ... )), needs the same number of closing ones. Brackets of the
// same kind nest. An unclosed comment runs to the end of the input.
export const blockComment = new ExternalTokenizer(input => {
  let end = embeddedCommentEnd(input, 0)
  if (!end) return
  // A declarator comment with brackets, #|( ... ) and #=( ... ), is
  // still a declarator comment.
  let term = input.peek(1) == Ch.Backtick ? BlockComment : DocComment
  if (end < 0) skipToEnd(input)
  else input.advance(end)
  input.acceptToken(term)
})

// The offset after the embedded comment that starts at offset `at`.
// Zero when none starts there, and -1 when it is not closed.
//
// A declarator comment with brackets that is not closed is none: it is
// left to be a comment of one line, so that one that is being typed
// does not take the declarations after it.
function embeddedCommentEnd(input: InputStream, at: number) {
  let mark = input.peek(at + 1)
  if (input.peek(at) != Ch.Hash || mark != Ch.Backtick && mark != Ch.Pipe && mark != Ch.Equals) return 0
  let open = input.peek(at + 2), close = brackets[open]
  if (close == null) return 0
  let count = 1
  while (input.peek(at + 2 + count) == open) count++
  let end = rawEnd(input, at + 2 + count, {open, close, count, escapes: false})
  return end < 0 && mark != Ch.Backtick ? 0 : end
}

// The byte order mark counts, so that a directive after it, at the start
// of a file, is at the start of a line.
function isBlank(ch: number) { return ch == Ch.Space || ch == Ch.Tab || ch == Ch.Return || ch == 0xfeff }

// The offset of the first character at or after `pos` that is not a blank.
function blanksEnd(input: InputStream, pos: number) {
  while (isBlank(input.peek(pos))) pos++
  return pos
}

// How far a token looks over the whitespace after it, to see what
// follows. A token must not look far past its end: see the note on
// lookahead in AGENTS.md.
const maxGap = 20

// The offset of the first character at or after `pos` that is not a
// blank, or not whitespace when `lines` is set, going over at most
// maxGap characters.
function gapEnd(input: InputStream, pos: number, lines = false) {
  for (let end = pos + maxGap; pos < end && (lines ? isSpace : isBlank)(input.peek(pos));) pos++
  return pos
}

// Whether only blanks separate offset `pos` from the start of its line.
function atLineStart(input: InputStream, pos = 0) {
  for (let i = pos - 1;; i--) {
    let ch = input.peek(i)
    if (ch == Ch.Newline || ch < 0) return true
    if (!isBlank(ch)) return false
  }
}

// Whether only blanks separate offset `pos` from the end of its line.
function isLineEnd(input: InputStream, pos: number) {
  let ch = input.peek(blanksEnd(input, pos))
  return ch == Ch.Newline || ch < 0
}

function skipLine(input: InputStream) {
  while (input.next >= 0 && input.next != Ch.Newline) input.advance()
}

function skipToEnd(input: InputStream) {
  while (input.next >= 0) input.advance()
}

function skipBlanks(input: InputStream) {
  input.advance(blanksEnd(input, 0))
}

// Skips blanks, and tells whether the rest of the line starts with `text`.
function lineStartsWith(input: InputStream, text: string) {
  skipBlanks(input)
  return startsWith(input, 0, text)
}

// Whether the text from offset `pos` starts with `text`, as a whole name.
function startsWith(input: InputStream, pos: number, text: string) {
  for (let i = 0; i < text.length; i++) if (input.peek(pos + i) != text.charCodeAt(i)) return false
  return !continuesName(input, pos + text.length)
}

const podDirective = /^(begin|for|end|finish|head\d*|item\d*|para|code|input|output|defn|comment|table|pod|rakudoc|config|alias|nested|data|[A-Z]{2,})$/

const podCodeBlock = /^(code|input|output)$/

// The offset after the directive that starts at the current position,
// as in `=begin` or `=head1`, or -1 when there is none.
function podDirectiveEnd(input: InputStream) {
  if (input.next != Ch.Equals || !isAsciiLetter(input.peek(1)) || !atLineStart(input)) return -1
  let end = 1
  while (isAsciiLetter(input.peek(end)) || isDigit(input.peek(end))) end++
  let directive = word(input, 1, end)
  if (!podDirective.test(directive) || continuesName(input, end)) return -1
  // A semantic block such as =TITLE has to start in the first column.
  // An indented `=FOO + 1` continues an assignment.
  if (directive.charCodeAt(0) <= Ch.Z && input.peek(-1) >= 0 && input.peek(-1) != Ch.Newline) return -1
  return end
}

// The offset after the name that goes with a directive which ends at
// offset `end`: `=begin pod`, `=for comment`, `=end code`. The other
// directives have none.
function podNameEnd(input: InputStream, end: number) {
  if (!/^(begin|for|end)$/.test(word(input, 1, end))) return end
  let name = nameEnd(input, blanksEnd(input, end))
  return name < 0 ? end : name
}

// The block that the directive at the current position, which ends at
// offset `end`, starts.
//   =begin name ... =end name   delimited, can hold blocks of other names
//   =finish                     the rest of the file
//   =for name, =head1, ...      up to the next blank line
function readPodStart(input: InputStream, end: number) {
  let directive = word(input, 1, end)
  if (directive == "finish") return new PodBlock(PodKind.Finish, "", false)
  let nameStart = blanksEnd(input, end), name = word(input, nameStart, Math.max(nameStart, nameEnd(input, nameStart)))
  if (directive == "begin") return new PodBlock(PodKind.Delimited, name, podCodeBlock.test(name))
  return new PodBlock(PodKind.Paragraph, "", podCodeBlock.test(directive == "for" ? name : directive))
}

// Whether the current position is right after a `=head` directive,
// where the text of the heading starts.
function atHeadingText(input: InputStream) {
  let pos = -1
  while (isDigit(input.peek(pos))) pos--
  for (let i = 0; i < 5; i++) if (input.peek(pos - i) != "=head".charCodeAt(4 - i)) return false
  for (pos -= 5; isBlank(input.peek(pos)); pos--) {}
  return input.peek(pos) < 0 || input.peek(pos) == Ch.Newline
}

// Whether a formatting code starts at offset `pos`: B<, C<<, L«
function isFormattingCode(input: InputStream, pos: number) {
  let ch = input.peek(pos), after = input.peek(pos + 1), before = input.peek(pos - 1)
  return ch >= Ch.A && ch <= Ch.Z && (after == Ch.Less || after == Ch.GuillemetOpen) &&
    !isAsciiLetter(before) && !isDigit(before)
}

// The offset after the formatting code at the current position. When
// the code is not closed in its paragraph, this is the negated offset
// of the end of the text that was gone over to find that out.
function formattingCodeEnd(input: InputStream) {
  let open = input.peek(1), close = brackets[open], count = 1
  while (open == Ch.Less && input.peek(1 + count) == open) count++
  for (let pos = 1 + count, depth = 1;; pos++) {
    let ch = input.peek(pos)
    if (ch < 0) return -pos
    if (ch == Ch.Newline) {
      // A blank line or a directive ends the paragraph.
      let next = blanksEnd(input, pos + 1), after = input.peek(next)
      if (after < 0 || after == Ch.Newline || after == Ch.Equals && isAsciiLetter(input.peek(next + 1))) return -pos
    } else if (ch == close && repeats(input, pos, close, count)) {
      pos += count - 1
      if (--depth == 0) return pos + 1
    } else if (ch == open && count == 1) {
      // C<a < b> is not closed by the first `>` when another `<` came before it.
      depth++
    }
  }
}

const formattingTerms: {[letter: number]: number} = {66: PodStrong, 73: PodEmphasis, 67: PodCode, 76: PodLink}

// The pieces of a Pod block, which starts with a `=directive` at the
// start of a line. What it is, and with that where it ends, is kept in
// the context.
export const podToken = new ExternalTokenizer((input, stack) => {
  let {pod} = context(stack)
  if (!pod) {
    let end = podDirectiveEnd(input)
    if (end > 0) input.acceptToken(podStart, podNameEnd(input, end))
    return
  }
  let next = input.next
  if (next < 0) return input.acceptToken(podEnd)
  if (next == Ch.Newline && pod.kind == PodKind.Paragraph) {
    // Ends before a blank line or another directive.
    let pos = blanksEnd(input, 1), ch = input.peek(pos)
    if (ch == Ch.Newline || ch < 0 || ch == Ch.Equals && isAsciiLetter(input.peek(pos + 1)))
      return input.acceptToken(podEnd)
  }
  let directive = pod.kind == PodKind.Delimited ? podDirectiveEnd(input) : -1
  if (directive > 0) {
    if (directive == 4 && startsWith(input, 1, "end") && startsWith(input, blanksEnd(input, 4), pod.name)) {
      skipLine(input)
      return input.acceptToken(podEndDirective)
    }
    return input.acceptToken(PodDirective, podNameEnd(input, directive))
  }
  if (atHeadingText(input) && !isLineEnd(input, 0)) {
    skipLine(input)
    return input.acceptToken(PodHeading)
  }
  if (!pod.code && isFormattingCode(input, 0)) {
    let end = formattingCodeEnd(input)
    if (end > 0) return input.acceptToken(formattingTerms[next] || PodFormat, end)
    // What looked like a code is text. The text that was gone over is
    // made one token, so that no token has looked beyond its own end.
    // A token that does keeps the tokens before it from being reused.
    return input.acceptToken(podText, -end)
  }
  // Text, up to where one of the above may apply.
  for (;;) {
    input.advance()
    let ch = input.next
    if (ch < 0 || ch == Ch.Newline || !pod.code && isFormattingCode(input, 0)) break
    // A directive can only follow the blanks at the start of a line.
    if (ch == Ch.Equals && atLineStart(input)) break
  }
  input.acceptToken(podText)
})

// ---- Quotes ----

interface Opening {
  // The delimiters, and how many times they are repeated: 2 for q<<...>>.
  open: number, close: number, count: number
  // The offset of the first character after the opening delimiter.
  start: number
  kind: "raw" | "interpolating" | "regex" | "substitution" | "transliteration"
  // What it interpolates, as Interpolate bits. Zero for the "raw" kind.
  interpolates: number
  // Whether a backslash escapes the next character.
  escapes: boolean
  // Whether the adverbs make it a heredoc: q:to/END/
  heredoc?: boolean
}

const quoteWords: {[name: string]: Opening["kind"]} = {
  q: "raw", Q: "raw", qw: "raw", qww: "raw", qx: "raw", Qw: "raw", Qww: "raw", Qx: "raw",
  qq: "interpolating", qqw: "interpolating", qqww: "interpolating", qqx: "interpolating",
  rx: "regex", m: "regex", ms: "regex",
  s: "substitution", ss: "substitution", S: "substitution",
  // Like a substitution, but its first part is not a regex.
  tr: "transliteration", TR: "transliteration"
}

// The kinds of interpolation that the adverbs of a quote switch.
const interpolationAdverbs = new Map<string, number>([
  ["c", Interpolate.Closure], ["closure", Interpolate.Closure],
  ["s", Interpolate.Scalar], ["scalar", Interpolate.Scalar],
  ["a", Interpolate.Array], ["array", Interpolate.Array],
  ["h", Interpolate.Hash], ["hash", Interpolate.Hash],
  ["f", Interpolate.Function], ["function", Interpolate.Function],
  ["b", Interpolate.Backslash], ["backslash", Interpolate.Backslash],
  ["qq", Interpolate.All], ["double", Interpolate.All]
])

// The opening of a word list that interpolates, at offset `at`: << or «
function wordListOpening(input: InputStream, at: number): Opening | null {
  let open = input.peek(at), count = open == Ch.Less ? 2 : 1
  if (open != Ch.GuillemetOpen && !(open == Ch.Less && input.peek(at + 1) == Ch.Less)) return null
  return {open, close: brackets[open], count, start: at + count, kind: "interpolating",
          interpolates: Interpolate.All, escapes: true}
}

// The opening of a quote that starts with a quote character at offset `at`.
function quoteCharOpening(open: number, close: number, at: number, interpolates: number, escapes = true): Opening {
  return {open, close, count: 1, start: at + 1, kind: interpolates ? "interpolating" : "raw", interpolates, escapes}
}

// The delimiters, other than brackets, that are accepted after a quote word.
function isQuoteDelimiter(ch: number) {
  return ch == Ch.Slash || ch == Ch.Bang || ch == Ch.Pipe || ch == Ch.Tilde || ch == Ch.Caret ||
    ch == Ch.Percent || ch == Ch.At || ch == Ch.DoubleQuote || ch == Ch.Apostrophe || ch == Ch.Backtick ||
    // A symbol outside of ASCII: Q♥a♥
    ch > 0xa0 && ch != 0xd7 && ch != 0xf7 && !isIdentifierStart(ch) && !isSpace(ch) && ch < 0xd800
}

// Reads the start of a quote at offset `at`: a quote character, or a
// quote word (q, qq, m, s, ...) with its adverbs and its delimiter.
// The offsets in the result count from the current position.
function readOpening(input: InputStream, at = 0): Opening | null {
  let next = input.peek(at)
  if (next == Ch.DoubleQuote) return quoteCharOpening(next, next, at, Interpolate.All)
  if (next == Ch.Apostrophe) return quoteCharOpening(next, next, at, 0)
  if (next == 0x201c /* “ */) return quoteCharOpening(next, 0x201d, at, Interpolate.All)
  if (next == 0x2018 /* ‘ */) return quoteCharOpening(next, 0x2019, at, 0)
  if (next == 0x201e /* „ */) return quoteCharOpening(next, 0x201d, at, Interpolate.All)
  if (next == 0x201d /* ” */) return quoteCharOpening(next, next, at, Interpolate.All)
  if (next == 0x201a /* ‚ */) return quoteCharOpening(next, 0x2019, at, 0)
  if (next == 0x300c /* 「 */) return quoteCharOpening(next, 0x300d, at, 0, false)
  if (next == 0xff62 /* ｢ */) return quoteCharOpening(next, 0xff63, at, 0, false)
  if (!isAsciiLetter(next)) return null

  let pos = at + 1
  while (isAsciiLetter(input.peek(pos))) pos++
  if (pos - at > 4) return null
  let name = word(input, at, pos), kind = quoteWords[name]
  if (!kind) return null

  // Adverbs: :w, :to, :g, :x(2). Those of a regex mean other things
  // than those of a quote: m:s/a b/
  let adverbs = false, heredoc = false, isQuote = kind == "raw" || kind == "interpolating"
  let interpolates = kind == "interpolating" ? Interpolate.All : 0
  // Whether a backslash escapes the delimiter, apart from the escapes
  // of :b. That comes with q and its :q adverb: Q and qq:!b have none.
  let escapes = isQuote ? kind == "raw" && next == Ch.q : true
  // The adverbs of a quote can follow blanks on the same line: Q :q [a]
  if (isQuote && isBlank(input.peek(pos))) {
    let adverb = gapEnd(input, pos)
    if (input.peek(adverb) == Ch.Colon) pos = adverb
  }
  for (;;) {
    if (input.peek(pos) != Ch.Colon) break
    // An adverb can start with its count: m:2nd/a/, s:3x/a/b/
    let letter = pos + 1
    while (isDigit(input.peek(letter))) letter++
    if (!isAsciiLetter(input.peek(letter)) && !(letter == pos + 1 && input.peek(letter) == Ch.Bang)) break
    adverbs = true
    let negated = input.peek(pos + 1) == Ch.Bang, adverbStart = pos + (negated ? 2 : 1)
    pos = letter + 1
    while (isAsciiLetter(input.peek(pos)) || isDigit(input.peek(pos))) pos++
    let adverb = word(input, adverbStart, pos)
    // An argument that is False or 0 switches the adverb off: q:c(False)
    if (input.peek(pos) == Ch.ParenOpen) {
      let argStart = pos + 1
      while (input.peek(pos) != Ch.ParenClose) {
        if (input.peek(pos) < 0 || input.peek(pos) == Ch.Newline) return null
        pos++
      }
      if (/^\s*(False|0)\s*$/.test(word(input, argStart, pos))) negated = true
      pos++
    }
    if (isQuote) {
      let bits = interpolationAdverbs.get(adverb)
      if (bits != null) interpolates = negated ? interpolates & ~bits : interpolates | bits
      else if (!negated && (adverb == "q" || adverb == "single")) escapes = true
      else if (!negated && (adverb == "to" || adverb == "heredoc")) heredoc = true
    }
  }
  if (!adverbs && continuesName(input, pos)) return null

  // The delimiter follows directly, or, for q, qq and Q, after blanks
  // on the same line: q {...}. Not for m, s and the others: `s { ... }`
  // and `m ($x)` are more often calls of a routine of one's own.
  if (isQuote && isBlank(input.peek(pos))) {
    let bracket = gapEnd(input, pos)
    if (brackets[input.peek(bracket)] != null && input.peek(bracket) != Ch.ParenOpen) pos = bracket
  }
  let open = input.peek(pos), close = brackets[open]
  if (close == null) {
    if (!isQuoteDelimiter(open)) return null
    close = open
  }
  // q(...) is a call.
  if (open == Ch.ParenOpen && !adverbs) return null
  let count = 1
  if (close != open) while (input.peek(pos + count) == open) count++
  if (isQuote) kind = interpolates ? "interpolating" : "raw"
  if (interpolates & Interpolate.Backslash) escapes = true
  return {open, close, count, start: pos + count, kind, interpolates, escapes, heredoc}
}

// The offset after the delimiter that closes a quote whose content
// starts at `pos`, or -1 when it is not closed.
function rawEnd(input: InputStream, pos: number, opening: Pick<Opening, "open" | "close" | "count" | "escapes">) {
  let {open, close, count} = opening, other = otherClose(open)
  for (let depth = 1;;) {
    let ch = input.peek(pos)
    if (ch < 0) return -1
    if (ch == Ch.Backslash && opening.escapes) pos += 2
    else if (ch == close && repeats(input, pos, close, count) || ch == other) {
      pos += count
      if (--depth == 0) return pos
    } else if (ch == open && repeats(input, pos, open, count)) {
      pos += count
      depth++
    } else pos++
  }
}

// The character that closes a quote in a regex that opens with `ch`,
// or 0 when `ch` opens none: 'a', "a", ‘a’, ‚a’, “a”, „a”, ｢a｣
function quoteClose(ch: number) {
  return ch == Ch.Apostrophe || ch == Ch.DoubleQuote ? ch : ch == 0x2018 || ch == 0x201a ? 0x2019 :
    ch == 0x201c || ch == 0x201e ? 0x201d : ch == 0xff62 ? 0xff63 : 0
}

// A low quote is also closed by the quote that points the other way:
// ‚a‘, „a“. This is that quote for the given opening one, or -1.
function otherClose(open: number) { return open == 0x201a ? 0x2018 : open == 0x201e ? 0x201c : -1 }

// The offset after a quoted string that starts at `pos`, or -1.
function quotedEnd(input: InputStream, pos: number) {
  let open = input.peek(pos), close = quoteClose(open), other = otherClose(open)
  for (pos++;;) {
    let ch = input.peek(pos)
    if (ch < 0 || ch == Ch.Newline) return -1
    // Nothing is escaped in ｢...｣.
    if (ch == Ch.Backslash && open != 0xff62) pos += 2
    else if (ch == close || ch == other) return pos + 1
    else pos++
  }
}

// The offset after the names and the arguments of the assertion that
// starts with the `<` at `pos`, or 0 when no name starts it. The
// arguments are code, in which the delimiter of the regex does not end
// it: <name(1/2)>, <:name(/x/)>, <name: /a<b>+/ >. A name takes in an
// apostrophe before a letter, which starts no quote: <it's>
function assertionArgumentsEnd(input: InputStream, pos: number) {
  // An assertion can add up several names: <+:Lu +:name(/SMALL/)>
  for (let at = pos + 1, names = 0;;) {
    while (isAssertionMark(input.peek(at)) || isBlank(input.peek(at))) at++
    let end = nameEnd(input, at)
    if (end < 0) return names
    // With parentheses, up to the one that closes them. After a colon
    // and a space, up to the `>` that closes the assertion.
    let open = input.peek(end)
    if (open == Ch.ParenOpen) return balancedEnd(input, end + 1, Ch.ParenOpen, Ch.ParenClose)
    if (open == Ch.Colon && isBlank(input.peek(end + 1))) return balancedEnd(input, end + 1, Ch.Less, Ch.Greater)
    at = names = end
    // The name of an alias is followed by the assertion it names: <foo=it's>
    if (input.peek(at) == Ch.Equals) at++
    else if (!isAssertionMark(input.peek(at)) && !isBlank(input.peek(at))) return names
  }
}

// The characters that come before the name in an assertion: <.ws>, <?before>, <+alpha>
function isAssertionMark(ch: number) {
  return ch == Ch.Dot || ch == Ch.Question || ch == Ch.Bang || ch == Ch.Colon || ch == Ch.Amp || ch == Ch.Plus ||
    ch == Ch.Hyphen
}

// The offset after the names and the code that the `<` or `:` at `pos`
// in a regex starts, or 0 when it starts neither.
function regexCodeEnd(input: InputStream, pos: number) {
  return input.peek(pos) == Ch.Less ? assertionArgumentsEnd(input, pos) : regexDeclarationEnd(input, pos)
}

// The offset after the declaration that starts with the `:` at `pos`
// in a regex, or 0 when none does: `:my $c = $/;`. It is code up to
// its `;`, in which the delimiter of the regex does not end it.
function regexDeclarationEnd(input: InputStream, pos: number) {
  let end = nameEnd(input, pos + 1)
  if (end < 0 || end - pos > 9 || !isBlank(input.peek(end)) ||
      !/^(my|our|state|constant|temp|let)$/.test(word(input, pos + 1, end))) return 0
  for (;;) {
    let ch = input.peek(end)
    if (ch < 0 || ch == Ch.Newline) return 0
    if (ch == Ch.Semicolon) return end + 1
    let quoted = quoteClose(ch) ? quotedEnd(input, end) : isIdentifierStart(ch) ? nameEnd(input, end) : -1
    end = quoted > 0 ? quoted : end + 1
  }
}

// The offset after the `close` that matches an `open` before `pos`, or
// 0 when there is none on the line. Quotes are gone over, and so are
// names, which take in an apostrophe before a letter: don't
function balancedEnd(input: InputStream, pos: number, open: number, close: number) {
  for (let depth = 1;;) {
    let ch = input.peek(pos)
    if (ch < 0 || ch == Ch.Newline) return 0
    if (ch == Ch.Backslash) pos += 2
    else if (isIdentifierStart(ch)) pos = nameEnd(input, pos)
    else if (quoteClose(ch)) {
      let quoted = quotedEnd(input, pos)
      pos = quoted < 0 ? pos + 1 : quoted
    } else {
      pos++
      if (ch == open) depth++
      else if (ch == close && --depth == 0) return pos
    }
  }
}

// The offset of the delimiter that closes a regex whose content starts
// at `pos`, or -1. Delimiters do not count inside quotes, character
// classes, comments and code blocks. `code` is set for the inside of a
// code block, where a `<` is an operator, and a name takes in an
// apostrophe before a letter, which starts no quote there: don't()
function regexEnd(input: InputStream,
                  {start: pos, open, close, count}: Pick<Opening, "start" | "open" | "close" | "count">,
                  code = false): number {
  for (let depth = 1, codeEnd;;) {
    let ch = input.peek(pos)
    if (ch < 0) return -1
    if (ch == Ch.Backslash) {
      pos += 2
    } else if (ch == close && repeats(input, pos, close, count)) {
      if (--depth == 0) return pos
      pos += count
    } else if (ch == open && repeats(input, pos, open, count)) {
      // In a regex in braces, a brace opens a block of code, as it
      // does in other regexes (below): m{ a { don't() } }. When the
      // block is not closed, neither is the regex.
      if (!code && open == Ch.BraceOpen && count == 1) {
        let end = regexEnd(input, {start: pos + 1, open, close, count}, true)
        if (end < 0) return -1
        pos = end + 1
      } else {
        pos += count
        depth++
      }
    } else if (code && isIdentifierStart(ch)) {
      pos = nameEnd(input, pos)
    } else if (quoteClose(ch)) {
      let end = quotedEnd(input, pos)
      pos = end < 0 ? pos + 1 : end
    } else if (!code && ch == Ch.Less && isBlank(input.peek(pos + 1))) {
      // A list of words, in which quotes are text: < a ' b >
      let end = pos + 2
      while (input.peek(end) != Ch.Greater && input.peek(end) != Ch.Newline && input.peek(end) >= 0) end++
      pos = input.peek(end) == Ch.Greater ? end + 1 : pos + 1
    } else if (!code && (ch == Ch.Less || ch == Ch.Colon) && (codeEnd = regexCodeEnd(input, pos)) > 0) {
      pos = codeEnd
    } else if (!code && (ch == Ch.Dollar || ch == Ch.At) && input.peek(pos + 1) == Ch.ParenOpen) {
      // Code that is interpolated: $( rx/ a / )
      let end = balancedEnd(input, pos + 2, Ch.ParenOpen, Ch.ParenClose)
      pos = end > 0 ? end : pos + 1
    } else if (ch == Ch.Less && (input.peek(pos + 1) == Ch.BracketOpen ||
               (input.peek(pos + 1) == Ch.Hyphen || input.peek(pos + 1) == Ch.Plus) && input.peek(pos + 2) == Ch.BracketOpen)) {
      // <[...]>, <-[...]>, and combinations: <+[a..z]-[aeiou]>
      for (pos++;;) {
        while (input.peek(pos) != Ch.BracketOpen) {
          if (input.peek(pos) < 0) return -1
          pos++
        }
        for (pos++; input.peek(pos) != Ch.BracketClose; pos++) {
          if (input.peek(pos) < 0) return -1
          if (input.peek(pos) == Ch.Backslash) pos++
        }
        let more = pos + 1
        while (input.peek(more) == Ch.Space) more++
        if (input.peek(more) != Ch.Plus && input.peek(more) != Ch.Hyphen) break
        do more++; while (input.peek(more) == Ch.Space)
        if (input.peek(more) != Ch.BracketOpen) break
        pos = more
      }
      // The bracket that closes the class is not one of the regex: rx[ <[a]> ]
      pos++
      // A name that is added to the class, as in <[a]+it's>, takes in an
      // apostrophe before a letter, as assertionEnd reads it.
      let name = pos
      while (input.peek(name) == Ch.Space) name++
      if (input.peek(name) == Ch.Plus || input.peek(name) == Ch.Hyphen) {
        do name++; while (input.peek(name) == Ch.Space)
        let end = nameEnd(input, name)
        if (end > 0) pos = end
      }
    } else if (ch == Ch.Hash) {
      // An embedded comment, or one that runs to the end of the line.
      let end = embeddedCommentEnd(input, pos)
      if (end > 0) pos = end
      else while (input.peek(pos) >= 0 && input.peek(pos) != Ch.Newline) pos++
    } else if (ch == Ch.BraceOpen && close != Ch.BraceClose) {
      let end = regexEnd(input, {start: pos + 1, open: Ch.BraceOpen, close: Ch.BraceClose, count: 1}, true)
      pos = end < 0 ? pos + 1 : end + 1
    } else {
      pos++
    }
  }
}

// The offset after the `/` that closes the replacement of s/a/b/, which
// starts at `pos`, or -1. A `$/` in it does not close it, when a `/`
// follows on the same line: in s/a/$/, the `$` is text.
function replacementEnd(input: InputStream, pos: number) {
  for (let match = false;;) {
    let ch = input.peek(pos)
    if (ch < 0 || match && ch == Ch.Newline) return -1
    if (ch == Ch.Slash) return pos + 1
    if (ch == Ch.Dollar && input.peek(pos + 1) == Ch.Slash) match = true
    pos += match && ch == Ch.Dollar || ch == Ch.Backslash ? 2 : 1
  }
}

// The offset after a regex or substitution, given its opening, or -1.
function regexTokenEnd(input: InputStream, opening: Opening) {
  let end = regexEnd(input, opening)
  if (end < 0) return -1
  end += opening.count
  // s/a/b/ has a second part. s{a} = 'b' does not.
  if (opening.kind != "regex" && opening.open == opening.close) {
    // A `$/` in the replacement is the match variable, not a `$` before
    // the closing delimiter: s/(a)/[$/]/. Unless nothing closes it then.
    let withMatch = opening.close == Ch.Slash ? replacementEnd(input, end) : -1
    end = withMatch < 0 ? rawEnd(input, end, opening) : withMatch
  }
  return end
}

// The opening of a bare regex: /a/
const slashOpening: Opening = {open: Ch.Slash, close: Ch.Slash, count: 1, start: 1, kind: "regex",
                               interpolates: 0, escapes: true}

// The opening of the regex literal at the current position. The token
// that makes a literal one token, and the parse of its inside, both
// find its closing delimiter from this, so that they agree.
function regexOpening(input: InputStream) {
  if (input.next == Ch.Slash) return slashOpening
  let opening = readOpening(input)
  return opening && (opening.kind == "regex" || opening.kind == "substitution") ? opening : null
}

// The offset after a word list that opens at the current position, or
// -1. A list that spans lines has to hold plain words, so that a stray
// `<` does not swallow the code up to some later `>`. `strict` is for
// a subscript, which has to be on one line, and cannot hold what
// would make it a comparison: `$a<5 && $b>3`.
//
// A list with double angles is rarely a stray operator, and may hold
// code over a few lines. Not over more: one that is being typed would
// swallow the code up to some later `>>`.
function wordListEnd(input: InputStream, strict: boolean) {
  let open = input.next, close = open == Ch.GuillemetOpen ? Ch.GuillemetClose : Ch.Greater
  let count = open == Ch.Less && input.peek(1) == Ch.Less ? 2 : 1
  let codeLines = open == Ch.GuillemetOpen || count == 2 ? maxCodeWordListLines : 1
  for (let pos = count, lines = 1, code = false;; pos++) {
    let ch = input.peek(pos)
    if (ch == close && repeats(input, pos, close, count)) return pos + count
    if (ch < 0) return -1
    // A backslash keeps the delimiter after it from closing the list: <a \> b>
    // Not in a subscript, which cannot hold what follows it: $a<\$b>
    if (ch == Ch.Backslash && !strict && input.peek(pos + 1) >= 0 && input.peek(pos + 1) != Ch.Newline) pos++
    else if (ch == Ch.Newline) lines++
    else if (ch == Ch.Semicolon || ch == Ch.BraceOpen || ch == Ch.BraceClose ||
             ch == Ch.ParenOpen || ch == Ch.ParenClose) code = true
    if (lines > 1 && (code && lines > codeLines || strict)) return -1
    if (strict && (code || ch == Ch.Dollar || ch == Ch.At || ch == Ch.Percent || ch == Ch.Amp ||
                   ch == Ch.Pipe || ch == Ch.Equals || ch == Ch.Comma || ch == Ch.Question ||
                   ch == Ch.Bang || ch == Ch.DoubleQuote || ch == Ch.Less)) return -1
  }
}

// How many lines a <<...>> list that holds code may span.
const maxCodeWordListLines = 10

// How long a <<...>> subscript can be. Whether it is closed is found
// out from its start, and a token must not look far past its end.
const maxDoubleSubscript = 24

// Whether a character can start or end the content of a <<...>>
// subscript: part of a word, a variable or a quote. An operator
// character cannot, which tells the hyper operators apart: @a<<+>>@b,
// @a«R-»@b
function isSubscriptEdge(ch: number) {
  return isIdentifierStart(ch) || isDigit(ch) || ch == Ch.Apostrophe || ch == Ch.DoubleQuote
}

// The offset after the <<...>> subscript at the current position, with
// the given opening, or -1. It is short, on one line, and holds no
// punctuation of statements.
function doubleSubscriptEnd(input: InputStream, {start, close, count}: Opening) {
  let first = input.peek(start)
  if (!isSubscriptEdge(first) && first != Ch.Dollar && first != Ch.At && first != Ch.Percent && first != Ch.Amp) return -1
  for (let pos = start; pos < maxDoubleSubscript; pos++) {
    let ch = input.peek(pos)
    if (ch == close && repeats(input, pos, close, count)) return isSubscriptEdge(input.peek(pos - 1)) ? pos + count : -1
    if (ch < 0 || ch == Ch.Newline || ch == Ch.Semicolon || ch == Ch.BraceOpen || ch == Ch.BraceClose ||
        ch == Ch.ParenOpen || ch == Ch.ParenClose) return -1
  }
  return -1
}

// Whether every `{` between two offsets has its `}` there, and the
// other way around.
function hasBalancedBraces(input: InputStream, from: number, to: number) {
  let depth = 0
  for (let pos = from; pos < to; pos++) {
    let ch = input.peek(pos)
    if (ch == Ch.BraceOpen) depth++
    else if (ch == Ch.BraceClose && --depth < 0) return false
  }
  return depth == 0
}

// A `<` subscript right after a term: %h<key>
function subscriptEnd(input: InputStream) {
  if (input.next != Ch.Less || isSpace(input.peek(-1)) || input.peek(1) == Ch.Less) return -1
  return wordListEnd(input, true)
}

// The keywords that are routines or prefix operators, and can be called
// with parentheses. `if(1)` and `my($x)` are not calls of this kind.
const callableKeywords = /^(take|return|emit|next|last|redo|proceed|succeed|so|not)$/

// The words that declare what follows `multi`, `proto` or `only`.
const declarators = /^(sub|method|submethod|token|rule|regex)$/

// The words that start a declaration node of the grammar.
const allDeclarators = /^(class|role|grammar|module|package|sub|method|submethod|token|rule|regex|enum|subset|constant)$/

// Whether a declarator starts with the given word, as `su` starts `sub`.
function startsDeclarator(name: string) {
  return ["sub", "method", "submethod", "token", "rule", "regex"].some(declarator => declarator.startsWith(name))
}

// What stands between the parentheses of a set operator.
const setOperators = /^(<=?|>=?|<\+|>\+|==|[|&\-^+.]|elem|cont)$/

const operatorCategory =/^(infix|prefix|postfix|circumfix|postcircumfix|term)$/

// The infixes that are words and are not keywords of the grammar. They
// are operators only where one is expected.
const wordOperators = /^(x|xx|min|max|minmax|ff|fff|before|after|unicmp|coll|Z|X)$/

// The infixes that are words, which the Z, X and R meta operators can
// take: Zmin, Xeq, Rcmp
const metaWordOperators = /^(x|xx|min|max|minmax|eq|ne|lt|gt|le|ge|eqv|cmp|leg|unicmp|coll|before|after|div|mod|gcd|lcm|ff|fff)$/

// Whether the word from 0 to `end` is an infix: x, before, Zmin, Rcmp
function isWordOperator(input: InputStream, end: number) {
  if (end > 7) return false
  let name = word(input, 0, end), first = name.charCodeAt(0)
  return wordOperators.test(name) ||
    (first == Ch.Z || first == Ch.X || first == Ch.R) && metaWordOperators.test(name.slice(1))
}

// Whether an infix is expected: after a term, or after a block on the
// same line, which is a subscript or a term itself: %h{$k} x 3,
// { rand } xx 3. A line break after a block ends the statement.
function infixExpected(input: InputStream, mode: Mode) {
  return mode == Mode.AfterTerm || mode == Mode.AfterBlock && !atLineStart(input)
}

// The length of the operator at the start of a run of operator
// characters that a term follows in the same run: the `=` of
// `@a=<a b>`, the `!` of `!/x/`, the `~~` of `$s ~~/x/`. Zero when the
// run is one operator, which the grammar's Operator token reads. What
// follows is not looked at: whether it is a term is for the tokenizers
// to find out from where it starts, as they do after a space.
//
// After a term, the run starts with an infix, and a term follows it.
// In term position, it starts with prefixes, and a term follows them.
// Not split are:
// - the hyper operators: >>+<<, »+«, <<+>>, «+», >>/<<
// - a run that starts with `<`, which no term follows: <=, <==, </
// - `//` and `//=`
// - the infixes +<, ~< and !< (left shifts and not-less-than), and the
//   assignments made of them, after a term: in `$a +<b>`, Raku reads
//   the infix too. In term position, a space or `=` after them tells
//   that a sigilless name was a term: `first +< 64`
// - a prefix with double angles, which make it a hyper: -<<@a, -«@a,
//   also after an infix: $a=-<<@b. After a term, double angles are a
//   word list only right after an infix of one character or one that
//   ends in `=`: @a=«a b», $a==<<a b>>
// - a `<` that no word follows, after a whatever star or a postfix
//   `++` or `--`: in `*<5 and $x > 1`, the `<` compares. One that a
//   word follows starts a subscript: *<key>
// - a run that starts with `\`, as in the triangular reductions [\<]
//   and [\/]
// - an `=` and double angles that close a hyper operator in brackets:
//   @a >>[&f]=<< @b, @a »[+]=« @b (see closesHyperInfix)
function operatorHeadEnd(input: InputStream, termPosition: boolean) {
  let first = input.next
  if (first == Ch.Equals && !termPosition) {
    let hyper = closesHyperInfix(input)
    if (hyper > 0) return hyper
  }
  if (first == Ch.Less || first == Ch.GuillemetOpen || first == Ch.GuillemetClose || first == Ch.Backslash ||
      first == Ch.Greater && input.peek(1) == first) return 0
  for (let pos = 1;; pos++) {
    let ch = input.peek(pos), before = input.peek(pos - 1)
    if (!isOperatorRunChar(ch)) return 0
    // Double angles, which are a word list right after an infix, and
    // otherwise a hyper prefix.
    let double = ch == Ch.GuillemetOpen || ch == Ch.Less && input.peek(pos + 1) == Ch.Less
    if (double) {
      if (!termPosition && (pos == 1 || before == Ch.Equals)) return pos
      if (ch == Ch.Less) pos++
    } else if (ch == Ch.Slash) {
      if (before != Ch.Slash) return pos
    } else if (ch == Ch.Less) {
      let after = input.peek(pos + 1)
      let infix = pos == 1 && (first == Ch.Plus || first == Ch.Tilde || first == Ch.Bang) &&
        (!termPosition || after == Ch.Equals || isSpace(after))
      let afterTerm = (pos == 1 && first == Ch.Star || pos == 2 && (first == Ch.Plus || first == Ch.Hyphen) && before == first) &&
        !isIdentifierStart(after)
      if (!infix && !afterTerm) return pos
    }
  }
}

// How far back closesHyperInfix looks for the opening bracket and the
// `>>` before it. It stays within the margin of 25 characters that
// Lezer leaves before reusing a node after an edit, so that an edit
// there reads the run again.
const maxHyperInfixBack = 22

// Whether the run of `=` and double angles at the current position
// closes a hyper operator that holds an infix in brackets or
// parentheses, as in @a >>[&f]=<< @b and @a »(|)=« @b. The `=` makes
// the infix an assignment, and the angles close the hyper. Right after
// a subscript, the same characters are an assignment of a word list:
// @a[1]=<<a b>>. What tells them apart is the `>>` or `»` before the
// opening bracket, that the bracket does not start with a digit or a
// `$` or `@` sigil, which start an index, and that no word follows the
// angles: in @a>>[0]=<< a b >> and @a>>[$i]=<<a b>>, a hyper subscript
// is assigned a word list. Returns the length of the `=` and the angles,
// or 0, so that a prefix right after them is a token of its own:
// @a >>[+]=<<-@b
function closesHyperInfix(input: InputStream) {
  let angles = input.peek(1) == Ch.GuillemetOpen ? 1 : input.peek(1) == Ch.Less && input.peek(2) == Ch.Less ? 2 : 0
  let after = input.peek(1 + angles)
  if (!angles || isIdentifierStart(after) || isDigit(after)) return 0
  let close = input.peek(-1)
  if (close != Ch.BracketClose && close != Ch.ParenClose) return 0
  let open = close == Ch.BracketClose ? Ch.BracketOpen : Ch.ParenOpen
  for (let pos = -2, depth = 0; pos > -maxHyperInfixBack; pos--) {
    let ch = input.peek(pos)
    if (ch < 0 || ch == Ch.Newline) return 0
    if (ch == close) depth++
    else if (ch == open && depth-- == 0) {
      let inside = input.peek(pos + 1)
      if (isDigit(inside) || inside == Ch.Dollar || inside == Ch.At) return 0
      let hyper = input.peek(pos - 1) == Ch.GuillemetClose ||
        input.peek(pos - 1) == Ch.Greater && input.peek(pos - 2) == Ch.Greater
      return hyper ? 1 + angles : 0
    }
  }
  return 0
}

// The number of angles of a hyper operator at offset `pos`: 1 for « and
// », 2 for << and >>, 0 for none.
function hyperAngles(input: InputStream, pos: number) {
  let ch = input.peek(pos)
  if (ch == Ch.GuillemetOpen || ch == Ch.GuillemetClose) return 1
  return (ch == Ch.Less || ch == Ch.Greater) && input.peek(pos + 1) == ch ? 2 : 0
}

// The offset after the hyper comma at offset `at`, as in @a »,« @b,
// @a <<,>> @b and @a Z»,« @b, or 0. The comma is not an operator
// character, so the grammar's Operator token would end before it, and
// the angles after it would open a word list in term position. One that
// starts with `«` or `<<` is only looked for after a term: `«a b»,«c d»`
// are two word lists, whose `»` is part of a token of its own.
function hyperCommaEnd(input: InputStream, at = 0) {
  let open = hyperAngles(input, at)
  if (!open || input.peek(at + open) != Ch.Comma) return 0
  let close = hyperAngles(input, at + open + 1)
  return close ? at + open + 1 + close : 0
}

function operatorHead(input: InputStream, mode: Mode) {
  // A run that starts with » or >> starts no term.
  let comma = hyperCommaEnd(input)
  if (comma > 0) return input.acceptToken(wordOperator, comma)
  let end = operatorHeadEnd(input, inTermPosition(input, mode, 1))
  if (end > 0) input.acceptToken(wordOperator, end)
}

// The offset after the named capture at the current position, as in
// $<name> and @<name>, or -1. Only a short name is looked for, so that
// a `$<` that is not closed does not look far: one of more than 20
// characters is a sigil and a subscript.
function namedCaptureEnd(input: InputStream) {
  let next = input.next
  if (next != Ch.Dollar && next != Ch.At || input.peek(1) != Ch.Less || !isIdentifierStart(input.peek(2))) return -1
  for (let pos = 3; pos <= 22; pos++)
    if (!continuesName(input, pos)) return input.peek(pos) == Ch.Greater ? pos + 1 : -1
  return -1
}

// The tokens that depend on whether a term or an operator is expected.
export const termToken = new ExternalTokenizer((input, stack) => {
  // Also in a string, where it is interpolated.
  let capture = namedCaptureEnd(input)
  if (capture > 0 && stack.canShift(namedCapture)) return input.acceptToken(namedCapture, capture)
  if (!stack.canShift(regexLiteral)) {
    // At the start of the parse of the inside of a word list that
    // interpolates, its opening delimiter.
    let opening = context(stack) == startContext && stack.canShift(quoteStart) ? wordListOpening(input, 0) : null
    if (opening) input.acceptToken(quoteStart, opening.start)
    return
  }
  let next = input.next, {mode} = context(stack)

  // The set operators that are written in parentheses: $a (<=) $b, $x (elem) $s
  // Not right after the term, where the parentheses hold arguments: $f(elem)
  if (next == Ch.ParenOpen && isSpace(input.peek(-1)) && infixExpected(input, mode)) {
    let end = 1
    while (end < 6 && input.peek(end) != Ch.ParenClose && input.peek(end) >= 0) end++
    if (input.peek(end) == Ch.ParenClose && setOperators.test(word(input, 1, end)))
      input.acceptToken(wordOperator, end + 1)
    return
  }

  if (isIdentifierStart(next)) {
    // The Z, X and R meta operators: Z+, X~, R-, Z=>, Z»,«
    let meta = (next == Ch.Z || next == Ch.X || next == Ch.R) && infixExpected(input, mode)
    let metaComma = meta ? hyperCommaEnd(input, 1) : 0
    if (metaComma > 0) return input.acceptToken(wordOperator, metaComma)
    if (meta && isOperatorChar(input.peek(1)) && !continuesName(input, 1)) {
      let pos = 2
      while (isOperatorChar(input.peek(pos))) pos++
      return input.acceptToken(wordOperator, pos)
    }
    // A word before `=>` is a key, whatever it spells. A word after a
    // backslash is a sigilless name, and so is a declarator that a
    // method is called on: sub f(\class) { class.say }
    // A capitalized one is left to be a TypeName, as it is where it is used.
    let end = nameEnd(input, 0), after = gapEnd(input, end), lower = next < Ch.A || next > Ch.Z
    if (input.peek(after) == Ch.Equals && input.peek(after + 1) == Ch.Greater || lower && input.peek(-1) == Ch.Backslash ||
        input.peek(end) == Ch.Dot && end <= 9 && methodDotSize(input, end) > 0 && allDeclarators.test(word(input, 0, end)))
      return input.acceptToken(plainName, end)
    // After `multi`, `proto` or `only`, a name that is not a declarator
    // is that of a sub: multi foo($x) { }
    // Only with a signature or a body right after it. A name alone may
    // be a declarator that is still being typed (`multi su`), and
    // `only` and `proto` can be routines of one's own (`only foo, 1`).
    // The signature may start on the next line, unless the name can
    // still become a declarator: `multi su` above a line with a `(`.
    if (mode == Mode.AfterMulti && !(end <= 9 && declarators.test(word(input, 0, end)))) {
      let nameTo = categoryEnd(input, 0, end), opens = (ch: number) => ch == Ch.ParenOpen || ch == Ch.BraceOpen
      if (opens(input.peek(gapEnd(input, nameTo))) ||
          opens(input.peek(gapEnd(input, nameTo, true))) && !startsDeclarator(word(input, 0, end)))
        return input.acceptToken(multiName, nameTo)
    }
    // So is one of the keywords that are routines, when it is called
    // with parentheses: take(1). They are 2 to 7 characters long.
    if (input.peek(end) == Ch.ParenOpen && end <= 7 && callableKeywords.test(word(input, 0, end)))
      return input.acceptToken(plainName, end)
    if (infixExpected(input, mode) && isWordOperator(input, end)) return input.acceptToken(wordOperator, end)
    if (mode == Mode.AfterTerm) return
  } else if (next == Ch.Percent || next == Ch.Amp) {
    // Squeezed between two terms, a sigil is the operator: $a%b. With a
    // space before it, it is a variable: `my Array[Int] %h`. So it is
    // after a lone sigil, which makes a container of it: $%h, @%h
    let before = input.peek(-1)
    if (mode == Mode.AfterTerm && isIdentifierStart(input.peek(1)) && !isSpace(before) &&
        before != Ch.Dollar && before != Ch.At)
      return input.acceptToken(wordOperator, 1)
    // An operator as a routine: &[+], &[»+»], &[max]
    // After a term, the `&` is an operator: $a &[1, 2]
    if (next == Ch.Amp && input.peek(1) == Ch.BracketOpen && mode != Mode.AfterTerm) {
      // A meta operator brings brackets of its own: &[R[~~]]
      for (let end = 2, depth = 1; end < 14; end++) {
        let ch = input.peek(end)
        if (ch < 0 || isSpace(ch)) break
        if (ch == Ch.BracketOpen) depth++
        else if (ch == Ch.BracketClose && --depth == 0) {
          if (end > 2) input.acceptToken(operatorVariable, end + 1)
          break
        }
      }
      return
    }
    // The same by its full name: &infix:<+>
    if (next == Ch.Amp) {
      let end = nameEnd(input, 1)
      if (end > 0 && operatorCategory.test(word(input, 1, end))) {
        let categoryTo = categoryEnd(input, 1, end)
        if (categoryTo > end) input.acceptToken(operatorVariable, categoryTo)
      }
    }
    return
  } else if (next == Ch.Less || next == Ch.GuillemetOpen) {
    let end, opening = wordListOpening(input, 0)
    // After a term or a whatever star, double angles that an operator
    // character follows start a hyper infix: @a «,« @b, * «+« 1
    let afterStar = mode == Mode.AfterStar
    if (opening && (afterStar || infixExpected(input, mode))) {
      let comma = hyperCommaEnd(input)
      if (comma > 0) return input.acceptToken(wordOperator, comma)
      if (afterStar && isOperatorRunChar(input.peek(opening.start))) return
    }
    if (inTermPosition(input, mode, 1)) {
      // [<] and [<=] are reductions, <-> starts a pointy block.
      let after = input.peek(1)
      if (after == Ch.Equals || after == Ch.BracketClose || after == Ch.Hyphen && input.peek(2) == Ch.Greater) return
      end = wordListEnd(input, false)
    } else if (opening && !isSpace(input.peek(-1))) {
      // A subscript with double angles, which touches its term:
      // %h«$key», :a<<b $c>>
      end = doubleSubscriptEnd(input, opening)
    } else {
      end = subscriptEnd(input)
    }
    if (end <= 0) return
    // <<a $b>> and «a $b» interpolate. The list is one token here:
    // that it is closed has to be known where it starts. Its inside
    // is parsed again, piece by piece (see index.ts), by rules that
    // count nested delimiters, escapes and the braces of blocks. A
    // list that those rules would end elsewhere is not read inside.
    let interpolates = opening && rawEnd(input, opening.start, opening) == end &&
      hasBalancedBraces(input, opening.start, end)
    return input.acceptToken(interpolates ? interpolatingWordList : rawString, end)
  } else if (next == Ch.Slash) {
    // [/] is a reduction, as [<] is. [/]/] holds the regex /]/.
    let reduction = input.peek(-1) == Ch.BracketOpen && input.peek(1) == Ch.BracketClose && input.peek(2) != Ch.Slash
    let end = input.peek(1) != Ch.Slash && !reduction && inTermPosition(input, mode, 1) ?
      regexTokenEnd(input, slashOpening) : -1
    return end > 0 ? input.acceptToken(regexLiteral, end) : operatorHead(input, mode)
  } else if (isOperatorRunChar(next)) {
    return operatorHead(input, mode)
  } else if (next == 0x2205 /* ∅ */) {
    // The empty set is a term, which operator runs leave out: -∅
    return input.acceptToken(wordOperator, 1)
  }

  let opening = readOpening(input)
  if (!opening) return
  if (opening.kind == "interpolating") return input.acceptToken(quoteStart, opening.start)
  if (opening.kind != "raw") {
    let end = regexTokenEnd(input, opening)
    if (end > 0) input.acceptToken(opening.kind == "transliteration" ? transliteration : regexLiteral, end)
    return
  }
  let end = rawEnd(input, opening.start, opening)
  if (end > 0) input.acceptToken(rawString, end)
})

// The twigils that the grammar's variable tokens take: $!x, $.x, $*x,
// $?x, $=x, $~x, $^x, $:x
function isTwigil(ch: number) {
  return ch == Ch.Bang || ch == Ch.Dot || ch == Ch.Star || ch == Ch.Question || ch == Ch.Equals || ch == Ch.Tilde ||
    ch == Ch.Caret || ch == Ch.Colon
}

// Whether a sigil other than `$` interpolates: only when a subscript or
// a call follows its name. `end` is the offset after the name.
function hasPostfix(input: InputStream, end: number) {
  let ch = input.peek(end)
  if (ch == Ch.BracketOpen || ch == Ch.ParenOpen || ch == Ch.BraceOpen || ch == Ch.Less) return true
  return interpolatesCall(input, end)
}

// How far interpolatesCall looks for the argument list of a chain of
// calls. A token must not look far past its end.
const maxCallChain = 24

// Whether the method call that starts with the dot at offset `start` in
// a string is interpolated: when it has an argument list, or when the
// calls chained to it, up to one that has one, are short: "$x.a()",
// "$x.a.b()". A chain that ends in no argument list is text: "$x.a.b"
function interpolatesCall(input: InputStream, start: number) {
  let size = methodDotSize(input, start)
  if (!size) return false
  // The limit counts from the current position, where the token that
  // looks starts: the dot, or the sigil of "@a.sort.join()".
  let pos = nameEnd(input, start + size), limit = maxCallChain
  if (input.peek(pos) == Ch.ParenOpen) return true
  while (pos <= limit) {
    size = methodDotSize(input, pos)
    if (!size) return false
    // A name, which can be qualified: .Foo::bar
    for (pos += size + 1; pos <= limit;) {
      if (continuesName(input, pos)) pos++
      else if (input.peek(pos) == Ch.Colon && input.peek(pos + 1) == Ch.Colon && isIdentifierStart(input.peek(pos + 2))) pos += 3
      else break
    }
    if (input.peek(pos) == Ch.ParenOpen) return pos <= limit
  }
  return false
}

// Whether the parser is between the pieces of a quote, as opposed to
// in the code of a block in it.
function inQuoteText(stack: Stack) { return stack.canShift(quoteContent) }

// Whether the parser is, in a quote, right after a variable or after a
// subscript or a call on one: where the grammar takes a quotePostfix.
// This is asked of the parser and not of the mode, which is not known
// to this precision after a reused node that ends in text of the quote.
function afterQuotedVariable(stack: Stack) { return stack.canShift(rawString) }

// The pieces of a quote that interpolates.
export const quoteToken = new ExternalTokenizer((input, stack) => {
  if (!inQuoteText(stack)) return
  let {quote} = context(stack)
  if (!quote) return
  let {open, close, count, interpolates} = quote, nests = open != close, other = otherClose(open)
  // After a variable, a subscript or a call continues the interpolation.
  // `[` and `(` are left to the grammar's own tokens.
  if (afterQuotedVariable(stack)) {
    if (input.next == Ch.BracketOpen || input.next == Ch.ParenOpen) return
    let end = subscriptEnd(input)
    if (end > 0) return input.acceptToken(rawString, end)
  }
  let start = input.pos
  // The text of a heredoc ends where the input does, and so does a
  // quote that is not closed, with its nested pairs. Closing them here
  // leaves the context outside the quote at the end of the document,
  // where the parser records it for every repetition of the elements
  // (see AGENTS.md). With the quote still open there, an edit before
  // the quote reused nothing until the quote was closed.
  if (input.next < 0) return input.acceptToken(quoteEnd)
  for (;;) {
    let next = input.next
    if (next < 0) break
    let atClose = next == close && repeats(input, 0, close, count) || next == other
    if (atClose || nests && next == open && repeats(input, 0, open, count)) {
      if (input.pos > start) break
      input.advance(count)
      // Inside a nested pair, a closing delimiter closes that pair.
      return input.acceptToken(!atClose ? quoteNestOpen : stack.canShift(quoteNestClose) ? quoteNestClose : quoteEnd)
    }
    if (next == Ch.Backslash) {
      // A backslash at the end of the input escapes nothing. It is text,
      // so that the quote is closed after it.
      if (interpolates & Interpolate.Backslash && input.peek(1) >= 0) break
      // Still keeps a delimiter after it from closing the quote.
      if (quote.escapes && input.peek(1) >= 0) input.advance()
    } else if (next == Ch.Dollar) {
      if (interpolates & Interpolate.Scalar) break
    } else if (next == Ch.BraceOpen) {
      if (interpolates & Interpolate.Closure) break
    } else if (next == Ch.At && interpolates & Interpolate.Array ||
               next == Ch.Percent && interpolates & Interpolate.Hash ||
               next == Ch.Amp && interpolates & Interpolate.Function) {
      // A name can have a twigil: "@*ARGS[0]", "%.h<k>", "&?ROUTINE.name()"
      let end = nameEnd(input, isTwigil(input.peek(1)) ? 2 : 1)
      if (end > 0 && hasPostfix(input, end)) break
    }
    input.advance()
  }
  if (input.pos > start) input.acceptToken(quoteContent)
})

// The text of a heredoc: the lines after the one that holds its opener,
// up to the line that holds only its terminator. As a skipped token, it
// leaves the rest of the opener's line to be parsed as usual. The
// context holds the terminators of the heredocs that the line opened.
//
// The text is one token, also when it interpolates: that it has a
// terminator has to be known where it starts. A text in which
// everything interpolates is a token of its own kind, the inside of
// which is parsed again (see index.ts), from an empty token that puts
// the quote in the context. When a line opens several heredocs, their
// texts are one token, which interpolates if all of them do.
//
// Where an element can stand, the text is an element, and is skipped
// elsewhere, as between a signature and its body. @lezer/common gives
// every run of elements in a repeat the context hash at the end of the
// last element of the repeat, and reuses a run only where the hash is
// the same. A skipped text is no element, so a repeat whose last line
// opened a heredoc used to end with the heredoc still open, and none of
// its runs were reused (issue 33).
export const heredocToken = new ExternalTokenizer((input, stack) => {
  if (context(stack) == startContext && stack.canShift(heredocStart)) return input.acceptToken(heredocStart)
  let {heredocs} = context(stack)
  if (!heredocs.length) return
  let pos = blanksEnd(input, 0)
  if (input.peek(pos) != Ch.Newline) return
  input.advance(pos)
  for (let {terminator} of heredocs) {
    for (;;) {
      // Without its terminator, this is not taken to be a heredoc.
      if (input.next < 0) return
      input.advance()
      if (lineStartsWith(input, terminator) && isLineEnd(input, terminator.length)) {
        input.advance(terminator.length)
        break
      }
      skipLine(input)
    }
  }
  let interpolates = heredocs.every(heredoc => heredoc.interpolates)
  let element = interpolates ? interpolatingHeredocElement : heredocElement
  input.acceptToken(stack.canShift(element) ? element : interpolates ? interpolatingHeredoc : rawHeredoc)
  // Contextual: which of the terms it is depends on the stack, and two
  // stacks with the same context can be at the same text.
}, {contextual: true})

const regexDeclarator = /^(token|rule|regex)$/
const regexDeclaratorPrefix = /^(proto|multi|my|our)$/

// Whether the line that starts at offset `pos` starts a regex
// declaration: a declarator, a name, and further on a brace, as in
// `token name {`. In a regex, the words alone can be literals:
// `token | rule`
function startsRegexDeclaration(input: InputStream, pos: number) {
  let start = blanksEnd(input, pos), end = nameEnd(input, start)
  // proto token, my regex
  if (end > 0 && isBlank(input.peek(end)) && regexDeclaratorPrefix.test(word(input, start, end))) {
    start = blanksEnd(input, end)
    end = nameEnd(input, start)
  }
  if (end < 0 || end - start > 5 || !isBlank(input.peek(end)) || !regexDeclarator.test(word(input, start, end)))
    return false
  let name = blanksEnd(input, end), after = nameEnd(input, name)
  if (after < 0) return false
  for (after = categoryEnd(input, name, after);; after++) {
    let next = input.peek(after)
    if (next == Ch.BraceOpen) return true
    if (next < 0 || next == Ch.Newline) return false
  }
}

// The characters that quantify, combine and anchor in a regex.
function isRegexOperator(ch: number) {
  return ch == Ch.Plus || ch == Ch.Star || ch == Ch.Question || ch == Ch.Pipe || ch == Ch.Amp || ch == Ch.Caret ||
    ch == Ch.Tilde || ch == Ch.Percent
}

// The offset after the `<...>` at the current position in a regex.
// When it is not closed on its line, this is the negated offset of the
// end of the text that was gone over to find that out.
function assertionEnd(input: InputStream) {
  // A list of words, in which quotes and brackets are text: < a ' b >
  let words = isBlank(input.peek(1))
  for (let pos = 1, depth = 1;;) {
    let ch = input.peek(pos)
    if (ch < 0 || ch == Ch.Newline) return -pos
    if (words) {
      pos++
      if (ch == Ch.Greater) return pos
    } else if (ch == Ch.Backslash) {
      pos += input.peek(pos + 1) == Ch.Newline || input.peek(pos + 1) < 0 ? 1 : 2
    } else if (isIdentifierStart(ch)) {
      // A name takes in an apostrophe before a letter, as regexEnd
      // reads it: <it's>
      pos = nameEnd(input, pos)
    } else if (quoteClose(ch)) {
      let end = quotedEnd(input, pos)
      pos = end < 0 ? pos + 1 : end
    } else if (ch == Ch.BracketOpen) {
      // The brackets of a character class can hold a `>` and a `}`,
      // and can span lines.
      let end = pos + 1
      while (input.peek(end) != Ch.BracketClose && input.peek(end) >= 0)
        end += input.peek(end) == Ch.Backslash ? 2 : 1
      pos = input.peek(end) == Ch.BracketClose ? end + 1 : pos + 1
    } else if (ch == Ch.BraceOpen) {
      // So can a block of code: <?{ $x > 1 }>
      let end = pos + 1
      for (let braces = 1; braces > 0; end++) {
        let inner = input.peek(end)
        if (inner < 0 || inner == Ch.Newline) return -pos
        if (inner == Ch.BraceOpen) braces++
        else if (inner == Ch.BraceClose) braces--
      }
      pos = end
    } else if (ch == Ch.Less) {
      depth++
      pos++
    } else if (ch == Ch.Greater) {
      pos++
      if (--depth == 0) return pos
    } else {
      pos++
    }
  }
}

// The pieces of the body of a token, rule or regex declaration. The
// context tells whether the position is in such a body, and whether it
// is in a block of code there, which is left to the other tokenizers.
export const regexToken = new ExternalTokenizer((input, stack) => {
  let current = context(stack), {regex} = current, next = input.next
  if (!regex || regex.braces > 0) {
    // At the start of the parse of the inside of a regex literal, the
    // opening delimiter: `/`, or a quote word with its adverbs: rx:i/
    if (current == startContext && stack.canShift(regexLitOpen)) {
      let opening = regexOpening(input)
      if (opening) input.acceptToken(regexLitOpen, opening.start)
      return
    }
    // Outside of a regex, or in a block of code in one, where another
    // regex can be declared. An empty body, `{}`, has no regex.
    if (next >= 0 && next != Ch.BraceClose && stack.canShift(regexStart)) input.acceptToken(regexStart)
    return
  }
  let {literalEnd} = regex
  if (literalEnd >= 0) {
    // A literal ends at its closing delimiter. The rest of what is
    // parsed, which for s/a/b/ includes the replacement, is one token.
    if (next < 0 || input.pos >= literalEnd) {
      skipToEnd(input)
      return input.acceptToken(regexLitClose)
    }
  } else if (next < 0 || next == Ch.BraceClose || next == Ch.Newline && startsRegexDeclaration(input, 1)) {
    // The body ends at its closing brace. One that is not closed ends
    // before the next regex declaration, which a body does not hold, so
    // that the declarations after it are still found.
    return input.acceptToken(regexBodyEnd)
  }
  // A block of code, and an escape, are tokens of the grammar. An
  // escape does not take a line break, where the check above is made.
  if (next == Ch.BraceOpen) return
  if (next == Ch.Backslash && input.peek(1) >= 0 && input.peek(1) != Ch.Newline) return
  // How far a piece of a literal can go: up to its closing delimiter.
  // The pieces are read by other rules than the ones that found that
  // delimiter, and where the two disagree, the delimiter wins. A piece
  // that would go over it is text.
  let limit = literalEnd < 0 ? Infinity : literalEnd - input.pos
  if (next == Ch.Hash) {
    // An embedded comment, #`( ... ), or one that runs to the end of the line.
    let end = embeddedCommentEnd(input, 0)
    if (end > 0) return input.acceptToken(regexBlockComment, end)
    skipLine(input)
    return input.acceptToken(regexComment)
  }
  if (quoteClose(next)) {
    let end = quotedEnd(input, 0)
    if (end > 0 && end <= limit) return input.acceptToken(regexQuote, end)
  } else if (next == Ch.Less || next == Ch.Greater || next == Ch.GuillemetOpen || next == Ch.GuillemetClose ||
             next == Ch.ParenClose && input.peek(1) == Ch.Greater) {
    // Word boundaries and capture markers stand alone: << >> « » <( )>
    let after = input.peek(1)
    if (next != Ch.Less || after == Ch.Less || after == Ch.ParenOpen) {
      let size = next == Ch.GuillemetOpen || next == Ch.GuillemetClose ? 1 : 2
      if (next != Ch.Greater || after == Ch.Greater) return input.acceptToken(regexOperator, size)
    } else {
      let end = assertionEnd(input)
      if (end > limit) return input.acceptToken(regexText, 1)
      if (end > 0) {
        // <[a..z]>, <-[a]>, <+alpha-[b]>, <?[c]>
        let kind = after == Ch.Question || after == Ch.Bang ? input.peek(2) : after
        let isClass = kind == Ch.BracketOpen || kind == Ch.Hyphen || kind == Ch.Plus
        return input.acceptToken(isClass ? CharacterClass : Assertion, end)
      }
      // What is not closed is text, up to the brace that closes the
      // body if there is one on the line.
      let stop = 1
      while (stop < -end && input.peek(stop) != Ch.BraceClose) stop++
      return input.acceptToken(regexText, stop)
    }
  } else if (next == Ch.Dollar || next == Ch.At) {
    let after = input.peek(1)
    // A named capture: $<name>
    if (next == Ch.Dollar && after == Ch.Less) {
      let end = nameEnd(input, 2)
      if (end > 0 && input.peek(end) == Ch.Greater) return input.acceptToken(regexCapture, end + 1)
    }
    // A variable is a token of the grammar: $x, $0, $/, @list, $!attr, $*dynamic
    // Not the `$` before the delimiter that closes a literal: /a$/
    if (limit != 1) {
      if (isIdentifierStart(after) || next == Ch.Dollar && (isDigit(after) || after == Ch.Slash)) return
      if ((after == Ch.Bang || after == Ch.Dot || after == Ch.Star || after == Ch.Question) &&
          isIdentifierStart(input.peek(2))) return
    }
    // Otherwise `$` and `$$` anchor.
    if (next == Ch.Dollar) {
      while (input.next == Ch.Dollar && input.pos != literalEnd) input.advance()
      return input.acceptToken(regexOperator)
    }
  } else if (isRegexOperator(next)) {
    while (isRegexOperator(input.next) && input.pos != literalEnd) input.advance()
    return input.acceptToken(regexOperator)
  }
  // Text, up to where one of the above may apply.
  for (;;) {
    input.advance()
    let ch = input.next
    if (ch < 0 || input.pos == literalEnd ||
        ch == Ch.Newline || ch == Ch.Backslash || quoteClose(ch) ||
        ch == Ch.Less || ch == Ch.Greater || ch == Ch.GuillemetOpen || ch == Ch.GuillemetClose ||
        ch == Ch.ParenClose && input.peek(1) == Ch.Greater ||
        ch == Ch.BraceOpen || ch == Ch.BraceClose || ch == Ch.Hash || ch == Ch.Dollar ||
        ch == Ch.At || isRegexOperator(ch)) break
  }
  input.acceptToken(regexText)
})

// ---- Names ----

// The length of the method dot at offset `pos`, with its modifier, or
// zero when no name follows it there.
function methodDotSize(input: InputStream, pos: number) {
  if (input.peek(pos) != Ch.Dot) return 0
  let size = 1, next = input.peek(pos + 1)
  if (next == Ch.Question || next == Ch.Plus || next == Ch.Star || next == Ch.Caret || next == Ch.Amp)
    next = input.peek(pos + ++size)
  return isIdentifierStart(next) ? size : 0
}

// The dot of a method call, with its optional `?`, `+`, `*`, `^` or `&`
// modifier. It is only produced when a name follows. In a string, a
// method call is only interpolated after a variable, and when it or the
// calls chained to it end in an argument list: "$x.foo()", "$x.a.b()"
export const methodDotToken = new ExternalTokenizer((input, stack) => {
  let size = methodDotSize(input, 0)
  if (!size) return
  if (context(stack).quote && inQuoteText(stack) && (!afterQuotedVariable(stack) || !interpolatesCall(input, 0))) return
  input.acceptToken(methodDot, size)
})

// The offset after an operator name's `:<...>` part, as in infix:<+>,
// circumfix:<[ ]>, infix:['+'] and term:sym<x>, or `pos` when there is
// none there. The name before it runs from `nameStart` to `pos`.
function categoryEnd(input: InputStream, nameStart: number, pos: number) {
  if (input.peek(pos) != Ch.Colon) return pos
  let open = pos + 1, sym = word(input, open, open + 3) == "sym"
  if (sym) open += 3
  let first = input.peek(open)
  if (first == Ch.BracketOpen) {
    // Only a quoted operator: ['+']
    let quote = input.peek(open + 1)
    if (quote != Ch.Apostrophe && quote != Ch.DoubleQuote) return pos
    let end = quotedEnd(input, open + 1)
    return end > 0 && input.peek(end) == Ch.BracketClose ? end + 1 : pos
  }
  let close = first == Ch.Less ? Ch.Greater : first == Ch.GuillemetOpen ? Ch.GuillemetClose : -1
  if (close < 0) return pos
  // With double angles, blanks can surround the operator, which can
  // hold a `>` itself: infix:<< stash-eq >>, infix:<<(>=)>>
  // When this is not that form, the operator starts with `<`: infix:<<=>
  if (first == Ch.Less && input.peek(open + 1) == Ch.Less) {
    let start = blanksEnd(input, open + 2)
    let closes = (at: number) => input.peek(at) == close && input.peek(at + 1) == close && input.peek(at + 2) != close
    // An operator is short, and a token must not look far past its end.
    for (let end = start; end < start + maxGap; end++) {
      let ch = input.peek(end)
      // Not a shift in code without spaces: infix:<<=>($a){$a>>1}
      if (end > start && closes(end) && !continuesName(input, end + 2) && input.peek(end + 2) != Ch.Dollar) return end + 2
      if (ch < 0 || isSpace(ch)) {
        let after = blanksEnd(input, end)
        if (end > start && closes(after)) return after + 2
        break
      }
    }
  }
  // A `:sym<…>` that holds a pair of brackets with a space between them,
  // as the sym of a circumfix does: token b:sym<{ }>
  let inner = brackets[input.peek(open + 1)]
  if (sym && inner != null && input.peek(open + 2) == Ch.Space && input.peek(open + 3) == inner &&
      input.peek(open + 4) == close) return open + 5
  // The two halves of a circumfix are separated by one space.
  let spaces = /circumfix$/.test(word(input, nameStart, pos)) ? 1 : 0
  for (let i = open + 1;; i++) {
    let ch = input.peek(i)
    if (ch < 0 || isSpace(ch) && (ch != Ch.Space || i == open + 1 || --spaces < 0)) return pos
    // The operator itself can be `>`, so the last closer before a break counts.
    if (ch == close && !(input.peek(i + 1) == close)) return i + 1
  }
}

// A name after a method dot or a declarator. The grammar's keywords are
// specialized identifiers, and specialization does not look at the
// parse state, so these positions get tokens of their own.
export const nameToken = new ExternalTokenizer((input, stack) => {
  let next = input.next
  // The name of a constant can have a sigil: constant $LIMIT = 3
  if ((next == Ch.Dollar || next == Ch.At || next == Ch.Percent || next == Ch.Amp) && stack.canShift(declaredVariable)) {
    let end = nameEnd(input, 1)
    // constant &infix:<plus> = &infix:<+>
    if (end > 0) input.acceptToken(declaredVariable, next == Ch.Amp ? categoryEnd(input, 1, end) : end)
    return
  }
  // Only a method declaration takes a mark: `method !private`, `method ^meta`.
  let mark = next == Ch.Bang || next == Ch.Caret ? 1 : 0
  let end = nameEnd(input, mark)
  if (end < 0) return
  if (stack.canShift(MethodName)) {
    if (!mark) input.acceptToken(MethodName, end)
    return
  }
  let named = end
  end = categoryEnd(input, mark, end)
  // Blanks can come before the `:sym<...>` of a declaration: token c :sym<a> { a }
  if (end == named) {
    let sym = gapEnd(input, end)
    if (sym > end && word(input, sym, sym + 4) == ":sym") {
      let symEnd = categoryEnd(input, mark, sym)
      if (symEnd > sym) end = symEnd
    }
  }
  // The name follows the declarator. After a character that is no
  // token, error recovery would take the next word for it: the `is` of
  // `class ４２ is Foo`.
  if (!afterWord(input)) return
  if (!mark && stack.canShift(declaredName)) input.acceptToken(declaredName, end)
  else if (stack.canShift(declaredMethodName)) input.acceptToken(declaredMethodName, end)
})

// Whether the last character before the current position, leaving out
// whitespace, ends a word, or may end a comment: a `#` comes before it
// on its line, as in `class #`(c) Foo`.
function afterWord(input: InputStream) {
  let pos = -1
  while (isSpace(input.peek(pos))) pos--
  let ch = input.peek(pos)
  if (isIdentifierStart(ch) || isDigit(ch)) return true
  for (; ch >= 0 && ch != Ch.Newline; ch = input.peek(--pos)) if (ch == Ch.Hash) return true
  return false
}

// The type smiley in Int:D, Str:U and Any:_. It has to touch the type
// name, and must not be the start of a longer pair such as :Default.
//
// A type name without a smiley ends in an empty token. Without it, the
// parser has to read the token after the name to know that the name is
// complete, and when a long comment is in between, it records that as
// a lookahead, which keeps the tokens before it from being reused.
export const smileyToken = new ExternalTokenizer((input, stack) => {
  if (!stack.canShift(noSmiley)) return
  if (input.next == Ch.Colon) {
    let kind = input.peek(1)
    if ((kind == Ch.D || kind == Ch.U || kind == Ch.Underscore) && !continuesName(input, 2))
      return input.acceptToken(smiley, 2)
  }
  input.acceptToken(noSmiley, 0)
})

// v6, v6.d, v1.2.3, v1.2+, v1.*. A name such as v8-engine is not a version.
export const versionToken = new ExternalTokenizer((input, stack) => {
  if (input.next != Ch.v || !isDigit(input.peek(1)) || !stack.canShift(Version)) return
  let pos = 2
  for (;;) {
    while (isDigit(input.peek(pos))) pos++
    if (input.peek(pos) != Ch.Dot) break
    let part = input.peek(pos + 1)
    if (part == Ch.Star) { pos += 2; break }
    if (isDigit(part)) pos++
    else if (isAsciiLetter(part)) { pos += 2; while (isAsciiLetter(input.peek(pos))) pos++ }
    else break
  }
  if (input.peek(pos) == Ch.Plus) pos++
  else if (continuesName(input, pos)) return
  input.acceptToken(Version, pos)
})
