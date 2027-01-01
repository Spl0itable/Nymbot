const MILLI_PER_CREDIT = 1000;

function figure(milli) {
  return Math.round(Math.max(0, Number(milli) || 0)) / MILLI_PER_CREDIT;
}

export function capMaxCost(body) {
  const v = body ? Number(body.maxCost) : NaN;
  return Number.isFinite(v) && v > 0 ? Math.round(v * MILLI_PER_CREDIT) / MILLI_PER_CREDIT : null;
}

export function capMilli(maxCost) {
  return maxCost == null ? null : Math.floor(maxCost * MILLI_PER_CREDIT);
}

export const CAP_CARRY_ON = "You can change how much a long task may carry on with in Settings > Long tasks > When a repo task runs out of room.";

const CAP_WHERE = {
  chat: "You can raise or remove it in this chat's Spending caps.",
  fix: "You can raise or remove it in Settings > Long tasks > Credits one fix run may spend.",
  schedule: "You can change it with Most credits one run may spend when you edit the schedule."
};

export function capWhereText(where) {
  return CAP_WHERE[where] || CAP_WHERE.chat;
}

export function capRefusal(requiredMilli, maxCost, pro, where) {
  if (maxCost == null) return null;
  const need = Math.ceil(Number(requiredMilli) || 0);
  if (need <= capMilli(maxCost)) return null;
  const required = figure(need);
  const unit = pro ? " Pro credits" : " credits";
  return {
    capExceeded: true,
    pro: !!pro,
    required: required,
    maxCost: maxCost,
    error: "This reply could cost up to " + required + unit + ", more than the " + maxCost + unit
      + (where === "fix" ? " one fix run may spend." : where === "schedule" ? " this scheduled prompt may spend in one run." : " this chat allows for one reply.")
      + " Nothing was sent to a model and nothing was charged. " + capWhereText(where)
  };
}

export function capClampCharge(cost, costMilli, maxCost) {
  const limit = capMilli(maxCost);
  if (limit == null) return { cost: cost, costMilli: costMilli, clamped: false };
  if (costMilli > 0) {
    return costMilli > limit
      ? { cost: 0, costMilli: limit, clamped: true }
      : { cost: cost, costMilli: costMilli, clamped: false };
  }
  if (cost * MILLI_PER_CREDIT > limit) return { cost: 0, costMilli: limit, clamped: true };
  return { cost: cost, costMilli: costMilli, clamped: false };
}

export const CAP_OUT_CEILING_DEFAULT = 8192;

