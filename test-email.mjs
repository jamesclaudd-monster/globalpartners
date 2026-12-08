
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd(), true);

console.log("SMTP configuration:", {
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: process.env.SMTP_SECURE,
  user: process.env.SMTP_USER,
  passwordConfigured: Boolean(process.env.SMTP_PASS)
});

try {
  const { sendMail } = await import("./lib/mail.js");

  const result = await sendMail({
    to: "scott.calhoun0432@outlook.com",
    subject: "GlobalPartners SMTP Test",
    text: "This is a test email from GlobalPartners."
  });

  console.log("SUCCESS:", result.messageId);
} catch (error) {
  console.error("ERROR:", error.message);
  console.error("CODE:", error.code);
  console.error("RESPONSE:", error.response);
  console.error("COMMAND:", error.command);
}
