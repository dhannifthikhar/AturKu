"use strict";

const STORAGE_KEY = "expense_transactions";
const BUDGET_KEY = "aturku_budget";
const MAX_DIGITS = 12;
const TOAST_MS = 3000;
const UNDO_MS = 6000;

// Keys stay in English so data saved by the first version still loads.
const CATEGORIES = {
  Food: { label: "Makan", color: "--cat-food" },
  Transport: { label: "Transport", color: "--cat-transport" },
  Fun: { label: "Hiburan", color: "--cat-fun" },
};
const CATEGORY_KEYS = Object.keys(CATEGORIES);

// Budget planner: each plan splits the monthly income into needs / wants / savings (in percent).
const PLANS = {
  "50-30-20": {
    shares: { needs: 50, wants: 30, savings: 20 },
    hint: "Pembagian yang paling umum dipakai: 50% kebutuhan, 30% keinginan, 20% tabungan.",
  },
  "60-20-20": {
    shares: { needs: 60, wants: 20, savings: 20 },
    hint: "Kebutuhan dapat porsi lebih besar. Cocok kalau biaya kos, cicilan, atau tagihanmu cukup tinggi.",
  },
};
const DEFAULT_PLAN = "50-30-20";
const EXAMPLE_INCOME = 3000000;

const BUCKETS = [
  {
    key: "needs",
    label: "Kebutuhan",
    about: "Makan, transport, sewa, tagihan, dan kebutuhan pokok lainnya.",
    tracked: ["Food", "Transport"],
    trackedLabel: "Makan dan Transport",
    caveat: " Sisa ini belum dikurangi kebutuhan lain yang tidak dicatat di sini, seperti sewa dan tagihan.",
  },
  {
    key: "wants",
    label: "Keinginan",
    about: "Hiburan, nongkrong, belanja, dan hal-hal yang masih bisa ditunda.",
    tracked: ["Fun"],
    trackedLabel: "Hiburan",
    caveat: "",
  },
  {
    key: "savings",
    label: "Tabungan",
    about: "Dana darurat dan tabungan tujuan. Sisihkan di awal bulan, bukan dari sisa.",
    tracked: [],
    trackedLabel: "",
    caveat: "",
  },
];

const TRASH_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v5M14 11v5"/></svg>';

const rupiah = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const dayFormat = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const monthFormat = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });
const dayYearFormat = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const ELEMENT_IDS = {
  form: "expense-form",
  name: "input-name",
  amount: "input-amount",
  nameError: "name-error",
  amountError: "amount-error",
  total: "balance-display",
  count: "count-display",
  list: "transaction-list",
  canvas: "expense-chart",
  chartBox: "chart-box",
  chartEmpty: "chart-empty",
  chartFallback: "chart-fallback",
  legend: "chart-legend",
  toastRegion: "toast-region",
  storageWarning: "storage-warning",
  budgetForm: "budget-form",
  income: "input-income",
  planChoices: "plan-choices",
  planHint: "plan-hint",
  planIntro: "plan-intro",
  planBuckets: "plan-buckets",
};

const els = {};
let transactions = [];
let budget = { income: 0, plan: DEFAULT_PLAN };
let chart = null;
let lastDeleted = null;
let toastTimer = null;

/* ---------- Helpers ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildDot() {
  const dot = el("span", "dot");
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

function formatRupiah(amount) {
  // Non-breaking space keeps "Rp" and the number on the same line.
  return "Rp\u00a0" + rupiah.format(amount);
}

function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function percentText(part, whole) {
  const percent = whole > 0 ? (part / whole) * 100 : 0;
  if (percent > 0 && percent < 1) return "<1%";
  return Math.round(percent) + "%";
}

/* ---------- Dates ---------- */

function parseDate(iso) {
  if (typeof iso !== "string") return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dayKey(date) {
  return [date.getFullYear(), date.getMonth(), date.getDate()].join("-");
}

function groupKey(tx) {
  const date = parseDate(tx.createdAt);
  return date ? dayKey(date) : "none";
}

function dayLabel(tx) {
  const date = parseDate(tx.createdAt);
  if (!date) return "Tanpa tanggal";

  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(date) === dayKey(now)) return "Hari ini";
  if (dayKey(date) === dayKey(yesterday)) return "Kemarin";

  const format = date.getFullYear() === now.getFullYear() ? dayFormat : dayYearFormat;
  return format.format(date);
}

