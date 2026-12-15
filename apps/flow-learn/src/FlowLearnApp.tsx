import React, { useState } from "react";
import { FlowDiagnostic, runFlow } from "../../../packages/flow-core/src/flow-core";

interface Lesson {
  id: string;
  title: string;
  xp: number;
  explanation: string;
  starterCode: string;
  expectedOutputLine: string;
}

const LESSONS: Lesson[] = [
  {
    id: "vars-str",
    title: "1. Variables & Bare Strings",
    xp: 25,
    explanation: 'In Flow, unquoted words in Str assignments become literal text (Str name=adam), and re-declaring overwrites the value.',
    starterCode: `Str name=unknown
Str name=adam
Say(name)`,
    expectedOutputLine: "adam",
  },
  {
    id: "lists-0",
    title: "2. Typed Lists (0-Based)",
    xp: 35,
    explanation: "Lists start at index 0. Use list str names[adam,mohamed,sara] and read items with names[0].",
    starterCode: `list str names[adam,mohamed,sara]
Say(names[0])`,
    expectedOutputLine: "adam",
  },
  {
    id: "private-reveal",
    title: "3. Private & Reveal",
    xp: 45,
    explanation: "Private variables are encoded automatically. Use Reveal(...) when you want to read the decrypted value.",
    starterCode: `Private str code=1234
Say(Reveal(code))`,
    expectedOutputLine: "1234",
  },
  {
    id: "funcs",
    title: "4. Functions with Func",
    xp: 50,
    explanation: "Declare functions with Func name { ... } and call them with name().",
    starterCode: `Func greeting {
  Say("hello")
}
greeting()`,
    expectedOutputLine: "hello",
  },
];

export default function FlowLearnApp() {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [code, setCode] = useState(LESSONS[0].starterCode);
  const [output, setOutput] = useState<string[]>([]);
  const [diagnostics, setDiagnostics] = useState<FlowDiagnostic[]>([]);
  const [xp, setXp] = useState(0);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState("");

  const lesson = LESSONS[currentIdx];

  function selectLesson(idx: number) {
    setCurrentIdx(idx);
    setCode(LESSONS[idx].starterCode);
    setOutput([]);
    setDiagnostics([]);
    setStatusMsg("");
  }

  function handleCheck() {
    const res = runFlow(code);
    setOutput(res.output);
    setDiagnostics(res.diagnostics);

    if (res.diagnostics.length > 0) {
      setStatusMsg(`Fix error on line ${res.diagnostics[0].line} to earn XP.`);
      return;
    }

    if (res.output.includes(lesson.expectedOutputLine)) {
      if (!completedIds.includes(lesson.id)) {
        setCompletedIds((prev) => [...prev, lesson.id]);
        setXp((prev) => prev + lesson.xp);
      }
      setStatusMsg(`Nice work! Output matched "${lesson.expectedOutputLine}" (+${lesson.xp} XP).`);
    } else {
      setStatusMsg(`Expected output containing "${lesson.expectedOutputLine}".`);
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "#0b1120", color: "#e2e8f0", fontFamily: "sans-serif", padding: 14 }}>
      <header style={{ maxWidth: 920, margin: "0 auto 14px", display: "flex", justifyContent: "space-between", alignItems: "center", background: "linear-gradient(110deg, #0f172a 0%, #172554 100%)", border: "1px solid #334155", padding: "10px 14px", borderRadius: 10 }}>
        <div>
          <strong style={{ fontSize: 18 }}>Flow Learn</strong>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Interactive Flow v1.0 Lessons</div>
        </div>
        <div style={{ background: "#0f172a", padding: "6px 12px", borderRadius: 999, border: "1px solid #38bdf8", color: "#38bdf8", fontWeight: 700 }}>
          ⚡ {xp} XP
        </div>
      </header>

      <div style={{ maxWidth: 920, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
        <aside style={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 10, padding: 12 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Skill Path</div>
          {LESSONS.map((item, idx) => {
            const done = completedIds.includes(item.id);
            const active = idx === currentIdx;
            return (
              <button
                key={item.id}
                onClick={() => selectLesson(idx)}
                style={{
                  width: "100%", textAlign: "left", padding: "10px 12px", marginBottom: 8,
                  borderRadius: 8, border: active ? "1px solid #38bdf8" : "1px solid #334155",
                  background: active ? "#172554" : "#0f172a", color: "#f8fafc",
                  cursor: "pointer", display: "flex", justifyContent: "space-between",
                }}
              >
                <span>{item.title}</span>
                <span>{done ? "✅" : `+${item.xp}`}</span>
              </button>
            );
          })}
        </aside>

        <section style={{ background: "#111827", border: "1px solid #1f2937", borderRadius: 10, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{lesson.title}</h2>
          <p style={{ margin: 0, color: "#cbd5e1", lineHeight: 1.5 }}>{lesson.explanation}</p>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={6}
            spellCheck={false}
            style={{ width: "100%", padding: 10, borderRadius: 8, border: "1px solid #334155", background: "#0b1120", color: "#e2e8f0", fontFamily: "monospace", fontSize: 14 }}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={handleCheck} style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#0284c7", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
              Run &amp; Check
            </button>
            {currentIdx < LESSONS.length - 1 && (
              <button onClick={() => selectLesson(currentIdx + 1)} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #475569", background: "transparent", color: "#e2e8f0", cursor: "pointer" }}>
                Next Lesson →
              </button>
            )}
          </div>
          {statusMsg && (
            <div style={{ padding: 10, borderRadius: 8, background: "#172554", color: "#bae6fd", fontSize: 13 }}>
              {statusMsg}
            </div>
          )}
          <div style={{ background: "#0b1120", border: "1px solid #334155", borderRadius: 8, padding: 10, fontFamily: "monospace", fontSize: 13 }}>
            {diagnostics.map((d, i) => (
              <div key={i} style={{ color: "#f87171", textDecoration: "wavy underline #ef4444" }}>
                Error line {d.line} ... {d.message}
              </div>
            ))}
            {output.map((line, i) => (
              <div key={i} style={{ color: "#86efac" }}>{line}</div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
