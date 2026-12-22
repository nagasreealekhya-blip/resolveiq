import {
  CONDITION_FIELDS, CONDITION_OPS, PRIORITIES, WORKFLOW_ACTIONS, WORKFLOW_TRIGGERS,
  type WorkflowAction, type WorkflowActionType, type WorkflowCondition, type WorkflowTrigger,
} from "@resolveiq/shared";

export {
  CONDITION_FIELDS, CONDITION_OPS, PRIORITIES, WORKFLOW_ACTIONS, WORKFLOW_TRIGGERS,
  type WorkflowAction, type WorkflowActionType, type WorkflowCondition, type WorkflowTrigger,
};

/**
 * Workflow automation vocabulary (v1.0 Phase 2).
 *
 * A rule is DATA: an allowlisted trigger, declarative conditions and an allowlisted
 * action list. The vocabulary lives in @resolveiq/shared so the API and the admin UI
 * validate/build the same options. There is deliberately no expression language and
 * no JavaScript evaluation - anything outside these lists is rejected when the rule is saved.
 */

/** Hard safety limits, enforced at save time and at execution time. */
export const MAX_ACTIONS = 10;
export const MAX_CONDITIONS = 10;
export const MAX_ATTEMPTS = 3;
export const MAX_DEPTH = 3;

export type WorkflowDefinition = { trigger: string; conditions?: unknown; actions: unknown };

/**
 * Validate a rule definition against the allowlists. Returns human-readable
 * errors (empty = valid). Pure, so the API and the executor share one rule.
 */
export function validateWorkflowDefinition(def: WorkflowDefinition): string[] {
  const errors: string[] = [];
  if (!WORKFLOW_TRIGGERS.includes(def.trigger as any)) errors.push(`trigger must be one of: ${WORKFLOW_TRIGGERS.join(", ")}`);

  const conditions = def.conditions ?? [];
  if (!Array.isArray(conditions)) errors.push("conditions must be an array");
  else {
    if (conditions.length > MAX_CONDITIONS) errors.push(`at most ${MAX_CONDITIONS} conditions`);
    conditions.forEach((c: any, i: number) => {
      if (!c || typeof c !== "object") return errors.push(`condition ${i}: must be an object`);
      if (!CONDITION_FIELDS.includes(c.field)) errors.push(`condition ${i}: field must be one of: ${CONDITION_FIELDS.join(", ")}`);
      if (!CONDITION_OPS.includes(c.op)) errors.push(`condition ${i}: op must be one of: ${CONDITION_OPS.join(", ")}`);
      if (c.op === "in" && !Array.isArray(c.value)) errors.push(`condition ${i}: "in" needs an array value`);
      if (c.op === "eq" && c.value === undefined) errors.push(`condition ${i}: "eq" needs a value`);
    });
  }

  const actions = def.actions;
  if (!Array.isArray(actions) || !actions.length) errors.push("actions must be a non-empty array");
  else {
    if (actions.length > MAX_ACTIONS) errors.push(`at most ${MAX_ACTIONS} actions`);
    actions.forEach((a: any, i: number) => {
      if (!a || typeof a !== "object") return errors.push(`action ${i}: must be an object`);
      if (!WORKFLOW_ACTIONS.includes(a.type)) errors.push(`action ${i}: type must be one of: ${WORKFLOW_ACTIONS.join(", ")}`);
      if (a.params !== undefined && (typeof a.params !== "object" || Array.isArray(a.params) || a.params === null)) errors.push(`action ${i}: params must be an object`);
      if (a.type === "assign_team" && typeof a.params?.teamId !== "string") errors.push(`action ${i}: assign_team needs params.teamId`);
      if (a.type === "set_priority" && !PRIORITIES.includes(a.params?.priority)) errors.push(`action ${i}: set_priority needs params.priority (${PRIORITIES.join("/")})`);
      if (a.type === "send_email" && (typeof a.params?.to !== "string" || typeof a.params?.subject !== "string")) errors.push(`action ${i}: send_email needs params.to and params.subject`);
      if (a.type === "audit_event" && typeof a.params?.message !== "string") errors.push(`action ${i}: audit_event needs params.message`);
    });
  }
  return errors;
}

/** Does the event context satisfy every condition? Missing fields never match eq/in. */
export function matchesConditions(conditions: unknown, context: Record<string, unknown>): boolean {
  const list = Array.isArray(conditions) ? conditions as WorkflowCondition[] : [];
  return list.every(c => {
    const actual = context[c.field];
    if (c.op === "exists") return actual !== undefined && actual !== null && actual !== "";
    if (actual === undefined || actual === null) return false;
    if (c.op === "eq") return String(actual) === String(c.value);
    if (c.op === "in") return Array.isArray(c.value) && (c.value as unknown[]).map(String).includes(String(actual));
    return false;
  });
}