/* ---------- Storage ---------- */

function isValidTransaction(tx) {
  return (
    tx !== null &&
    typeof tx === "object" &&
    typeof tx.id === "string" &&
    tx.id !== "" &&
    typeof tx.name === "string" &&
    tx.name.trim() !== "" &&
    Number.isFinite(tx.amount) &&
    tx.amount > 0 &&
    CATEGORY_KEYS.includes(tx.category)
  );
}

function loadTransactions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("Stored data is not a list");
    return parsed.filter(isValidTransaction);
  } catch (error) {
    els.storageWarning.hidden = false;
    return [];
  }
}

function saveTransactions() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  } catch (error) {
    els.storageWarning.hidden = false;
  }
}

function loadBudget() {
  const fallback = { income: 0, plan: DEFAULT_PLAN };
  try {
    const raw = localStorage.getItem(BUDGET_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const income = Number(parsed && parsed.income);
    const knownPlan = parsed && Object.prototype.hasOwnProperty.call(PLANS, parsed.plan);
    return {
      income: Number.isFinite(income) && income > 0 && income < 10 ** MAX_DIGITS ? Math.floor(income) : 0,
      plan: knownPlan ? parsed.plan : DEFAULT_PLAN,
    };
  } catch (error) {
    els.storageWarning.hidden = false;
    return fallback;
  }
}

function saveBudget() {
  try {
    localStorage.setItem(BUDGET_KEY, JSON.stringify(budget));
  } catch (error) {
    els.storageWarning.hidden = false;
  }
}

/* ---------- Form ---------- */

function extractDigits(text) {
  // Rupiah has no decimals: drop anything after a comma, keep digits only.
  return text
    .split(",")[0]
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, MAX_DIGITS);
}

// Formats a rupiah field as the user types and returns the digits that are left.
function formatMoneyInput(input) {
  const caret = input.selectionStart;
  const digitsBeforeCaret = input.value.slice(0, caret).replace(/\D/g, "").length;
  const digits = extractDigits(input.value);

  input.value = digits ? rupiah.format(Number(digits)) : "";

  // Put the caret back after the same number of digits.
  let position = 0;
  let seen = 0;
  while (position < input.value.length && seen < digitsBeforeCaret) {
    if (/\d/.test(input.value[position])) seen += 1;
    position += 1;
  }
  input.setSelectionRange(position, position);

  return digits;
}

function handleAmountInput() {
  formatMoneyInput(els.amount);
  setFieldError("amount", "");
}

function handleIncomeInput() {
  budget.income = Number(formatMoneyInput(els.income));
  saveBudget();
  renderPlan();
}

function handlePlanChange(event) {
  const plan = event.target.value;
  if (!Object.prototype.hasOwnProperty.call(PLANS, plan)) return;
  budget.plan = plan;
  saveBudget();
  renderPlan();
}

function syncBudgetForm() {
  els.income.value = budget.income ? rupiah.format(budget.income) : "";
  const radio = els.budgetForm.querySelector('input[name="plan"][value="' + budget.plan + '"]');
  if (radio) radio.checked = true;
}

function setFieldError(field, message) {
  const input = els[field];
  const output = els[field + "Error"];
  output.textContent = message;
  output.hidden = message === "";
  if (message) {
    input.setAttribute("aria-invalid", "true");
  } else {
    input.removeAttribute("aria-invalid");
  }
}

function validateEntry(name, digits) {
  const errors = { name: "", amount: "" };
  if (name === "") {
    errors.name = "Isi dulu nama pengeluarannya, misalnya nasi goreng.";
  }
  if (digits === "") {
    errors.amount = "Isi jumlahnya dalam rupiah.";
  } else if (Number(digits) <= 0) {
    errors.amount = "Jumlah harus lebih dari 0.";
  }
  return errors;
}