export function capNextUsage(messages, tools, maxOut, lastUsage) {
  let chars = 0;
  try { chars += JSON.stringify(messages || []).length; } catch (e) { }
  try { if (tools && tools.length) chars += JSON.stringify(tools).length; } catch (e) { }
  const input = Math.ceil(chars / 4);
  const n = function (v) { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  const last = lastUsage || {};
  const warm = n(last.read) + n(last.wrote) > 0 ? Math.min(input, n(last.fresh) + n(last.read) + n(last.wrote)) : 0;
  const cap = Math.floor(n(maxOut));
  return { fresh: input - warm, read: warm, wrote: 0, out: cap || CAP_OUT_CEILING_DEFAULT };
}

export function usageLongAdd(into, u) {
  if (!into || !u || !u.long || typeof u.long !== "object") return into;
  if (!into.long || typeof into.long !== "object") into.long = {};
  Object.keys(u.long).forEach(function (k) {
    const from = u.long[k] || {};
    const to = into.long[k] || (into.long[k] = { fresh: 0, read: 0, wrote: 0, out: 0 });
    to.fresh += Number(from.fresh) || 0;
    to.read += Number(from.read) || 0;
    to.wrote += Number(from.wrote) || 0;
    to.out += Number(from.out) || 0;
  });
  return into;
}

export function capGuard(limitMilli, priceOf, firstCallMilli, reason, where) {
  let limit = limitMilli;
  let why = reason === "balance" || reason === "hold" ? reason : "cap";
  const held = why !== "cap";
  let grower = null;
  let before = 0;
  let extra = 0;
  let last = Math.max(0, Number(firstCallMilli) || 0);
  const spentOf = function (usage) {
    const v = Number(priceOf(usage));
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  const nextOf = function (next) {
    return next ? Math.max(last, spentOf(next)) : last;
  };
  const seen = function (usage) {
    const spent = spentOf(usage);
    if (spent > before) {
      last = spent - before;
      before = spent;
    }
    return spent;
  };
  return {
    get limit() {
      return limit;
    },
    get reason() {
      return why;
    },
    where: where || undefined,
    room: function (usage, calls, next) {
      const spent = seen(usage);
      const n = Math.max(1, Math.floor(Number(calls) || 1));
      return spent + extra + n * nextOf(next) <= limit;
    },
    left: function (usage, next) {
      const spent = seen(usage);
      return Math.max(0, limit - spent - extra - nextOf(next));
    },
    runLeft: function (usage, next) {
      if (held) return Infinity;
      const spent = seen(usage);
      return Math.max(0, limit - spent - extra - nextOf(next));
    },
    growWith: function (fn) {
      grower = typeof fn === "function" ? fn : null;
    },
    more: async function (usage, next, plusMilli) {
      if (why === "cap" || !grower) return false;
      const spent = seen(usage);
      const plus = Math.max(0, Number(plusMilli) || 0);
      const need = Math.ceil(spent + extra + nextOf(next) + plus - limit);
      if (need <= 0) return true;
      let got = 0;
      try { got = Number(await grower(need)) || 0; } catch (e) { got = 0; }
      if (got > 0) limit += got;
      if (spent + extra + nextOf(next) + plus <= limit) return true;
      why = "balance";
      return false;
    },
    ready: async function (usage, calls, next) {
      const n = Math.max(1, Math.floor(Number(calls) || 1));
      const need = function () { return Math.ceil(seen(usage) + extra + n * nextOf(next) - limit); };
      if (need() <= 0) return true;
      if (why === "cap" || !grower) return false;
      let got = 0;
      try { got = Number(await grower(need())) || 0; } catch (e) { got = 0; }
      if (got > 0) limit += got;
      return need() <= 0;
    },
    spend: function (milli) {
      const v = Number(milli);
      if (!held && Number.isFinite(v) && v > 0) extra += v;
    },
    spent: function () {
      return extra;
    }
  };
}

export function capBudgetMilli(body) {
  const v = body ? Number(body.budget) : NaN;
  return Number.isFinite(v) && v > 0 ? Math.floor(v * MILLI_PER_CREDIT) : null;
}

export function capBudget(guard, budgetMilli, priceOf) {
  const base = guard || null;
  let extra = 0;
  let hit = false;
  const spentOf = function (usage) {
    const v = Number(priceOf(usage));
    return (Number.isFinite(v) && v > 0 ? v : 0) + extra;
  };
  return {
    get limit() {
      return base ? base.limit : null;
    },
    budget: budgetMilli,
    where: base ? base.where : undefined,
    get reason() {
      return hit || !base ? "budget" : base.reason;
    },
    runLeft: function (usage, next) {
      const soft = Math.max(0, budgetMilli - spentOf(usage));
      if (!base) return soft;
      return Math.min(typeof base.runLeft === "function" ? base.runLeft(usage, next) : base.left(usage, next), soft);
    },
    growWith: function (fn) {
      if (base && typeof base.growWith === "function") base.growWith(fn);
    },
    more: async function (usage, next, plusMilli) {
      if (hit || !base || typeof base.more !== "function") return false;
      if (spentOf(usage) + Math.max(0, Number(plusMilli) || 0) >= budgetMilli) return false;
      return base.more(usage, next, plusMilli);
    },
    ready: async function (usage, calls, next) {
      if (spentOf(usage) >= budgetMilli) return false;
      if (!base) return true;
      return typeof base.ready === "function" ? await base.ready(usage, calls, next) : base.room(usage, calls, next);
    },
    room: function (usage, calls, next) {
      hit = spentOf(usage) >= budgetMilli;
      if (hit) return false;
      return base ? base.room(usage, calls, next) : true;
    },
    left: function (usage, next) {
      const soft = Math.max(0, budgetMilli - spentOf(usage));
      return base ? Math.min(base.left(usage, next), soft) : soft;
    },
    spend: function (milli) {
      const v = Number(milli);
      if (Number.isFinite(v) && v > 0) extra += v;
      if (base) base.spend(milli);
    },
    spent: function () {
      return base ? base.spent() : extra;
    }
  };
}

export function capStoppedReply(sofar, reason, where) {
  const kept = " Everything so far is saved, so carrying on picks up from exactly this point, and you were only charged for the steps that ran.";
  const note = reason === "balance"
    ? "I stopped here because your balance does not cover the next step, so you need more Pro credits to carry on." + kept
    : reason === "budget"
    ? "I stopped here because this task has used the credits you let it carry on with." + kept + " " + CAP_CARRY_ON
    : (where === "fix"
      ? "I stopped here to stay inside the credits one fix run may spend: the next step could have gone past it."
      : where === "schedule"
      ? "I stopped here to stay inside the credits this scheduled prompt may spend in one run: the next step could have gone past it."
      : "I stopped here to stay inside the spending cap this chat sets for one reply: the next step could have gone past it.") + kept + " " + capWhereText(where);
  const text = String(sofar || "").trim();
  return text ? text + "\n\n_" + note + "_" : note;
}
