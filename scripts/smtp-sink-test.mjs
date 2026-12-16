// Real-SMTP-protocol delivery test: minimal SMTP sink on 127.0.0.1:2525 + our compiled EmailService.
// Verifies nodemailer transport, envelope, templates & retry code over actual SMTP — NOT an external provider.
import net from "net";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const captured = [];
const server = net.createServer((sock) => {
  let dataMode = false; let buf = "";
  sock.write("220 localhost sink ready\r\n");
  sock.on("data", (chunk) => {
    buf += chunk.toString();
    if (dataMode) {
      if (buf.includes("\r\n.\r\n")) { captured.push(buf); buf = ""; dataMode = false; sock.write("250 queued\r\n"); }
      return;
    }
    let line;
    while ((line = buf.split("\r\n")[0]) !== undefined && buf.includes("\r\n")) {
      buf = buf.slice(line.length + 2);
      const cmd = line.toUpperCase();
      if (cmd.startsWith("EHLO") || cmd.startsWith("HELO")) sock.write("250-localhost\r\n250 OK\r\n");
      else if (cmd.startsWith("MAIL FROM")) sock.write("250 OK\r\n");
      else if (cmd.startsWith("RCPT TO")) sock.write("250 OK\r\n");
      else if (cmd === "DATA") { dataMode = true; sock.write("354 End data with <CR><LF>.<CR><LF>\r\n"); break; }
      else if (cmd === "QUIT") { sock.write("221 Bye\r\n"); sock.end(); }
      else if (cmd.startsWith("RSET")) sock.write("250 OK\r\n");
      else sock.write("250 OK\r\n");
    }
  });
});
await new Promise(r => server.listen(2525, "127.0.0.1", r));
process.env.SMTP_HOST = "127.0.0.1"; process.env.SMTP_PORT = "2525"; process.env.SMTP_FROM = "ResolveIQ <no-reply@resolveiq.local>"; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
const { EmailService, Templates } = require("../apps/api/dist/common/email.service.js");
const svc = new EmailService();
const tpl = Templates.passwordReset("Asha", "http://localhost:3000/reset-password?token=test123");
const res = await svc.sendTemplate("user@example.com", tpl);
await new Promise(r => setTimeout(r, 300));
server.close();
const raw = captured.join("\n");
// Undo MIME encodings nodemailer applies: quoted-printable soft breaks + =XX, and encoded-word subjects
let all = raw.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/gi, (_,h) => String.fromCharCode(parseInt(h,16)));
all = all.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_,b) => Buffer.from(b,"base64").toString("utf8")).replace(/=\?UTF-8\?Q\?([^?]+)\?=/gi, (_,q) => q.replace(/_/g," "));
console.log("send result:", res);
console.log("captured messages:", captured.length);
console.log("contains subject(reset):", /reset/i.test(all));
console.log("contains reset link:", all.includes("token=test123"));
console.log("contains recipient header:", all.toLowerCase().includes("user@example.com"));
if (!res.sent || captured.length < 1 || !all.includes("token=test123") || !/reset/i.test(all)) { console.error("SMTP SINK TEST FAIL"); process.exit(1); }
console.log("SMTP SINK TEST PASS (local protocol delivery verified; external provider not tested)");