function handleSubmit(event) {
  event.preventDefault();

  const name = els.name.value.trim();
  const digits = extractDigits(els.amount.value);
  const errors = validateEntry(name, digits);

  setFieldError("name", errors.name);
  setFieldError("amount", errors.amount);

  if (errors.name) {
    els.name.focus();
    return;
  }
  if (errors.amount) {
    els.amount.focus();
    return;
  }

  addTransaction(name, Number(digits), els.form.elements.category.value);

  // The category stays selected: people often log several items in a row.
  els.name.value = "";
  els.amount.value = "";
  els.name.focus();
}

/* ---------- Transactions ---------- */

function addTransaction(name, amount, category) {
  transactions.push({
    id: createId(),
    name,
    amount,
    category,
    createdAt: new Date().toISOString(),
  });
  saveTransactions();
  renderAll();
  showToast("Catatan disimpan");
}

function deleteTransaction(id) {
  const index = transactions.findIndex((tx) => tx.id === id);
  if (index === -1) return;

  const [removed] = transactions.splice(index, 1);
  lastDeleted = { transaction: removed, index };
  saveTransactions();
  renderAll();
  showToast("Catatan dihapus", { label: "Urungkan", onClick: undoDelete });

  // Keep keyboard focus in the list instead of dropping it on the page.
  const buttons = els.list.querySelectorAll(".tx-delete");
  const position = transactions.length - index;
  if (buttons.length > 0) {
    buttons[Math.min(position, buttons.length - 1)].focus();
  } else {
    els.name.focus();
  }
}

function undoDelete() {
  if (!lastDeleted) return;

  const { transaction, index } = lastDeleted;
  transactions.splice(Math.min(index, transactions.length), 0, transaction);
  saveTransactions();
  renderAll();
  showToast("Catatan dikembalikan");

  const restored = Array.from(els.list.querySelectorAll(".tx-delete")).find(
    (button) => button.dataset.id === transaction.id
  );
  if (restored) restored.focus();
}

function handleListClick(event) {
  const button = event.target.closest(".tx-delete");
  if (button) deleteTransaction(button.dataset.id);
}

function handleStorageEvent(event) {
  // Another tab changed the data: pick it up so the two tabs don't overwrite each other.
  if (event.key !== null && event.key !== STORAGE_KEY && event.key !== BUDGET_KEY) return;
  transactions = loadTransactions();
  budget = loadBudget();
  syncBudgetForm();
  renderAll();
}

/* ---------- Toast ---------- */

function showToast(message, action) {
  clearTimeout(toastTimer);
  if (!action) lastDeleted = null;

  const toast = el("div", "toast");
  toast.append(el("span", "toast-text", message));

  if (action) {
    const button = el("button", "toast-action", action.label);
    button.type = "button";
    button.addEventListener("click", action.onClick);
    toast.append(button);
  }

  els.toastRegion.replaceChildren(toast);
  toastTimer = setTimeout(hideToast, action ? UNDO_MS : TOAST_MS);
}

function hideToast() {
  lastDeleted = null;
  els.toastRegion.replaceChildren();
}

/* ---------- Rendering ---------- */

function sumByCategory(list) {
  const totals = Object.fromEntries(CATEGORY_KEYS.map((key) => [key, 0]));
  list.forEach((tx) => {
    totals[tx.category] += tx.amount;
  });
  return totals;
}

