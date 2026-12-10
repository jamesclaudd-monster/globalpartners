"use client";
import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { runPython } from "../lib/pyodideRunner.js";
import PaidJoin from "./components/PaidJoin.js";
import SiteNotifications from "./components/SiteNotifications.js";

const Editor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  { ssr: false, loading: () => <p className="muted">Loading editor…</p> },
);
async function api(path, data) {
  const res = await fetch("/api/" + path, {
    cache: "no-store",
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Request failed");
  return result;
}
const utc = (t) => new Date(t).toLocaleString();
function Modal({ title, children, close }) {
  return (
    <div className="overlay" role="presentation">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="between">
          <h2>{title}</h2>
          {close && (
            <button className="ghost" onClick={close} aria-label="Close">
              ×
            </button>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}
export default function Home() {
  const [user, setUser] = useState(null),
    [loaded, setLoaded] = useState(false),
    [view, setView] = useState("home"),
    [mode, setMode] = useState("signin"),
    [form, setForm] = useState({
      username: "",
      email: "",
      password: "",
      code: "",
    }),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false),
    [contests, setContests] = useState([]),
    [room, setRoom] = useState(null),
    [info, setInfo] = useState(null),
    [code, setCode] = useState(""),
    [saveStatus, setSaveStatus] = useState("Saved"),
    [output, setOutput] = useState(null),
    [clock, setClock] = useState(Date.now()),
    [modal, setModal] = useState(null),
    [wallet, setWallet] = useState(""),
    [consent, setConsent] = useState(false),
    [support, setSupport] = useState({ subject: "", message: "" });
  const [customInput, setCustomInput] = useState("");
  const draft = useRef({
      id: null,
      rev: 0,
      saved: "",
      latest: "",
      saving: false,
    }),
    offset = useRef(0),
    winnerShown = useRef(new Set()),
    roomRef = useRef(null);
  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => {
    api("me")
      .then((x) => {
        setUser(x.user);
        if (x.user) setView("dashboard");
      })
      .catch((e) => setMsg(e.message))
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!user || view !== "dashboard") return;
    let live = true;
    const refresh = () =>
      api("contests")
        .then((x) => {
          if (live) {
            setContests(x.contests);
            offset.current = Date.parse(x.now) - Date.now();
            setClock(Date.now() + offset.current);
          }
        })
        .catch((e) => {
          if (live) setMsg(e.message);
        });
    refresh();
    const t = setInterval(refresh, 15000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [user, view]);
  async function save() {
    const d = draft.current;
    if (!d.id || d.saving || d.latest === d.saved) return;
    d.saving = true;
    const snapshot = d.latest;
    try {
      const r = await api(`contests/${d.id}/save`, {
        code: snapshot,
        revision: d.rev,
      });
      d.rev = r.revision;
      d.saved = snapshot;
      if (draft.current === d)
        setSaveStatus(
          d.latest === d.saved ? "All changes saved" : "Unsaved changes",
        );
    } catch (e) {
      if (draft.current === d) setSaveStatus(e.message);
    } finally {
      d.saving = false;
    }
  }
  useEffect(() => {
    if (!room || !info?.contest?.active) return;
    const t = setInterval(save, 1800);
    return () => clearInterval(t);
  }, [room, info?.contest?.active]);
  useEffect(() => {
    if (!room) return;
    let live = true;
    const refresh = () =>
      api(`contests/${room}`)
        .then((x) => {
          if (!live) return;
          setInfo(x);
          offset.current = Date.parse(x.now) - Date.now();
          setClock(Date.now() + offset.current);
          if (x.finalized && !winnerShown.current.has(room)) {
            winnerShown.current.add(room);
            setModal({ type: "winner", winner: x.winner });
          }
        })
        .catch((e) => {
          if (live) setMsg(e.message);
        });
    const t = setInterval(refresh, 3500);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [room]);
  async function auth(e) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const r = await api(
        mode,
        mode === "signup"
          ? {
              username: form.username,
              email: form.email,
              password: form.password,
            }
          : mode === "verify"
            ? { email: form.email, code: form.code }
            : { username: form.username, password: form.password },
      );
      if (mode === "signin") {
        setUser(r.user);
        setView("dashboard");
        setForm({ username: "", email: "", password: "", code: "" });
      } else if (mode === "signup") {
        setMode("verify");
        setMsg(r.message);
      } else {
        setMode("signin");
        setMsg(r.message);
      }
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    setBusy(true);
    try {
      setMsg((await api("resend", { email: form.email })).message);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  function go(v) {
    if (
      room &&
      draft.current.latest !== draft.current.saved &&
      info?.contest?.active
    ) {
      setMsg(
        "Your draft is not saved yet. Please wait for autosave before leaving.",
      );
      return;
    }
    setRoom(null);
    roomRef.current = null;
    setInfo(null);
    setModal(null);
    setMsg("");
    setView(v);
  }
  async function logout() {
    if (
      room &&
      draft.current.latest !== draft.current.saved &&
      info?.contest?.active
    ) {
      setMsg("Wait until the draft is saved before signing out.");
      return;
    }
    try {
      await api("signout", {});
      setUser(null);
      go("home");
    } catch (e) {
      setMsg(e.message);
    }
  }
  async function enter(c, first = false, paidConfirmed = false) {
    setBusy(true);
    setMsg("");
    try {
      if (first) await api(`contests/${c.id}/join`, { wallet, consent });
      const x = await api(`contests/${c.id}`);
      draft.current = {
        id: c.id,
        rev: x.entry.revision,
        saved: x.entry.code,
        latest: x.entry.code,
        saving: false,
      };
      setCode(x.entry.code);
      setSaveStatus("All changes saved");
      setOutput(x.last);
      setCustomInput("");
      setInfo(x);
      setRoom(c.id);
      roomRef.current = c.id;
      setView("room");
      setModal({
        type: "notice",
        first: first || paidConfirmed,
        paid: paidConfirmed,
      });
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  function select(c) {
    if (c.joined) enter(c);
    else {
      setWallet("");
      setConsent(false);
      setMsg("");
      setModal({
        type: c.payment_options?.length ? "paidJoin" : "join",
        contest: c,
      });
    }
  }
  async function judge(kind) {
    if (busy || !open || !room) return;
    if (!code.trim() || code.length > 40000) {
      setMsg("Enter Python code (maximum 40,000 characters).");
      return;
    }
    setBusy(true);
    setMsg("");
    const id = room,
      snapshot = code;
    try {
      // Draft persistence remains unchanged. Only Run Code moves to the browser.
      await save();
      let r;
      if (kind === "run") {
        const input =
          customInput && !customInput.endsWith("\n")
            ? customInput + "\n"
            : customInput;
        const result = await runPython(snapshot, input, 20000);
        r = {
          kind: "run",
          status: result.exitCode === 0 ? "complete" : "failed",
          output: [result.stdout, result.stderr].filter(Boolean).join("\n"),
          local: true,
        };
      } else if (kind === "submit") {
        // The server records sandbox metrics; reviewers determine scores.
        r = await api(`contests/${id}/submit`, { code: snapshot });
      } else {
        throw new Error("Unknown execution mode");
      }
      if (roomRef.current === id) setOutput(r);
    } catch (e) {
      if (roomRef.current === id) setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function sendSupport(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api("support", support);
      setMsg(r.message);
      if (r.sent) setSupport({ subject: "", message: "" });
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }
  const remaining = info
      ? Math.max(
          0,
          Math.ceil(
            (info.contest.ended
              ? 0
              : Date.parse(info.contest.ends_at) -
                (info.contest.paused_at
                  ? Date.parse(info.contest.paused_at)
                  : clock)) / 1000,
          ),
        )
      : 0,
    duration = info
      ? Math.max(
          1,
          (Date.parse(info.contest.ends_at) -
            Date.parse(info.contest.starts_at)) /
            1000,
        )
      : 1,
    open = !!info?.contest.active && remaining > 0;
  const timer = `${String(Math.floor(remaining / 3600)).padStart(2, "0")}:${String(Math.floor((remaining % 3600) / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
  return (
    <>
      <header>
        <div className="nav">
          <button
            className="brand"
            onClick={() => go(user ? "dashboard" : "home")}
          >
            <span className="mark">✦</span> GLOBAL<span>PARTNERS.</span>
          </button>
          <nav>
            {user ? (
              <>
                <button onClick={() => go("dashboard")}>Challenges</button>
                <button onClick={() => go("support")}>Support</button>
                {user.admin && <a href="/admin">Admin</a>}
                <span className="navuser">{user.username}</span>
                <button className="outline" onClick={logout}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <a href="mailto:contact@globalpartners.business">Contact</a>
                <button
                  onClick={() => {
                    setView("auth");
                    setMode("signin");
                    setMsg("");
                  }}
                >
                  Sign in
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    setView("auth");
                    setMode("signup");
                    setMsg("");
                  }}
                >
                  Join the arena ↗
                </button>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>
        {user && (
          <SiteNotifications
            key={user.id}
            dashboard={view === "dashboard"}
            blocked={!!modal}
          />
        )}{" "}
        {msg && (
          <div className="message" role="status">
            {msg}
            <button
              className="ghost"
              onClick={() => setMsg("")}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}
        {!loaded ? (
          <div className="panel">Loading GlobalPartners…</div>
        ) : view === "home" ? (
          <>
            <section className="hero">
              <div>
                <div className="eyebrow">
                  <span className="dot" /> DEVELOPER RESEARCH ARENA
                </div>
                <h1>
                  Build. Benchmark.
                  <br />
                  <em>Engineer what’s next.</em>
                </h1>
                <p className="lead">
                  An engineering workspace for synthetic blockchain feature-hash
                  challenges. Develop Python solutions and compete on
                  engineering quality, accuracy and performance.
                </p>
                <div className="actions">
                  <button
                    className="primary large"
                    onClick={() => {
                      setView("auth");
                      setMode("signup");
                    }}
                  >
                    Create an account ↗
                  </button>
                  <button
                    className="outline large"
                    onClick={() => {
                      setView("auth");
                      setMode("signin");
                    }}
                  >
                    Sign in
                  </button>
                </div>
              </div>
              <div className="heroGraphic">
                <span>GP / LAB 001</span>
                <div className="orb">✦</div>
                <div className="between">
                  <span>FEATURE EXTRACTION</span>
                  <span>SHA-256</span>
                </div>
                <div className="signal" />
              </div>
            </section>
            <div className="strip">
              PYTHON ✦ &nbsp; BLOCKCHAIN ✦ &nbsp; BENCHMARKS ✦ &nbsp; RESEARCH
              ENGINEERING ✦
            </div>
            <section className="featureGrid">
              {[
                [
                  "01 // NETWORK",
                  "ERC20",
                  "Ethereum-format synthetic token records.",
                ],
                [
                  "02 // NETWORK",
                  "BEP20",
                  "BNB Smart Chain-format synthetic token records.",
                ],
                [
                  "03 // ENGINEERING",
                  "Live arena",
                  "Shared contest clocks, private drafts and username rankings.",
                ],
              ].map(([k, t, d]) => (
                <article className="panel" key={k}>
                  <div className="eyebrow">{k}</div>
                  <h2>{t}</h2>
                  <p>{d}</p>
                </article>
              ))}
            </section>
          </>
        ) : view === "auth" ? (
          <section className="auth panel">
            <div className="eyebrow">ACCOUNT / ACCESS</div>
            <h1>
              {mode === "signup"
                ? "Join the arena"
                : mode === "verify"
                  ? "Verify your email"
                  : "Welcome back"}
            </h1>
            <form onSubmit={auth}>
              {mode !== "verify" && (
                <label>
                  Username
                  <input
                    autoComplete="username"
                    required
                    value={form.username}
                    onChange={(e) => setField("username", e.target.value)}
                    maxLength={32}
                  />
                </label>
              )}
              {mode !== "signin" && (
                <label>
                  Email
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={form.email}
                    onChange={(e) => setField("email", e.target.value)}
                  />
                </label>
              )}
              {mode !== "verify" ? (
                <label>
                  Password
                  <input
                    type="password"
                    required
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                    value={form.password}
                    onChange={(e) => setField("password", e.target.value)}
                  />
                </label>
              ) : (
                <label>
                  Verification code
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    required
                    maxLength={6}
                    value={form.code}
                    onChange={(e) => setField("code", e.target.value)}
                  />
                </label>
              )}
              <button className="primary large" disabled={busy}>
                {mode === "signup"
                  ? "Create account"
                  : mode === "verify"
                    ? "Verify email"
                    : "Sign in"}
              </button>
            </form>
            <div className="actions">
              <button
                className="ghost"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setMsg("");
                }}
              >
                {mode === "signin" ? "Create an account" : "Back to sign in"}
              </button>
              {mode === "verify" ? (
                <button className="ghost" disabled={busy} onClick={resend}>
                  Resend code
                </button>
              ) : (
                <button className="ghost" onClick={() => setMode("verify")}>
                  Verify account
                </button>
              )}
            </div>
          </section>
        ) : view === "dashboard" ? (
          <>
            <div className="sectionHead">
              <div className="eyebrow">01 // CHALLENGE DIRECTORY</div>
              <h1>
                Developer arena<span className="accent">.</span>
              </h1>
              <p>
                Join a free or paid developer challenge or resume your previous
                work.
              </p>
            </div>
            <div
              className="challengeGrid featureGrid"
              style={{
                gridTemplateColumns:
                  "repeat(auto-fill,minmax(min(100%,300px),1fr))",
                gap: 24,
              }}
            >
              {contests.length === 0 && (
                <article className="panel">
                  <h2>No contests scheduled</h2>
                  <p>
                    An administrator must create a contest before participants
                    can join.
                  </p>
                </article>
              )}
              {contests.map((c) => {
                const state = c.ended
                  ? "Ended"
                  : c.paused_at
                    ? "Paused"
                    : clock < Date.parse(c.starts_at)
                      ? "Scheduled"
                      : clock >= Date.parse(c.ends_at)
                        ? "Ended"
                        : "Open";
                const full =
                  c.max_participants != null &&
                  c.joined_count + c.reserved_count >= c.max_participants;
                return (
                  <article
                    className="panel roomCard challengeCard"
                    style={{
                      minHeight: 300,
                      display: "flex",
                      flexDirection: "column",
                      gap: 16,
                    }}
                    key={c.id}
                  >
                    <div className="between">
                      <span className="eyebrow">CONTEST / LAB</span>
                      <span
                        className={"pill " + (state === "Open" ? "live" : "")}
                      >
                        {state}
                      </span>
                    </div>
                    <h2>{c.title}</h2>
                    <p>
                      Starts {utc(c.starts_at)}
                      <br />
                      Ends {utc(c.ends_at)}
                      <br />
                      Seats: {c.joined_count} /{" "}
                      {c.max_participants ?? "Unlimited"}
                      {c.reserved_count > 0 &&
                        ` · ${c.reserved_count} reserved`}
                    </p>
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        flexWrap: "wrap",
                        marginBottom: 12,
                      }}
                    >
                      {c.payment_options?.length ? (
                        c.payment_options.map((a) => (
                          <span
                            key={a.key}
                            className="pill"
                            style={{
                              border: "1px solid var(--line)",
                              borderRadius: 8,
                              padding: "6px 10px",
                              overflowWrap: "anywhere",
                            }}
                          >
                            Ticket · {a.amount} {a.symbol} ({a.network})
                          </span>
                        ))
                      ) : (
                        <span className="pill">Free entry</span>
                      )}
                    </div>
                    <button
                      style={{ marginTop: "auto", width: "100%" }}
                      className="primary"
                      disabled={
                        busy ||
                        (!c.joined &&
                          !c.has_payment &&
                          (state !== "Open" || full))
                      }
                      onClick={() => select(c)}
                    >
                      {c.joined
                        ? state === "Ended"
                          ? "View results"
                          : "Resume challenge"
                        : c.has_payment
                          ? "Payment status"
                          : full
                            ? "Room full"
                            : "Join challenge"}{" "}
                      ↗
                    </button>
                  </article>
                );
              })}
            </div>
          </>
        ) : view === "support" ? (
          <section className="auth panel">
            <div className="eyebrow">02 // SUPPORT</div>
            <h1>How can we help?</h1>
            <p>
              Send a message to{" "}
              <a href="mailto:contact@globalpartners.business">
                contact@globalpartners.business
              </a>
              .
            </p>
            <form onSubmit={sendSupport}>
              <label>
                Subject
                <input
                  required
                  maxLength={120}
                  value={support.subject}
                  onChange={(e) =>
                    setSupport((s) => ({ ...s, subject: e.target.value }))
                  }
                />
              </label>
              <label>
                Message
                <textarea
                  required
                  rows={6}
                  maxLength={4000}
                  value={support.message}
                  onChange={(e) =>
                    setSupport((s) => ({ ...s, message: e.target.value }))
                  }
                />
              </label>
              <button className="primary" disabled={busy}>
                Send message ↗
              </button>
            </form>
          </section>
        ) : view === "room" && info ? (
          <>
            <div className="between roomHead">
              <div>
                <div className="eyebrow">CONTEST WORKSPACE</div>
                <h1>{info.contest.title}</h1>
                <p>
                  {open
                    ? "Shared contest deadline"
                    : info.contest.paused_at
                      ? "Contest paused — timer frozen"
                      : "Contest closed or not yet open"}
                </p>
              </div>
              <div className="timer">
                <span className="eyebrow">TIME REMAINING</span>
                <strong>{timer}</strong>
              </div>
            </div>
            <div className="progress" aria-label="Time remaining">
              <div
                style={{
                  width: Math.min(100, (remaining / duration) * 100) + "%",
                }}
              />
            </div>
            <div className="workspace">
              <div>
                <section className="panel instructions">
                  <div className="eyebrow">PROBLEM / 01</div>
                  <h2>{info.contest.title}</h2>
                  <p style={{ whiteSpace: "pre-wrap" }}>{info.description}</p>
                  <p className="muted">
                    Run Code displays your Python output locally. Submit
                    Solution records your code and execution metrics on the
                    server. The organizer reviews accuracy, speed, memory
                    efficiency and solution quality.
                  </p>
                </section>
                <section className="panel editor">
                  <div className="between editorbar">
                    <span>solution.py · Python</span>
                    <span className="muted" role="status">
                      {saveStatus}
                    </span>
                  </div>
                  <Editor
                    height="390px"
                    language="python"
                    theme="vs-dark"
                    value={code}
                    onChange={(v) => {
                      const next = v || "";
                      draft.current.latest = next;
                      setCode(next);
                      setSaveStatus("Unsaved changes");
                    }}
                    options={{
                      readOnly: !open || busy,
                      minimap: { enabled: false },
                      fontSize: 14,
                      automaticLayout: true,
                      scrollBeyondLastLine: false,
                    }}
                  />
                  <div className="actions editorbar">
                    <button
                      className="primary"
                      disabled={!open || busy}
                      onClick={() => judge("run")}
                    >
                      ▶ Run code
                    </button>
                    <button
                      className="outline"
                      disabled={!open || busy}
                      onClick={() => judge("submit")}
                    >
                      Submit solution
                    </button>
                    <button className="ghost" disabled={!open} onClick={save}>
                      Save draft
                    </button>
                  </div>
                  <div className="editorbar">
                    <label>
                      Optional standard input (stdin)
                      <textarea
                        aria-label="Optional standard input"
                        rows={3}
                        maxLength={20000}
                        value={customInput}
                        disabled={!open || busy}
                        onChange={(e) => setCustomInput(e.target.value)}
                        placeholder="Optional input for local execution"
                        style={{ width: "100%", marginTop: 8 }}
                      />
                    </label>
                  </div>
                </section>
                <section className="panel output">
                  <div className="eyebrow">EXECUTION OUTPUT</div>
                  {busy ? (
                    <p>Working…</p>
                  ) : output ? (
                    <>
                      {!output.local && (
                        <p>
                          {output.status === "pending"
                            ? "Submission saved · Execution pending"
                            : output.status === "complete"
                              ? output.final_score != null
                                ? "Submission reviewed"
                                : "Submission saved · Awaiting review"
                              : "Submission saved · Execution failed"}
                          {output.runtime_ms != null &&
                            ` · ${output.runtime_ms} ms`}
                          {output.memory_kb != null &&
                            ` · ${output.memory_kb} KB`}
                          {output.final_score != null &&
                            ` · Score ${output.final_score}/100`}
                        </p>
                      )}
                      <pre>{output.output}</pre>
                    </>
                  ) : (
                    <p className="muted">Run your code to see output here.</p>
                  )}
                </section>
              </div>
              <aside className="panel leaderboard">
                <div className="eyebrow">
                  <span className="dot" /> LIVE RANKING
                </div>
                <h2>Leaderboard</h2>
                {info.leaderboard.map((row, i) => (
                  <div className="rank" key={row.username}>
                    <span>
                      {row.score != null ? String(i + 1).padStart(2, "0") : "—"}
                    </span>
                    <strong>{row.username}</strong>
                    <small>
                      {row.score != null ? `${row.score}/100` : "Unreviewed"}
                      {row.username === user.username ? " · YOU" : ""}
                    </small>
                  </div>
                ))}
                {info.finalized && (
                  <button
                    className="outline"
                    onClick={() =>
                      setModal({ type: "winner", winner: info.winner })
                    }
                  >
                    View final result
                  </button>
                )}
                {info.contest.ended && !info.finalized && (
                  <p className="muted">
                    Awaiting organizer review and final results.
                  </p>
                )}
              </aside>
            </div>
          </>
        ) : null}
      </main>
      <footer>
        <span>✦ GLOBALPARTNERS / ENGINEERING LAB</span>
        <a href="mailto:contact@globalpartners.business">
          contact@globalpartners.business
        </a>
      </footer>
      {modal?.type === "join" && (
        <Modal title="Join contest" close={() => setModal(null)}>
          <p>
            This room is free. Enter a public EVM wallet address for your
            participant record. Never enter a private key, recovery phrase or
            password. No payment is required.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              enter(modal.contest, true);
            }}
          >
            <label>
              Public wallet address
              <input
                placeholder="0x…"
                required
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                maxLength={42}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />{" "}
              I agree that my username and winning submission may be displayed
              to participants.
            </label>
            {msg && <p role="alert">{msg}</p>}
            <button className="primary" disabled={busy}>
              Continue ↗
            </button>
          </form>
        </Modal>
      )}
      {modal?.type === "paidJoin" && (
        <Modal title="Paid contest entry" close={() => setModal(null)}>
          <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
            <PaidJoin
              contest={modal.contest}
              onConfirmed={() => enter(modal.contest, false, true)}
            />
          </div>
        </Modal>
      )}
      {modal?.type === "notice" && (
        <Modal
          title={modal.first ? "Welcome to the arena" : "Welcome back"}
          close={() => setModal(null)}
        >
          {modal.paid && (
            <p role="status">Payment confirmed. Your entry is registered.</p>
          )}
          <p>
            {modal.first
              ? "Your entry is registered. The shared server clock determines the deadline."
              : "Your previous draft has been restored from the online database."}
          </p>
          <p>
            No wallet secrets or personal information should appear in
            submissions.
          </p>
          <button className="primary" onClick={() => setModal(null)}>
            Enter workspace ↗
          </button>
        </Modal>
      )}
      {modal?.type === "winner" && (
        <Modal title="Contest results" close={() => setModal(null)}>
          {modal.winner ? (
            <>
              <div className="eyebrow">FIRST PLACE</div>
              <h1 className="accent">{modal.winner.username}</h1>
              <p>Winning submission · Score {modal.winner.score}/100</p>
              <pre className="winningCode">
                {modal.winner.code || "Code unavailable"}
              </pre>
            </>
          ) : (
            <p>No qualifying reviewed submission was selected.</p>
          )}
          <button className="primary" onClick={() => setModal(null)}>
            Close
          </button>
        </Modal>
      )}
    </>
  );
}
