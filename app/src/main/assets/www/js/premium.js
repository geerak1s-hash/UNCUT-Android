/* premium.js — подписка UNCUT Premium */
(function () {
  "use strict";
  var UM = (window.UM = window.UM || {});
  var KEY = "premiumV1";
  var FREE_DOWNLOADS = 30;
  var PLANS = {
    month: { id: "month", days: 30, price: 99, title: "1 месяц", note: "99 ₽/мес" },
    half: { id: "half", days: 180, price: 750, title: "6 месяцев", note: "750 ₽ за 6 мес" },
    year: { id: "year", days: 365, price: 1150, title: "1 год", note: "96 ₽/мес" },
    forever: { id: "forever", days: 0, price: 2027, title: "Навсегда", note: "один платёж" }
  };
  var state = { plan: "free", until: 0, since: 0, tier: "" };
  function load() {
    var saved = UM.store.get(KEY, null);
    if (saved && typeof saved === "object") state = saved;
  }
  function save() { UM.store.set(KEY, state); }
  function active() { return state.plan === "lifetime" || (state.until && state.until > Date.now()); }
  function daysLeft() {
    if (state.plan === "lifetime") return Infinity;
    if (!active()) return 0;
    return Math.ceil((state.until - Date.now()) / 86400000);
  }
  function activate(planId) {
    var plan = PLANS[planId] || PLANS.month;
    if (plan.id === "forever") {
      state = { plan: "lifetime", until: 0, since: Date.now(), tier: "forever" };
    } else {
      var base = active() && state.plan !== "lifetime" ? state.until : Date.now();
      state = { plan: "premium", until: base + plan.days * 86400000, since: state.since || Date.now(), tier: plan.id };
    }
    save();
    UM.bus.emit("premium:changed", { active: true, plan: state.plan, tier: state.tier, daysLeft: daysLeft() });
    return true;
  }
  function cancel() {
    state = { plan: "free", until: 0, since: 0, tier: "" };
    save();
    UM.bus.emit("premium:changed", { active: false });
  }
  function quality() { return active() ? "high" : "standard"; }
  function canDownload(count) { return active() || count < FREE_DOWNLOADS; }
  function limit() { return active() ? Infinity : FREE_DOWNLOADS; }
  function plan() { return PLANS[state.tier] || PLANS.month; }
  function label() {
    if (!active()) return "Бесплатный план";
    if (state.plan === "lifetime") return "Premium · навсегда";
    var date = new Date(state.until).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
    return "Premium · до " + date;
  }
  function redeem(code, planId) {
    var value = String(code || "").trim().toUpperCase();
    if (value !== "UNCUT2027" && value !== "PREMIUM2027") return false;
    activate(planId);
    return true;
  }
  function pay(planId) {
    UM.bus.emit("premium:pay", { plan: PLANS[planId] || PLANS.month });
    return false;
  }
  function init() {
    load();
    UM.bus.emit("premium:changed", { active: active(), plan: state.plan, tier: state.tier, daysLeft: daysLeft() });
  }
  UM.premium = { init: init, active: active, daysLeft: daysLeft, activate: activate, cancel: cancel, quality: quality, canDownload: canDownload, limit: limit, label: label, plan: plan, redeem: redeem, pay: pay, plans: PLANS, freeDownloads: FREE_DOWNLOADS };
})();
