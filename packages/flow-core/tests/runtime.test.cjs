const test = require("node:test");
const assert = require("node:assert/strict");
const { runFlow } = require("../dist/flow-core.js");

function output(source, expected) {
  const result = runFlow(source);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.output, expected);
}

test("typed variables and inferred variables can be declared and reassigned", () => {
  output('Int score=10\nscore = score + 32\nSay(score)\nname = Nova\nname = name + " Flow"\nSay(name)', ["42", "Nova Flow"]);
});

test("Flow supports arithmetic, comparisons, booleans and branches", () => {
  output('Int total=6*7\nIf total == 42 && !(total < 40) {\n Say("correct")\n}\nElse {\n Say("wrong")\n}', ["correct"]);
});

test("Repeat and While loops execute", () => {
  output('Int n=0\nRepeat 3 {\n n = n + 1\n}\nWhile n < 5 {\n n = n + 1\n}\nSay(n)', ["5"]);
});

test("functions accept typed parameters and return values", () => {
  output('Func add(Int a, Int b) {\n Return a + b\n}\nSay(add(19, 23))', ["42"]);
});

test("lists support indexing, length and methods", () => {
  output('list str tools[editor,engine]\ntools.add("learn")\nSay(tools[1])\nSay(tools.length)\nSay(tools.contains("learn"))', ["engine", "3", "true"]);
});

test("Try/Catch handles Flow runtime errors", () => {
  output('Try {\n Int n=1/0\n}\nCatch problem {\n Say("caught")\n}', ["caught"]);
});

test("runtime limits stop infinite loops with a diagnostic", () => {
  const result = runFlow("While true {\n Say(\"still running\")\n}", {}, { maxSteps: 500, maxLoopIterations: 1000 });
  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0].message, /execution limit exceeded|loop limit exceeded/);
});

test("invalid control flow returns a diagnostic instead of crashing", () => {
  const result = runFlow("Break");
  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0].message, /outside a loop/);
});

test("standard library includes Len, ToBool and numeric helpers", () => {
  output('Str title=Flow\nSay(Len(title))\nSay(ToBool("true"))\nSay(Sqrt(81))\nSay(Max(4, 42, 9))', ["4", "true", "9", "42"]);
});

test("host-controlled module imports load a module once", () => {
  let imports = 0;
  const result = runFlow('Import "math.flow"\nImport "math.flow"\nSay(add(20, 22))', {
    onImport: (name) => {
      assert.equal(name, "math.flow");
      imports++;
      return "Func add(Int a, Int b) {\n Return a + b\n}";
    }
  });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.output, ["42"]);
  assert.equal(imports, 1);
});

test("host-controlled text storage requires explicit callbacks", () => {
  const files = new Map();
  const result = runFlow('WriteText("notes.txt", "hello")\nSay(ReadText("notes.txt"))', {
    onReadText: (path) => files.get(path),
    onWriteText: (path, content) => files.set(path, content)
  });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.output, ["hello"]);
});

test("execution trace reports source lines", () => {
  const trace = [];
  const result = runFlow('Int x=1\nSay(x)', { onStep: (line, statement) => trace.push([line, statement]) });
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(trace, [[1, "Int x=1"], [2, "Say(x)"]]);
});

test("recursive functions stop at the call-depth limit", () => {
  const result = runFlow('Func loop(Int n) {\n Return loop(n + 1)\n}\nSay(loop(0))');
  assert.equal(result.diagnostics.length, 1);
  assert.match(result.diagnostics[0].message, /maximum function call depth exceeded/);
});

test("lowercase type keywords and string variable references work", () => {
  output('str original = "Nova"\nstr copy = original\nFunc echo(str value) {\n Say(value)\n}\necho(copy)', ["Nova"]);
});
