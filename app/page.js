"use client";
import {RewardBadge} from "./components/Brand.js";
import {ActionButton,Surface} from './components/MaterialUI.js';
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
      <Surface component="section"
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="between">
          <h2>{title}</h2>
          {close && (
            <ActionButton className="ghost" onClick={close} aria-label="Close">
              ×
            </ActionButton>
          )}
        </div>
        {children}
      </Surface>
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
    [confirmPassword, setConfirmPassword] = useState(""),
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
      if (mode === "forgot" || mode === "reset") {
        if (mode === "reset" && form.password !== confirmPassword) throw new Error("Passwords do not match.");
        const r = await api(mode === "forgot" ? "password-reset/request" : "password-reset/confirm", {email:form.email, ...(mode === "reset" ? {code:form.code,password:form.password,confirmPassword} : {})});
        setMode(mode === "forgot" ? "reset" : "signin");
        setForm(prev => ({...prev,password:"",code:""}));
        setConfirmPassword("");
        setMsg(r.message);
        return;
      }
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
          <ActionButton
            className="brand"
            onClick={() => go(user ? "dashboard" : "home")}
          >
            <img className="gb-logo" src="/brand/wordmark.webp" alt="globalbusiness.work — Ideas without borders" width={529} height={221}/>
          </ActionButton>
          <nav>
            {user ? (
              <>
                <ActionButton onClick={() => go("dashboard")}>Challenges</ActionButton>
                <ActionButton onClick={() => go("support")}>Support</ActionButton>
                {user.admin && <a href="/admin">Admin</a>}
                <span className="navuser">{user.username}</span>
                <ActionButton className="outline" onClick={logout}>
                  Sign out
                </ActionButton>
              </>
            ) : (
              <>
                <a href="mailto:contact@globalpartners.business">Contact</a>
                <ActionButton
                  onClick={() => {
                    setView("auth");
                    setMode("signin");
                    setMsg("");
                  }}
                >
                  Sign in
                </ActionButton>
                <ActionButton
                  className="primary"
                  onClick={() => {
                    setView("auth");
                    setMode("signup");
                    setMsg("");
                  }}
                >
                  Join the arena ↗
                </ActionButton>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className={`participant-main view-${view}`}>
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
            <ActionButton
              className="ghost"
              onClick={() => setMsg("")}
              aria-label="Dismiss"
            >
              ×
            </ActionButton>
          </div>
        )}
        {!loaded ? (
          <div className="panel">Loading GlobalBusiness…</div>
        ) : view === "home" ? (
          <>
            <Surface component="section" className="hero">
              <div>
                <div className="eyebrow">
                  <span className="dot" /> THE INDEPENDENT TALENT ARENA
                </div>
                <h1>
                  Great work deserves
                  <br />
                  <em> a bigger stage.</em>
                </h1>
                <p className="lead">
                  A competition platform for independent talent. Explore challenges, put your skills to work and see how your submission measures up. Current contests use a Python workspace.
                </p>
                <div className="actions">
                  <ActionButton
                    className="primary large"
                    onClick={() => {
                      setView("auth");
                      setMode("signup");
                    }}
                  >
                    Create an account ↗
                  </ActionButton>
                  <ActionButton
                    className="outline large"
                    onClick={() => {
                      setView("auth");
                      setMode("signin");
                    }}
                  >
                    Sign in
                  </ActionButton>
                </div>
              </div>
              <img src="/brand/hero.webp" alt="globalbusiness.work — Connect, Collaborate, Grow" width={448} height={235} style={{display:"block",width:"100%",height:"auto",alignSelf:"center",borderRadius:16}} />
            </Surface>
            <section className="discipline-section">
              <div className="section-intro"><div><div className="eyebrow">THE COMMUNITY</div><h2>Different skills. One ambition.</h2></div><p>Built around the spirit of independent talent. Available challenges are listed in the arena.</p></div>
              <div className="discipline-grid">
                {[["01","Engineering","Build and solve.","⌘"],["02","Writing","Find the right words.","Aa"],["03","Design","Make ideas visible.","◈"],["04","Freelance","Bring your craft.","✳"]].map(([n,t,d,g])=><Surface component="article" className="discipline-card" key={n}><div className="discipline-top"><span>{n}</span><span className="discipline-glyph" aria-hidden="true">{g}</span></div><h3>{t}</h3><p>{d}</p></Surface>)}
              </div>
            </section>
            <section className="journey"><div><div className="eyebrow">HOW IT WORKS</div><h2>From challenge to result.</h2></div><div className="journey-steps">{[["01","Choose a challenge"],["02","Create your submission"],["03","See the results"]].map(([n,t])=><div key={n}><span>{n}</span><strong>{t}</strong></div>)}</div></section>
          </>
        ) : view === "auth" ? (
          <Surface component="section" className="auth panel">
            <div className="eyebrow">ACCOUNT / ACCESS</div>
            <h1>
              {mode === "signup"
                ? "Join the arena"
                : mode === "verify"
                  ? "Verify your email"
                  : mode === "forgot" ? "Forgot password?" : mode === "reset" ? "Reset your password" : "Welcome back"}
            </h1>
            <form onSubmit={auth}>
              {(mode === "signin" || mode === "signup") && (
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
              {(mode === "signin" || mode === "signup" || mode === "reset") && (
                <label>
                  Password
                  <input
                    type="password"
                    required
                    autoComplete={
                      mode === "signin" ? "current-password" : "new-password"
                    }
                    minLength={mode === "signin" ? undefined : 10}
                    maxLength={128}
                    value={form.password}
                    onChange={(e) => setField("password", e.target.value)}
                  />
                </label>
              )}
              {mode === "reset" && <label>Confirm new password<input type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>}
              {(mode === "verify" || mode === "reset") && (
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
              <ActionButton className="primary large" disabled={busy}>
                {mode === "signup"
                  ? "Create account"
                  : mode === "verify"
                    ? "Verify email"
                    : mode === "forgot" ? "Send reset code" : mode === "reset" ? "Reset password" : "Sign in"}
              </ActionButton>
            </form>
            <div className="actions">
              {mode === "signin" && <ActionButton type="button" className="ghost" disabled={busy} onClick={()=>{setMode("forgot");setForm(prev=>({...prev,password:"",code:""}));setConfirmPassword("");setMsg("");}}>Forgot password?</ActionButton>}
              {mode === "reset" && <ActionButton type="button" className="ghost" disabled={busy} onClick={()=>{setMode("forgot");setForm(prev=>({...prev,password:"",code:""}));setConfirmPassword("");setMsg("");}}>Request another code</ActionButton>}
              <ActionButton
                className="ghost"
                disabled={busy}
                onClick={() => {
                  setForm(prev=>({...prev,password:"",code:""}));setConfirmPassword("");
                  setMode(mode === "signin" ? "signup" : "signin");
                  setMsg("");
                }}
              >
                {mode === "signin" ? "Create an account" : "Back to sign in"}
              </ActionButton>
              {mode === "verify" ? (
                <ActionButton className="ghost" disabled={busy} onClick={resend}>
                  Resend code
                </ActionButton>
              ) : (mode === "signin" || mode === "signup") ? (
                <ActionButton className="ghost" onClick={() => setMode("verify")}>
                  Verify account
                </ActionButton>
              ) : null}
            </div>
          </Surface>
        ) : view === "dashboard" ? (
          <>
            <div className="sectionHead dashboard-banner">
              <div className="eyebrow">YOUR COMPETITION SPACE</div>
              <h1>
                Explore challenges<span className="accent">.</span>
              </h1>
              <p>
                Find your next contest or pick up where you left off.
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
                <Surface component="article" className="panel">
                  <div className="empty-symbol" aria-hidden="true">✳</div><h2>No contests scheduled</h2>
                  <p>
                    New challenges will appear here when they are scheduled.
                  </p>
                </Surface>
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
                  <Surface component="article"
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
                      <span className="eyebrow">CHALLENGE</span>
                      <span
                        className={"pill " + (state === "Open" ? "live" : "")}
                      >
                        {state}
                      </span>
                    </div>
                    <h2>{c.title}</h2>
                    <RewardBadge value={c.reward_label}/>
                    <p className="contest-meta">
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
                    <ActionButton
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
                    </ActionButton>
                  </Surface>
                );
              })}
            </div>
          </>
        ) : view === "support" ? (
          <Surface component="section" className="auth panel">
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
              <ActionButton className="primary" disabled={busy}>
                Send message ↗
              </ActionButton>
            </form>
          </Surface>
        ) : view === "room" && info ? (
          <>
            <div className="between roomHead">
              <div>
                <div className="eyebrow">CONTEST WORKSPACE</div>
                <h1>{info.contest.title}</h1><RewardBadge value={info.contest.reward_label}/>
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
                <Surface component="section" className="panel instructions">
                  <div className="eyebrow">PROBLEM / 01</div>
                  <h2>{info.contest.title}</h2>
                  <p style={{ whiteSpace: "pre-wrap" }}>{info.description}</p>
                  <p className="muted">
                    Run Code displays your Python output locally. Submit
                    Solution records your code and execution metrics on the
                    server. The organizer reviews accuracy, speed, memory
                    efficiency and solution quality.
                  </p>
                </Surface>
                <Surface component="section" className="panel editor">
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
                    <ActionButton
                      className="primary"
                      disabled={!open || busy}
                      onClick={() => judge("run")}
                    >
                      ▶ Run code
                    </ActionButton>
                    <ActionButton
                      className="outline"
                      disabled={!open || busy}
                      onClick={() => judge("submit")}
                    >
                      Submit solution
                    </ActionButton>
                    <ActionButton className="ghost" disabled={!open} onClick={save}>
                      Save draft
                    </ActionButton>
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
                </Surface>
                <Surface component="section" className="panel output">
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
                </Surface>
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
                  <ActionButton
                    className="outline"
                    onClick={() =>
                      setModal({ type: "winner", winner: info.winner })
                    }
                  >
                    View final result
                  </ActionButton>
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
        <span><img className="gb-logo" src="/brand/wordmark.webp" alt="globalbusiness.work — Ideas without borders" width={529} height={221}/> · Independent talent arena</span>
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
            <ActionButton className="primary" disabled={busy}>
              Continue ↗
            </ActionButton>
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
          <ActionButton className="primary" onClick={() => setModal(null)}>
            Enter workspace ↗
          </ActionButton>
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
          <ActionButton className="primary" onClick={() => setModal(null)}>
            Close
          </ActionButton>
        </Modal>
      )}
    </>
  );
}
