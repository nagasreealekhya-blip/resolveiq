import { Templates, escapeHtml, EmailService, smtpConfigured, buildTransport } from "./email.service";

/** Run fn with a temporary environment, always restoring the previous values. */
async function withEnv(env: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { prev[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]!; }
  try { await fn(); } finally { for (const k of Object.keys(env)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]!; } }
}

describe("email templates + service (stream transport in test)", () => {
  it("escapes html in names", () => { expect(escapeHtml("<script>x</script>")).not.toContain("<script>"); });
  it("escapes every dangerous character", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("password reset template contains link", () => { const t = Templates.passwordReset("Asha", "http://localhost:3000/reset-password?token=abc"); expect(t.subject).toContain("reset"); expect(t.text).toContain("token=abc"); });
  it("incident templates name the incident and escape user input", () => {
    const assigned = Templates.incidentAssigned("<b>VPN down</b>", "http://x/incidents/1");
    expect(assigned.subject).toContain("<b>VPN down</b>"); // subject is plain text
    expect(assigned.html).toContain("&lt;b&gt;VPN down&lt;/b&gt;");
    const status = Templates.incidentStatus("Printer", "RESOLVED", "http://x/2");
    expect(status.subject).toContain("RESOLVED");
    expect(status.text).toContain("Printer is now RESOLVED");
    const generic = Templates.generic("Hi", "");
    expect(generic.text).toBe("Hi\n");
    expect(generic.html).toContain("<b>Hi</b>");
  });
  it("send works via stream transport with retries path", async () => {
    const svc = new EmailService(); const r = await svc.sendTemplate("user@example.com", Templates.generic("Hello", "Body text"));
    expect(r.sent).toBe(true);
  });

  it("smtpConfigured requires both host and from", async () => {
    await withEnv({ SMTP_HOST: undefined, SMTP_FROM: undefined }, () => expect(smtpConfigured()).toBe(false));
    await withEnv({ SMTP_HOST: "smtp.x", SMTP_FROM: undefined }, () => expect(smtpConfigured()).toBe(false));
    await withEnv({ SMTP_HOST: "smtp.x", SMTP_FROM: "a@b.c" }, () => expect(smtpConfigured()).toBe(true));
  });

  it("buildTransport picks the stream transport in tests and a real SMTP transport outside", async () => {
    await withEnv({ SMTP_HOST: "smtp.example.com", SMTP_FROM: "a@b.c" }, () => {
      expect((buildTransport() as any).options.streamTransport).toBe(true); // NODE_ENV=test under Jest
    });
    await withEnv({ NODE_ENV: "development", SMTP_HOST: "smtp.example.com", SMTP_FROM: "a@b.c", SMTP_PORT: "2525", SMTP_SECURE: "true", SMTP_USER: "u", SMTP_PASS: "p" }, () => {
      const t: any = buildTransport();
      expect(t.options.host).toBe("smtp.example.com");
      expect(t.options.port).toBe(2525);
      expect(t.options.secure).toBe(true);
      expect(t.options.auth).toMatchObject({ user: "u", pass: "p" });
    });
    await withEnv({ NODE_ENV: "development", SMTP_HOST: "smtp.example.com", SMTP_FROM: "a@b.c", SMTP_USER: undefined }, () => {
      expect((buildTransport() as any).options.auth).toBeUndefined();
    });
  });

  it("skips sending when SMTP is not configured outside tests", async () => {
    await withEnv({ NODE_ENV: "development", SMTP_HOST: undefined, SMTP_FROM: undefined }, async () => {
      const r = await new EmailService().send("u@x", "s", "t");
      expect(r).toEqual({ sent: false, skipped: true });
    });
  });

  it("retries a flaky transport and succeeds", async () => {
    jest.useFakeTimers();
    try {
      const svc = new EmailService();
      const sendMail = jest.fn().mockRejectedValueOnce(new Error("flaky")).mockResolvedValueOnce({ messageId: "m1" });
      (svc as any).transport = { sendMail };
      const p = svc.send("u@x", "s", "t");
      await jest.runAllTimersAsync();
      await expect(p).resolves.toEqual({ sent: true });
      expect(sendMail).toHaveBeenCalledTimes(2);
    } finally { jest.useRealTimers(); }
  });

  it("gives up after three failed attempts and returns the error", async () => {
    jest.useFakeTimers();
    try {
      const svc = new EmailService();
      const sendMail = jest.fn().mockRejectedValue(new Error("smtp down"));
      (svc as any).transport = { sendMail };
      const p = svc.send("u@x", "s", "t");
      await jest.runAllTimersAsync();
      await expect(p).resolves.toEqual({ sent: false, error: "smtp down" });
      expect(sendMail).toHaveBeenCalledTimes(3);
    } finally { jest.useRealTimers(); }
  });
});
