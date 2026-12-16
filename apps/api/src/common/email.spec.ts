import { Templates, escapeHtml, EmailService } from "./email.service";
describe("email templates + service (stream transport in test)",()=>{
  it("escapes html in names",()=>{ expect(escapeHtml("<script>x</script>")).not.toContain("<script>"); });
  it("password reset template contains link",()=>{ const t=Templates.passwordReset("Asha","http://localhost:3000/reset-password?token=abc"); expect(t.subject).toContain("reset"); expect(t.text).toContain("token=abc"); });
  it("send works via stream transport with retries path",async()=>{
    const svc=new EmailService(); const r=await svc.sendTemplate("user@example.com", Templates.generic("Hello","Body text"));
    expect(r.sent).toBe(true);
  });
});
