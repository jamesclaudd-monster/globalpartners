import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { q, tx, limit } from "../../../lib/db.js";
import {
  token,
  digest,
  otp,
  otpHash,
  hashPassword,
  verifyPassword,
  validWallet,
  validId,
} from "../../../lib/security.js";
import { sendMail, sendVerification } from "../../../lib/mail.js";
import { description, starter, scoreReview } from "../../../lib/challenge.js";
import { grade } from "../../../lib/judge.js";
import {
  ACTIVE,
  ENDED,
  catalog,
  walletSettings,
  saveWallet,
  makeOptions,
  counts,
  admitFree,
  quote,
  authorize,
  attach,
  myPayments,
  checkOwned,
} from "../../../lib/payments.js";
import {
  passwordMatches,
  createPaymentUnlock,
  validPaymentUnlock,
} from "../../../lib/payment-settings.js";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  throw e;
}
function str(v, n) {
  return typeof v === "string" && v.length <= n ? v : "";
}
function rewardLabel(v) {
  if (v === undefined) return "";
  if (typeof v !== "string" || v.length > 100 || /[\r\n]/.test(v)) fail("Reward must be a single line of up to 100 characters.");
  return v.trim();
}
const one = async (sql, args) => (await q(sql, args)).rows[0];
const emailOK = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
async function user(req) {
  const t = req.cookies.get("gp_session")?.value;
  if (!t) return null;
  return one(
    "SELECT u.id,u.username,u.email FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.verified",
    [digest(t)],
  );
}
async function verification(u) {
  const code = otp();
  await q(
    `INSERT INTO verification_codes(user_id,code_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0,sent_at=now()`,
    [u.id, otpHash(u.id, code)],
  );
  await sendVerification(u.email, code);
}
const activeSQL = ACTIVE;
const isAdmin = (u) =>
  !!u &&
  String(process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .includes(u.id);
const ranksSQL = `SELECT u.username,e.user_id,b.final_score,b.runtime_ms,b.memory_kb,b.created_at,b.code,e.publish_consent FROM entries e JOIN users u ON u.id=e.user_id LEFT JOIN LATERAL (SELECT final_score,runtime_ms,memory_kb,created_at,code FROM submissions WHERE contest_id=e.contest_id AND user_id=e.user_id AND kind='submit' AND evaluation_mode='open' AND status='complete' AND reviewed_at IS NOT NULL ORDER BY final_score DESC,created_at ASC,id ASC LIMIT 1) b ON true WHERE e.contest_id=$1 ORDER BY b.final_score DESC NULLS LAST,b.created_at ASC NULLS LAST,e.joined_at ASC,u.username ASC`;
async function adminDispatch(path, post, b, u, sessionBinding) {
  if (!isAdmin(u)) fail("Administrator access required.", 403);
  if (path === "admin/activity" && !post) {
    const {rows: rooms}=await q(`SELECT id,title,CASE WHEN (${ENDED}) THEN 'Ended' WHEN paused_at IS NOT NULL THEN 'Paused' WHEN (${ACTIVE}) THEN 'Open' ELSE 'Scheduled' END AS status FROM contests WHERE archived_at IS NULL`);
    const {rows: reviews}=await q(`SELECT s.id,s.contest_id,c.title,u.username,s.created_at FROM submissions s JOIN contests c ON c.id=s.contest_id JOIN users u ON u.id=s.user_id WHERE s.kind='submit' AND s.evaluation_mode='open' AND s.status='complete' AND s.reviewed_at IS NULL AND c.archived_at IS NULL ORDER BY s.created_at DESC`);
    return reply({rooms,reviews,account:u.id});
  }

  if (path === "admin/payment-settings/unlock" && post) {
    await limit("payment-unlock-admin:" + u.id, 8, 900);
    await limit("payment-unlock-global", 40, 900);
    const secret = process.env.PAYMENT_ADMIN_PASSWORD;
    if (typeof secret !== "string" || secret.length < 24)
      fail(
        "Configure PAYMENT_ADMIN_PASSWORD (at least 24 characters) in .env and restart the server.",
        503,
      );
    if (!passwordMatches(b.password, secret))
      fail("Incorrect payment settings password.", 403);
    // Do not issue an unlock token when the configuration cannot be read.
    const assets = await walletSettings();
    return reply({ ...createPaymentUnlock(sessionBinding, secret), assets });
  }
  if (path === "admin/payment-settings" && !post)
    fail(
      "Payment settings locked. Unlock with your payment settings password.",
      403,
    );
  if (path === "admin/payment-settings" && post) {
    if (!validPaymentUnlock(b.unlockToken, sessionBinding))
      fail("Payment settings locked. Unlock again.", 403);
    await limit("payment-wallet-admin:" + u.id, 8, 900);
    await limit("payment-wallet-global", 40, 900);
    await saveWallet(u, b, sessionBinding);
    return reply({ ok: true, assets: await walletSettings() });
  }
  if (path === "admin/notifications" && !post) {
    const current = await one(
      "SELECT id,kind,title,message,created_at FROM site_notifications WHERE kind='global' ORDER BY created_at DESC,id DESC LIMIT 1",
      [],
    );
    const { rows } = await q(
      "SELECT id,kind,title,message,created_at FROM site_notifications WHERE created_at>=now()-interval '7 days' ORDER BY created_at DESC,id DESC",
    );
    return reply({ global: current || null, history: rows });
  }
  if (path === "admin/notifications" && post) {
    const kind = b.kind,
      title = str(b.title, 120).trim(),
      message = str(b.message, 4000).trim();
    if (
      !["global", "urgent"].includes(kind) ||
      !title ||
      !message ||
      title.includes("\0") ||
      message.includes("\0")
    )
      fail(
        "Enter a title (1–120 characters) and message (1–4,000 characters).",
      );
    await limit("site-notification:" + u.id, 20, 3600);
    const {
      rows: [notice],
    } = await q(
      "INSERT INTO site_notifications(id,kind,title,message,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id,kind,title,message,created_at",
      [randomUUID(), kind, title, message, u.id],
    );
    return reply({ notice }, 201);
  }
  if (path === "admin/contests" && !post) {
    const { rows } = await q(
      `SELECT c.*,(${ACTIVE}) active,(${ENDED}) ended,(SELECT count(*)::int FROM entries WHERE contest_id=c.id) joined_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=c.id AND status='pending' AND expires_at>now()) reserved_count FROM contests c ORDER BY (archived_at IS NOT NULL), starts_at DESC LIMIT 100`,
    );
    return reply({
      contests: rows,
      assets: (await catalog()).map(({ recipient, ...asset }) => asset),
    });
  }
  if (path === "admin/contests" && post) {
    const title = str(b.title, 200).trim(),
      requirements = str(b.requirements, 20000).trim(),
      start = Date.parse(b.starts_at),
      end = Date.parse(b.ends_at),
      capacity = b.max_participants;
    if (
      !title ||
      !requirements ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= Math.max(start, Date.now()) ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 100000
    )
      fail("Enter title, requirements, valid dates and capacity (1–100,000).");
    if (
      typeof b.starter_code !== "string" ||
      b.starter_code.length > 20000 ||
      typeof b.benchmark_input !== "string" ||
      b.benchmark_input.length > 20000
    )
      fail("Invalid room configuration.");
    const options = await makeOptions(b.payment_options),
      terms = str(b.payment_terms, 4000).trim();
    if (options.length && !terms)
      fail("Paid rooms require clear fee, cancellation and refund terms.");
    const id = randomUUID();
    await q(
      `INSERT INTO contests(id,network,title,starts_at,ends_at,max_participants,requirements,starter_code,benchmark_input,payment_options,payment_terms,reward_label) VALUES($1,'GENERAL',$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)`,
      [
        id,
        title,
        new Date(start),
        new Date(end),
        capacity,
        requirements,
        b.starter_code,
        b.benchmark_input,
        JSON.stringify(options),
        terms,
        rewardLabel(b.reward_label),
      ],
    );
    return reply({ id }, 201);
  }
  const [, group, id, action] = path.split("/");
  if (group !== "contests" || !validId(id)) fail("Not found.", 404);
  if (!action && !post) {
    const contest = await one(
      `SELECT *,(${ACTIVE}) active,(${ENDED}) ended FROM contests WHERE id=$1`,
      [id],
    );
    if (!contest) fail("Contest not found.", 404);
    const { rows } = await q(
      `SELECT s.id,s.code,s.runtime_ms,s.memory_kb,s.exit_code,s.output,s.status,s.created_at,s.review_accuracy,s.review_speed,s.review_memory,s.review_quality,s.review_notes,s.final_score,u.username FROM submissions s JOIN users u ON u.id=s.user_id WHERE s.contest_id=$1 AND s.kind='submit' AND s.evaluation_mode='open' ORDER BY s.created_at DESC`,
      [id],
    );
    const payments = (
      await q(
        "SELECT p.*,u.username FROM entry_payments p JOIN users u ON u.id=p.user_id WHERE p.contest_id=$1 ORDER BY p.created_at DESC LIMIT 500",
        [id],
      )
    ).rows;
    return reply({
      contest: {
        ...contest,
        requirements: contest.requirements ?? description,
        starter_code: contest.starter_code ?? starter,
      },
      submissions: rows,
      payments,
      deletionCounts: await one(`SELECT (SELECT count(*)::int FROM entries WHERE contest_id=$1) joined_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=$1 AND status='pending' AND expires_at>now()) reserved_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=$1) payment_count`, [id]),
      hasSubmissions: !!(await one(
        "SELECT 1 FROM submissions WHERE contest_id=$1 AND kind='submit' LIMIT 1",
        [id],
      )),
    });
  }
  if (!post) fail("Not found.", 404);
  return tx(async (c) => {
    const {
      rows: [contest],
    } = await c.query(
      `SELECT *,starts_at>now() AND closed_at IS NULL editable,(${ACTIVE}) active,(${ENDED}) ended FROM contests WHERE id=$1 FOR UPDATE`,
      [id],
    );
    if (!contest) fail("Contest not found.", 404);
    if (contest.archived_at) fail("Room is archived.", 409);
    if (action === "delete") {
      if (!contest.ended) fail("Only ended rooms can be deleted.", 409);
      if (b.confirmation !== contest.title)
        fail("Room confirmation does not match.", 400);
      const {rows: [counts]} = await c.query(`SELECT (SELECT count(*)::int FROM entries WHERE contest_id=$1) joined_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=$1 AND status='pending' AND expires_at>now()) reserved_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=$1) payment_count`, [id]);
      if (counts.joined_count || counts.reserved_count)
        fail("Rooms with participants or active reservations cannot be deleted.", 409);
      if (counts.payment_count) {
        // Retain invoices, transaction claims and late-payment reconciliation.
        await c.query("UPDATE contests SET archived_at=now(),closed_at=COALESCE(closed_at,now()),paused_at=NULL WHERE id=$1", [id]);
        return reply({ok:true, archived:true});
      }
      await c.query("DELETE FROM contests WHERE id=$1", [id]);
      return reply({ok:true, archived:false});
    }
    if (contest.finalized_at) fail("Results are final.", 409);
    if (action === "pause") {
      if (!contest.active) fail("Only an open room can be paused.", 409);
      await c.query("UPDATE contests SET paused_at=now() WHERE id=$1", [id]);
      return reply({ ok: true });
    }
    if (action === "resume") {
      if (!contest.paused_at || contest.closed_at)
        fail("Room is not paused.", 409);
      await c.query(
        "UPDATE contests SET ends_at=ends_at+(now()-paused_at),paused_at=NULL WHERE id=$1",
        [id],
      );
      return reply({ ok: true });
    }
    if (action === "end") {
      if (contest.ended) fail("Room already ended.", 409);
      await c.query(
        "UPDATE contests SET closed_at=now(),paused_at=NULL WHERE id=$1",
        [id],
      );
      return reply({ ok: true });
    }
    if (action === "configure") {
      if (!contest.editable)
        fail("Requirements cannot change once a contest begins.", 409);
      const requirements = str(b.requirements, 20000).trim(),
        title = str(b.title, 200).trim();
      if (
        !requirements ||
        !title ||
        typeof b.starter_code !== "string" ||
        b.starter_code.length > 20000 ||
        typeof b.benchmark_input !== "string" ||
        b.benchmark_input.length > 20000
      )
        fail("Invalid contest configuration.");
      await c.query(
        "UPDATE contests SET title=$2,requirements=$3,starter_code=$4,benchmark_input=$5,reward_label=$6 WHERE id=$1",
        [id, title, requirements, b.starter_code, b.benchmark_input, b.reward_label === undefined ? contest.reward_label : rewardLabel(b.reward_label)],
      );
      return reply({ ok: true });
    }
    if (action === "review") {
      if (
        !validId(b.submission_id) ||
        typeof b.notes !== "string" ||
        b.notes.length > 4000
      )
        fail("Invalid review.");
      let score;
      try {
        score = scoreReview(b);
      } catch (e) {
        fail(e.message);
      }
      const r = await c.query(
        `UPDATE submissions SET review_accuracy=$3,review_speed=$4,review_memory=$5,review_quality=$6,review_notes=$7,final_score=$8,reviewed_at=now(),reviewed_by=$9 WHERE id=$1 AND contest_id=$2 AND evaluation_mode='open' AND kind='submit' AND status='complete'`,
        [
          b.submission_id,
          id,
          b.accuracy,
          b.speed,
          b.memory,
          b.quality,
          b.notes,
          score,
          u.id,
        ],
      );
      if (!r.rowCount) fail("Only completed submissions can be reviewed.", 409);
      return reply({ score });
    }
    if (action === "finalize") {
      if (!contest.ended) fail("Wait until the contest ends.", 409);
      const {
        rows: [pending],
      } = await c.query(
        `SELECT 1 FROM submissions WHERE contest_id=$1 AND evaluation_mode='open' AND kind='submit' AND status='pending' AND created_at>now()-interval '3 minutes' LIMIT 1`,
        [id],
      );
      if (pending) fail("An execution is still pending.", 409);
      await c.query(
        `UPDATE submissions SET status='failed',output='Execution interrupted; source code retained.' WHERE contest_id=$1 AND evaluation_mode='open' AND status='pending'`,
        [id],
      );
      const {
        rows: [unreviewed],
      } = await c.query(
        `SELECT 1 FROM submissions WHERE contest_id=$1 AND evaluation_mode='open' AND kind='submit' AND status='complete' AND reviewed_at IS NULL LIMIT 1`,
        [id],
      );
      if (unreviewed)
        fail("Review all completed submissions before finalizing.", 409);
      await c.query("UPDATE contests SET finalized_at=now() WHERE id=$1", [id]);
      return reply({ ok: true });
    }
    fail("Not found.", 404);
  });
}
async function dispatch(req, path) {
  const post = req.method === "POST";
  let b = {};
  if (post) {
    const origin = process.env.APP_ORIGIN || "http://localhost:3000";
    if (req.headers.get("origin") !== origin)
      fail("Invalid request origin.", 403);
    if (!req.headers.get("content-type")?.includes("application/json"))
      fail("JSON required.", 415);
    const raw = await req.text();
    if (raw.length > 80000) fail("Request too large.", 413);
    try {
      b = JSON.parse(raw);
    } catch {
      fail("Invalid JSON.");
    }
    if (!b || typeof b !== "object" || Array.isArray(b))
      fail("Invalid request.");
  }
  const ip = (req.headers.get("x-forwarded-for") || "local")
    .split(",")[0]
    .trim()
    .slice(0, 100); // configure trusted proxy before public use
  if (path === "signup" && post) {
    const username = str(b.username, 32).trim(),
      email = str(b.email, 254).trim().toLowerCase(),
      password = str(b.password, 128);
    if (
      !/^[a-zA-Z0-9_]{3,32}$/.test(username) ||
      !emailOK(email) ||
      password.length < 10
    )
      fail(
        "Use a 3–32 character username, a valid email and a password of 10+ characters.",
      );
    await limit("signup-ip:" + ip, 10, 3600);
    await limit("signup-email:" + digest(email), 3, 3600);
    const id = randomUUID();
    try {
      await q(
        "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,$4)",
        [id, username, email, await hashPassword(password)],
      );
    } catch (e) {
      if (e.code === "23505")
        fail(
          "Username or email unavailable. Try signing in or resending verification.",
          409,
        );
      throw e;
    }
    try {
      await verification({ id, email });
    } catch (e) {
      console.error("Verification delivery failed", e.code || e.message);
      return reply(
        {
          message:
            "Account created, but email delivery failed. Use Resend after SMTP is configured.",
          delivery: false,
        },
        202,
      );
    }
    return reply(
      {
        message: "Check your email for the verification code.",
        delivery: true,
      },
      201,
    );
  }
  if (path === "resend" && post) {
    const email = str(b.email, 254).trim().toLowerCase();
    if (!emailOK(email)) fail("Enter a valid email.");
    await limit("resend-ip:" + ip, 10, 3600);
    await limit("resend-email:" + digest(email), 3, 600);
    const u = await one(
      "SELECT id,email FROM users WHERE lower(email)=$1 AND NOT verified",
      [email],
    );
    if (u)
      try {
        await verification(u);
      } catch (e) {
        console.error("Resend failed", e.code || e.message);
        fail("Email service is unavailable. Try again later.", 503);
      }
    return reply({
      message: "If this email has an unverified account, a code was sent.",
    });
  }
  if (path === "verify" && post) {
    const email = str(b.email, 254).trim().toLowerCase(),
      code = str(b.code, 6);
    if (!emailOK(email) || !/^\d{6}$/.test(code))
      fail("Enter your email and six-digit code.");
    await limit("verify-ip:" + ip, 30, 600);
    await limit("verify-email:" + digest(email), 12, 600);
    const result = await tx(async (c) => {
      const {
        rows: [r],
      } = await c.query(
        "SELECT v.*,u.verified FROM verification_codes v JOIN users u ON v.user_id=u.id WHERE lower(u.email)=$1 FOR UPDATE OF v",
        [email],
      );
      if (
        !r ||
        r.verified ||
        r.attempts >= 5 ||
        new Date(r.expires_at) <= new Date()
      )
        return false;
      if (otpHash(r.user_id, code) !== r.code_hash) {
        await c.query(
          "UPDATE verification_codes SET attempts=attempts+1 WHERE user_id=$1",
          [r.user_id],
        );
        return false;
      }
      await c.query("UPDATE users SET verified=true WHERE id=$1", [r.user_id]);
      await c.query("DELETE FROM verification_codes WHERE user_id=$1", [
        r.user_id,
      ]);
      return true;
    });
    if (!result) fail("Invalid or expired code. Request another code.");
    return reply({ message: "Email verified. You can sign in." });
  }
  if (path === "password-reset/request" && post) {
    const email = str(b.email, 254).trim().toLowerCase();
    if (!emailOK(email)) fail("Enter a valid email.");
    await limit("reset-request-ip:" + ip, 10, 3600);
    await limit("reset-request-email:" + digest(email), 3, 600);
    const u = await one("SELECT id,email FROM users WHERE lower(email)=$1 AND verified", [email]);
    if (u) {
      const code = otp();
      const hash = otpHash("password-reset:" + u.id, code);
      await q(`INSERT INTO password_reset_codes(user_id,code_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires_at=EXCLUDED.expires_at,attempts=0`, [u.id,hash]);
      try {
        await sendMail({to:u.email,subject:"Your GlobalBusiness password reset code",text:`Your password reset code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email. Never share your code.`});
      } catch (e) {
        await q("DELETE FROM password_reset_codes WHERE user_id=$1 AND code_hash=$2", [u.id,hash]);
        console.error("Password reset delivery failed", e.code || "SMTP error");
      }
    }
    return reply({message:"If a verified account exists, a reset code has been sent. Check your inbox and spam folder."});
  }
  if (path === "password-reset/confirm" && post) {
    const email = str(b.email,254).trim().toLowerCase(), code = str(b.code,6), password = str(b.password,128);
    if (!emailOK(email) || !/^\d{6}$/.test(code) || password.length < 10 || password !== b.confirmPassword)
      fail("Enter a valid email, six-digit code and matching passwords of 10–128 characters.");
    await limit("reset-confirm-ip:" + ip,30,600);
    await limit("reset-confirm-email:" + digest(email),10,600);
    const result = await tx(async c => {
      const {rows:[u]} = await c.query("SELECT id FROM users WHERE lower(email)=$1 AND verified FOR UPDATE",[email]);
      if (!u) return false;
      const {rows:[r]} = await c.query("SELECT * FROM password_reset_codes WHERE user_id=$1 FOR UPDATE",[u.id]);
      if (!r || r.attempts >= 5 || new Date(r.expires_at) <= new Date()) return false;
      if (otpHash("password-reset:" + u.id,code) !== r.code_hash) {
        await c.query("UPDATE password_reset_codes SET attempts=attempts+1 WHERE user_id=$1",[u.id]);
        return false;
      }
      await c.query("UPDATE users SET password_hash=$2 WHERE id=$1",[u.id,await hashPassword(password)]);
      await c.query("DELETE FROM password_reset_codes WHERE user_id=$1",[u.id]);
      await c.query("DELETE FROM sessions WHERE user_id=$1",[u.id]);
      return true;
    });
    if (!result) fail("Invalid or expired reset code. Request another code.");
    const response = reply({message:"Password updated. Sign in with your new password."});
    response.cookies.delete("gp_session");
    return response;
  }
  if (path === "signin" && post) {
    const username = str(b.username, 32).trim().toLowerCase(),
      password = str(b.password, 128);
    await limit("login-ip:" + ip, 40, 600);
    await limit("login-user:" + digest(username), 8, 600);
    const u = await one("SELECT * FROM users WHERE lower(username)=$1", [
      username,
    ]);
    if (!u || !(await verifyPassword(password, u.password_hash)))
      fail("Invalid username or password.", 401);
    if (!u.verified) fail("Verify your email first.", 403);
    const t = token();
    await q(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
      [digest(t), u.id],
    );
    const r = reply({
      user: {
        id: u.id,
        username: u.username,
        email: u.email,
        admin: isAdmin(u),
      },
    });
    r.cookies.set("gp_session", t, {
      httpOnly: true,
      secure: (process.env.APP_ORIGIN || "").startsWith("https:"),
      sameSite: "lax",
      path: "/",
      maxAge: 604800,
    });
    return r;
  }
  if (path === "signout" && post) {
    const t = req.cookies.get("gp_session")?.value;
    if (t) await q("DELETE FROM sessions WHERE token_hash=$1", [digest(t)]);
    const r = reply({ ok: true });
    r.cookies.delete("gp_session");
    return r;
  }
  const u = await user(req);
  if (path === "me" && !post)
    return reply({ user: u ? { ...u, admin: isAdmin(u) } : null });
  if (!u) fail("Sign in first.", 401);
  if (path === "notifications" && !post) {
    // Use one SQL snapshot and a database-clock cursor for online urgent delivery.
    const {
      rows: [result],
    } = await q(
      `WITH latest AS (
    SELECT id,kind,title,message,created_at FROM site_notifications WHERE kind='global' ORDER BY created_at DESC,id DESC LIMIT 1
   ), recent AS (
    SELECT n.id,n.kind,n.title,n.message,n.created_at,(r.user_id IS NOT NULL) AS recorded
    FROM site_notifications n LEFT JOIN site_notification_receipts r ON r.notification_id=n.id AND r.user_id=$1
    WHERE n.created_at>=now()-interval '7 days'
   ) SELECT statement_timestamp() AS now,
    (SELECT to_jsonb(l)||jsonb_build_object('recorded',EXISTS(SELECT 1 FROM site_notification_receipts r WHERE r.notification_id=l.id AND r.user_id=$1)) FROM latest l) AS "global",
    COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC,h.id DESC) FROM recent h),'[]'::jsonb) AS history`,
      [u.id],
    );
    return reply(result);
  }
  if (path === "notifications/receipt" && post) {
    if (!validId(b.id) || !["global", "urgent"].includes(b.kind))
      fail("Invalid notification.");
    const notice = await one(
      "SELECT id FROM site_notifications WHERE id=$1 AND kind=$2",
      [b.id, b.kind],
    );
    if (!notice) fail("Notification not found.", 404);
    // Atomic insert prevents the same urgent alert from opening in multiple tabs/devices.
    const r = await q(
      "INSERT INTO site_notification_receipts(notification_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING notification_id",
      [b.id, u.id],
    );
    return reply({ ok: true, claimed: r.rowCount === 1 });
  }
  if (path.startsWith("admin/"))
    return adminDispatch(
      path,
      post,
      b,
      u,
      JSON.stringify([u.id, digest(req.cookies.get("gp_session").value)]),
    );
  if (path === "contests" && !post) {
    const { rows } = await q(
      `SELECT c.id,c.title,c.reward_label,c.starts_at,c.ends_at,c.paused_at,c.closed_at,c.finalized_at,c.max_participants,c.payment_options,c.payment_terms,(${ACTIVE}) active,(${ENDED}) ended,EXISTS(SELECT 1 FROM entries WHERE contest_id=c.id AND user_id=$1) joined,(SELECT count(*)::int FROM entries WHERE contest_id=c.id) joined_count,(SELECT count(*)::int FROM entry_payments WHERE contest_id=c.id AND status='pending' AND expires_at>now()) reserved_count,EXISTS(SELECT 1 FROM entry_payments WHERE contest_id=c.id AND user_id=$1 AND (tx_hash IS NOT NULL OR authorized_at IS NOT NULL OR status='needs_review' OR expires_at>now())) has_payment FROM contests c WHERE c.archived_at IS NULL ORDER BY c.starts_at DESC LIMIT 100`,
      [u.id],
    );
    return reply({
      contests: rows.map((r) => ({
        ...r,
        payment_options: r.payment_options.map(
          ({ recipient, ...ticket }) => ticket,
        ),
      })),
      now: new Date().toISOString(),
    });
  }
  if (path === "support" && post) {
    const subject = str(b.subject, 120).trim(),
      message = str(b.message, 4000).trim();
    if (!subject || !message) fail("Enter a subject and message.");
    await limit("support:" + u.id, 5, 3600);
    const id = randomUUID();
    await q(
      "INSERT INTO support_messages(id,user_id,subject,message) VALUES($1,$2,$3,$4)",
      [id, u.id, subject, message],
    );
    try {
      await sendMail({
        to: process.env.SUPPORT_TO || "contact@globalpartners.business",
        subject: `GlobalPartners support: ${subject}`,
        text: `From ${u.username} (${u.email})\n\n${message}`,
        replyTo: u.email,
      });
      await q("UPDATE support_messages SET sent_at=now() WHERE id=$1", [id]);
    } catch (e) {
      console.error("Support email failed", e.code || e.message);
      return reply(
        {
          message:
            "Your message was saved, but email delivery failed. Contact support directly.",
          sent: false,
        },
        202,
      );
    }
    return reply({ message: "Support message sent.", sent: true });
  }
  const [group, id, action] = path.split("/");
  if (group !== "contests" || !validId(id)) fail("Not found.", 404);
  const contest = await one(
    `SELECT *,(${ACTIVE}) active,(${ENDED}) ended FROM contests WHERE id=$1`,
    [id],
  );
  if (!contest) fail("Contest not found.", 404);
  let entry = await one(
    "SELECT wallet,code,revision,publish_consent FROM entries WHERE contest_id=$1 AND user_id=$2",
    [id, u.id],
  );
  if (action === "join" && post)
    return reply(await admitFree(id, u, b, starter), 201);
  if (action === "payments" && !post)
    return reply({ payments: await myPayments(id, u) });
  if (action === "quote" && post) {
    await limit("quote:" + u.id, 12, 3600);
    return reply({ invoice: await quote(id, u, b) });
  }
  if (action === "authorize" && post) {
    await limit("authorize:" + u.id, 15, 600);
    if (!validId(b.invoice_id)) fail("Invalid invoice.");
    return reply({ invoice: await authorize(b.invoice_id, u, b) });
  }
  if (action === "attach" && post) {
    await limit("attach:" + u.id, 20, 600);
    if (!validId(b.invoice_id)) fail("Invalid invoice.");
    return reply({ invoice: await attach(b.invoice_id, u, b.tx_hash) });
  }
  if (action === "payment-check" && post) {
    await limit("payment-check:" + u.id, 20, 60);
    if (!validId(b.invoice_id)) fail("Invalid invoice.");
    return reply({ invoice: await checkOwned(b.invoice_id, u, starter) });
  }
  if (!entry) fail("Join this contest first.", 403);
  if (!action && !post) {
    const { rows } = await q(ranksSQL, [id]);
    const finalized = !!contest.finalized_at;
    const winner =
      finalized && Number(rows[0]?.final_score) > 0
        ? {
            username: rows[0].username,
            code: rows[0].publish_consent ? rows[0].code : null,
            score: rows[0].final_score,
          }
        : null;
    const last = await one(
      `SELECT runtime_ms,memory_kb,exit_code,output,status,kind,final_score FROM submissions WHERE contest_id=$1 AND user_id=$2 AND evaluation_mode='open' AND kind='submit' ORDER BY created_at DESC LIMIT 1`,
      [id, u.id],
    );
    const {
      benchmark_input,
      payment_terms,
      payment_options,
      notification,
      ...safeContest
    } = contest;
    return reply({
      contest: safeContest,
      entry,
      description: contest.requirements ?? description,
      leaderboard: rows.map((r) => ({
        username: r.username,
        score: r.final_score,
        runtime_ms: r.runtime_ms,
        memory_kb: r.memory_kb,
      })),
      winner,
      finalized,
      last: last || null,
      now: new Date().toISOString(),
    });
  }
  if (action === "save" && post) {
    if (
      typeof b.code !== "string" ||
      b.code.length > 40000 ||
      !Number.isInteger(b.revision)
    )
      fail("Invalid draft.");
    const r = await q(
      `UPDATE entries SET code=$3,revision=revision+1,saved_at=now() WHERE contest_id=$1 AND user_id=$2 AND revision=$4 AND EXISTS(SELECT 1 FROM contests WHERE id=$1 AND ${activeSQL}) RETURNING revision`,
      [id, u.id, b.code, b.revision],
    );
    if (!r.rowCount)
      fail(
        "Contest closed or draft changed in another tab. Reload before editing.",
        409,
      );
    return reply(r.rows[0]);
  }
  if (action === "submit" && post) {
    if (
      typeof b.code !== "string" ||
      !b.code.trim() ||
      b.code.length > 40000 ||
      Buffer.byteLength(b.code, "utf8") > 100000 ||
      b.code.includes("\0")
    )
      fail("Enter valid Python code (maximum 40,000 characters).");
    await limit("judge:" + u.id, 4, 60);
    const sid = randomUUID();
    const input = await tx(async (c) => {
      const {
        rows: [current],
      } = await c.query(
        `SELECT *,(${ACTIVE}) active FROM contests WHERE id=$1 FOR UPDATE`,
        [id],
      );
      if (!current?.active || current.finalized_at)
        fail("Contest is closed.", 409);
      await c.query(
        `INSERT INTO submissions(id,contest_id,user_id,code,kind,status,evaluation_mode) VALUES($1,$2,$3,$4,'submit','pending','open')`,
        [sid, id, u.id, b.code],
      );
      return current.benchmark_input;
    });
    try {
      const result = await grade(b.code, input);
      const updated = await q(
        `UPDATE submissions SET status=$2,runtime_ms=$3,memory_kb=$4,exit_code=$5,output=$6 WHERE id=$1 AND status='pending' AND created_at>now()-interval '3 minutes'`,
        [
          sid,
          result.status,
          result.runtime_ms,
          result.memory_kb,
          result.exit_code,
          result.output,
        ],
      );
      if (!updated.rowCount) fail("Execution exceeded the deadline.", 503);
      return reply({ ...result, kind: "submit", id: sid });
    } catch (e) {
      await q(
        `UPDATE submissions SET status='failed',output='Execution service unavailable. Source code saved.' WHERE id=$1 AND status='pending'`,
        [sid],
      );
      console.error("Judge error:", e.message);
      return reply({
        kind: "submit",
        status: "failed",
        output: "Execution service unavailable. Source code saved.",
        id: sid,
      });
    }
  }

  fail("Not found.", 404);
}
async function handler(req, { params }) {
  try {
    return await dispatch(req, (await params).path.join("/"));
  } catch (e) {
    if (!e.status) console.error("API error", e.code || e.message);
    return reply(
      {
        error: e.status
          ? e.message
          : "Service unavailable. Check server configuration.",
      },
      e.status || 503,
    );
  }
}
export const GET = handler;
export const POST = handler;
