import { addBusinessMinutes, slaDeadlines } from "./helpers";
import { TRANSITIONS } from "./helpers";
describe("SLA calculations",()=>{
  it("adds calendar minutes when business hours off",()=>{ const d=addBusinessMinutes(new Date("2026-01-05T10:00:00"),60,false); expect(d.getHours()).toBe(11); });
  it("skips weekend for business hours",()=>{ // Fri 2026-01-02 17:00 + 120 business mins -> Mon 10:00
    const d=addBusinessMinutes(new Date("2026-01-02T17:00:00"),120,true); expect(d.getDay()).toBe(1); expect(d.getHours()).toBe(10); });
  it("slaDeadlines returns both",()=>{ const r=slaDeadlines({responseMinutes:15,resolutionMinutes:60,businessHoursOnly:false},new Date("2026-01-05T10:00:00")); expect(r.responseDueAt?.getMinutes()).toBe(15); expect(r.resolutionDueAt?.getHours()).toBe(11); });
});
describe("incident transitions",()=>{ it("OPEN cannot jump to RESOLVED",()=>{ expect(TRANSITIONS.OPEN).not.toContain("RESOLVED"); expect(TRANSITIONS.IN_PROGRESS).toContain("RESOLVED"); }); });