function isThisMonth(tx) {
  const date = parseDate(tx.createdAt);
  const now = new Date();
  return date !== null && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

function daysLeftInMonth() {
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return daysInMonth - now.getDate() + 1;
}

function renderSummary(grandTotal) {
  els.total.textContent = formatRupiah(grandTotal);
  els.count.textContent =
    transactions.length === 0 ? "Belum ada catatan" : transactions.length + " catatan";
}

function renderLegend(totals, grandTotal) {
  const rows = CATEGORY_KEYS.map((key) => {
    const row = el("li");
    row.dataset.category = key;
    row.append(
      buildDot(),
      el("span", "legend-label", CATEGORIES[key].label),
      el("span", "legend-amount", formatRupiah(totals[key])),
      el("span", "legend-share", percentText(totals[key], grandTotal))
    );
    return row;
  });
  els.legend.replaceChildren(...rows);
}

function describeChart(totals, grandTotal) {
  if (grandTotal === 0) return "Diagram lingkaran kosong. Belum ada pengeluaran.";
  const parts = CATEGORY_KEYS.map(
    (key) => CATEGORIES[key].label + " " + percentText(totals[key], grandTotal)
  );
  return "Diagram lingkaran pengeluaran per kategori. " + parts.join(", ") + ".";
}

function renderBreakdown(grandTotal) {
  const totals = sumByCategory(transactions);
  renderLegend(totals, grandTotal);
  els.chartEmpty.hidden = grandTotal > 0;
  els.canvas.setAttribute("aria-label", describeChart(totals, grandTotal));
  updateChart(totals, grandTotal);
}

function buildTransactionItem(tx) {
  const item = el("li", "tx");
  item.dataset.category = tx.category;

  const text = el("div");
  text.append(el("span", "tx-name", tx.name), el("span", "tx-category", CATEGORIES[tx.category].label));

  const remove = el("button", "tx-delete");
  remove.type = "button";
  remove.dataset.id = tx.id;
  remove.setAttribute("aria-label", "Hapus " + tx.name);
  remove.innerHTML = TRASH_ICON;

  item.append(buildDot(), text, el("span", "tx-amount", formatRupiah(tx.amount)), remove);
  return item;
}

function buildEmptyState() {
  const item = el("li", "empty-state");
  item.append(
    el("p", "empty-title", "Belum ada catatan"),
    el("p", "", "Tulis pengeluaran pertamamu di formulir, nanti muncul di sini.")
  );
  return item;
}

function renderHistory() {
  els.list.replaceChildren();

  if (transactions.length === 0) {
    els.list.append(buildEmptyState());
    return;
  }

  // Transactions are stored oldest first; the list shows newest first, grouped by day.
  let currentKey = null;
  let currentItems = null;

  [...transactions].reverse().forEach((tx) => {
    const key = groupKey(tx);
    if (key !== currentKey) {
      const group = el("li", "day-group");
      currentItems = el("ul");
      group.append(el("h3", "day-label", dayLabel(tx)), currentItems);
      els.list.append(group);
      currentKey = key;
    }
    currentItems.append(buildTransactionItem(tx));
  });
}

function allocate(income, shares) {
  const needs = Math.round((income * shares.needs) / 100);
  const wants = Math.round((income * shares.wants) / 100);
  // Savings takes the remainder so the three parts always add up to the income.
  return { needs, wants, savings: income - needs - wants };
}

function describeUsage(bucket, used, limit) {
  const base = "Terpakai " + formatRupiah(used) + " dari " + bucket.trackedLabel + " bulan ini. ";
  const remaining = limit - used;
  if (remaining < 0) return base + "Sudah melebihi jatah " + formatRupiah(-remaining) + ".";

  const perDay = Math.floor(remaining / daysLeftInMonth());
  return (
    base +
    "Sisa " + formatRupiah(remaining) + ", sekitar " + formatRupiah(perDay) +
    " per hari sampai akhir bulan." + bucket.caveat
  );
}

function buildMeter(used, limit) {
  const meter = el("div", "meter");
  meter.setAttribute("aria-hidden", "true");
  if (used > limit) meter.classList.add("is-over");

  const fill = el("span");
  fill.style.setProperty("--used", Math.min(100, (used / limit) * 100));
  meter.append(fill);
  return meter;
}

function buildBucket(bucket, share, amount, income, spent) {
  const item = el("li", "bucket");

  const title = el("h3", "", bucket.label);
  title.append(el("span", "bucket-percent", share + "%"));
  const head = el("div", "bucket-head");
  head.append(title, el("p", "bucket-amount", formatRupiah(amount)));

  item.append(
    head,
    el("p", "bucket-formula", formatRupiah(income) + " × " + share + "% = " + formatRupiah(amount)),
    el("p", "bucket-about", bucket.about)
  );

  if (spent && bucket.tracked.length > 0) {
    const used = bucket.tracked.reduce((sum, key) => sum + spent[key], 0);
    item.append(buildMeter(used, amount), el("p", "bucket-status", describeUsage(bucket, used, amount)));
  }
  return item;
}

function renderPlan() {
  const hasIncome = budget.income > 0;
  const income = hasIncome ? budget.income : EXAMPLE_INCOME;
  const plan = PLANS[budget.plan];
  const amounts = allocate(income, plan.shares);
  const spent = hasIncome ? sumByCategory(transactions.filter(isThisMonth)) : null;

  els.planHint.textContent = plan.hint;
  els.planIntro.textContent = hasIncome
    ? "Dengan gaji " + formatRupiah(income) + " per bulan, ini pembagian yang disarankan. " +
      "Pengeluaran yang dibandingkan adalah catatanmu bulan ini (" + monthFormat.format(new Date()) + ")."
    : "Contoh dengan gaji " + formatRupiah(income) + " per bulan. " +
      "Isi gajimu di formulir untuk melihat angka yang sesuai denganmu.";

  els.planBuckets.replaceChildren(
    ...BUCKETS.map((bucket) =>
      buildBucket(bucket, plan.shares[bucket.key], amounts[bucket.key], income, spent)
    )
  );
}

function renderAll() {
  const grandTotal = transactions.reduce((sum, tx) => sum + tx.amount, 0);
  renderSummary(grandTotal);
  renderBreakdown(grandTotal);
  renderHistory();
  renderPlan();
}

/* ---------- Chart ---------- */

function createChart() {
  if (typeof Chart === "undefined") {
    els.chartBox.hidden = true;
    els.chartFallback.hidden = false;
    return;
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;

  chart = new Chart(els.canvas, {
    type: "pie",
    data: {
      labels: [],
      datasets: [{ data: [1], backgroundColor: [cssColor("--chart-empty")], borderWidth: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: reduceMotion ? false : { duration: 350 },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: false,
          callbacks: {
            label: (item) => " " + item.label + ": " + formatRupiah(item.parsed),
          },
        },
      },
    },
  });
}

function updateChart(totals, grandTotal) {
  if (!chart) return;

  const dataset = chart.data.datasets[0];
  const hasData = grandTotal > 0;

  if (hasData) {
    chart.data.labels = CATEGORY_KEYS.map((key) => CATEGORIES[key].label);
    dataset.data = CATEGORY_KEYS.map((key) => totals[key]);
    dataset.backgroundColor = CATEGORY_KEYS.map((key) => cssColor(CATEGORIES[key].color));
  } else {
    chart.data.labels = [];
    dataset.data = [1];
    dataset.backgroundColor = [cssColor("--chart-empty")];
  }

  // A single full circle looks cleaner without a divider line.
  const filled = CATEGORY_KEYS.filter((key) => totals[key] > 0).length;
  dataset.borderWidth = filled > 1 ? 3 : 0;
  dataset.borderColor = cssColor("--bg");

  chart.options.plugins.tooltip.enabled = hasData;
  chart.update();
}

/* ---------- Init ---------- */

function bindEvents() {
  els.form.addEventListener("submit", handleSubmit);
  els.name.addEventListener("input", () => setFieldError("name", ""));
  els.amount.addEventListener("input", handleAmountInput);
  els.list.addEventListener("click", handleListClick);
  els.budgetForm.addEventListener("submit", (event) => event.preventDefault());
  els.income.addEventListener("input", handleIncomeInput);
  els.planChoices.addEventListener("change", handlePlanChange);
  window.addEventListener("storage", handleStorageEvent);
  // Colors come from CSS variables, so redraw when the system theme changes.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderAll);
}

function init() {
  Object.entries(ELEMENT_IDS).forEach(([key, id]) => {
    els[key] = document.getElementById(id);
  });

  createChart();
  transactions = loadTransactions();
  budget = loadBudget();
  syncBudgetForm();
  renderAll();
  bindEvents();
}

init();
