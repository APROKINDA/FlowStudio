# Flow language — working specification

**Status:** evolving prototype specification. This document describes the behavior currently implemented by `@flow/core`; it is not a claim that Flow 1.0 is finished.

## Program model

A Flow program is UTF-8 text, conventionally saved with the `.Flow` extension. Statements are separated by newlines. Blocks use braces. Identifiers start with a letter or underscore and may then contain letters, digits, and underscores. Comments start with `//` and continue to the end of the line.

## Values and variables

The explicit scalar types are:

- `Int`: whole numbers.
- `Float`: decimal numbers.
- `Str`: text.
- `Bool`: `true` or `false`.

Declare explicitly with `Int score=10`. Flow also supports inferred variables: `score = 10`, followed by `score = score + 1`. The inferred type is fixed by the first assignment. Assignments to an existing typed variable are checked/coerced against its declared type.

Use `Local` for function-local declarations and `Private` for private-scope values. **Important:** the current PrivateBox representation is Base64 encoding, not encryption. It is not suitable for passwords, secrets, or security-sensitive data. A future secure-storage API must be supplied by the host platform.

## Expressions

Implemented operators include arithmetic `+`, `-`, `*`, `/`, `%`; comparisons `==`, `!=`, `>`, `<`, `>=`, `<=`; Boolean `&&`, `||`, and `!`; parentheses; literals; variable references; function calls; and list indexing. Division and modulo by zero produce diagnostics.

## Statements and control flow

```flow
Say("Hello, Flow!")
If score >= 10 {
  Say("Level up")
}
Else {
  Say("Keep going")
}
Repeat 3 {
  Say("Again")
}
While score < 20 {
  score = score + 1
}
For item in tools {
  Say(item)
}
```

`Break` and `Continue` are supported inside loops. `Try { ... } Catch problem { ... }` catches Flow runtime errors.

## Functions

Functions accept typed parameters and can return a value:

```flow
Func add(Int left, Int right) {
  Return left + right
}
Int total = add(20, 22)
Say(total)
```

## Lists

Lists are homogeneous and zero-indexed:

```flow
list str tools[editor,engine]
tools.add("learn")
Say(tools[0])
Say(tools.length)
Say(tools.contains("engine"))
tools.remove("editor")
```

Supported element types are `str`, `int`, `float`, and `bool`.

## Built-in functions currently implemented

- `Say(value)`: append a value to program output.
- `Ask(prompt)`: request text from the host callback.
- `ToInt(value)`, `ToFloat(value)`, `ToStr(value)`, `ToBool(value)`: convert values.
- `Len(value)`: return the length of text or a list.
- `Abs`, `Floor`, `Ceil`, `Round`, `Sqrt`, `Min`, `Max`: numeric helpers.
- `Reveal(value)`: unwrap a PrivateBox value (which is only Base64-obfuscated today).

## Host integration

The interpreter accepts host callbacks for output and input. The host owns browser UI, engine APIs, filesystem access, networking, persistence, and permissions. Flow source itself does not receive arbitrary JavaScript or operating-system access.

## Runtime safety

The interpreter has configurable statement and loop iteration limits. Defaults are 100,000 execution steps and 10,000 iterations per loop. Hosts should keep limits enabled for user-authored code.

## Known gaps before a stable 1.0

- A tokenizing lexer and formal AST/parser (the current parser is still regex/recursive-expression based).
- Complete operator precedence and escaped-string handling.
- Static type checking before execution.
- Function overloading, default/named parameters, and stronger return-type declarations.
- A documented, permissioned module/package loader.
- A standard library for strings, collections, math, dates, and serialization.
- Sandboxed, permissioned file/data APIs.
- Debugger with breakpoints, stepping, and variable inspection.
- Source maps and consistent diagnostics for every syntax error.
- Conformance tests, fuzz tests, and compatibility guarantees.

Do not treat this draft as a security boundary. The host application must enforce permissions and isolate untrusted code.
