/**
 * مخطط التسوق الشهري
 * - Budget management with a hard cap (default 500,000 IQD)
 * - Primary/secondary items
 * - Blocks additions when budget is reached or exceeded
 * - Persists to localStorage
 */

(() => {
  'use strict';

  // ---------------------------
  // Constants & State
  // ---------------------------
  const STORAGE_KEY = 'shopping-budget-v1';
  const DEFAULT_BUDGET = 500000;

  /** @type {{ budget: number, items: Array<any>, priceOverrides: Record<string, number>, customCatalog: Array<any>, snapshots: Array<any>, categoryLimits: Record<string, number>, currency: 'IQD'|'USD', usdRate: number, lastPrices: Record<string, number>, passHash: string }} */
  let state = loadState();

  // ---------------------------
  // Elements
  // ---------------------------
  const budgetValueEl = document.getElementById('budgetValue');
  const spentValueEl = document.getElementById('spentValue');
  const remainingValueEl = document.getElementById('remainingValue');
  const percentValueEl = document.getElementById('percentValue');
  const progressFillEl = document.getElementById('progressFill');
  const itemsCountEl = document.getElementById('itemsCount');
  const purchasedValueEl = document.getElementById('purchasedValue');
  const statusValueEl = document.getElementById('statusValue');

  const form = document.getElementById('itemForm');
  const nameInput = document.getElementById('itemName');
  const priceInput = document.getElementById('itemPrice');
  const qtyInput = document.getElementById('itemQty');
  const addBtn = document.getElementById('addBtn');
  const formNote = document.getElementById('formNote');

  const primaryList = document.getElementById('primaryList');
  const secondaryList = document.getElementById('secondaryList');
  const primaryEmpty = document.getElementById('primaryEmpty');
  const secondaryEmpty = document.getElementById('secondaryEmpty');
  const primaryTotalEl = document.getElementById('primaryTotal');
  const secondaryTotalEl = document.getElementById('secondaryTotal');

  const editBudgetBtn = document.getElementById('editBudgetBtn');
  const budgetModal = document.getElementById('budgetModal');
  const budgetInput = document.getElementById('budgetInput');
  const saveBudgetBtn = document.getElementById('saveBudgetBtn');
  const cancelBudgetBtn = document.getElementById('cancelBudgetBtn');
  const closeBudgetModal = document.getElementById('closeBudgetModal');
  const budgetWarning = document.getElementById('budgetWarning');

  const clearAllBtn = document.getElementById('clearAllBtn');
  const confirmModal = document.getElementById('confirmModal');
  const confirmMessage = document.getElementById('confirmMessage');
  const okConfirmBtn = document.getElementById('okConfirmBtn');
  const cancelConfirmBtn = document.getElementById('cancelConfirmBtn');
  const closeConfirmModal = document.getElementById('closeConfirmModal');

  const toastContainer = document.getElementById('toastContainer');

  // ---------------------------
  // Utilities
  // ---------------------------
  function formatNumber(n) {
    const num = Number(n) || 0;
    return num.toLocaleString('en-US');
  }

  function formatMoneyParts(iqdAmount) {
    const n = Number(iqdAmount) || 0;
    if (state.currency === 'USD') {
      const usd = n / (state.usdRate || 1500);
      return {
        value: usd.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }),
        symbol: '$'
      };
    }
    return {
      value: formatNumber(n),
      symbol: 'د.ع'
    };
  }

  function formatMoney(iqdAmount) {
    const parts = formatMoneyParts(iqdAmount);
    if (state.currency === 'USD') {
      return parts.symbol + parts.value;
    }
    return parts.value + ' ' + parts.symbol;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function uid() {
    return 'i_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ');
  }

  function inferCategoryByName(name) {
    const n = String(name || '').trim();
    const foodWords = ['لحم', 'دجاج', 'رز', 'سكر', 'زيت', 'طحين', 'شاي', 'حليب', 'بيض', 'خبز', 'ملح', 'بهار', 'عدس', 'حبوب', 'معكرونة', 'طماطة', 'بطاطا', 'بصل', 'جبن', 'معجون'];
    const cleanWords = ['صابون', 'شامبو', 'كلور', 'جلي', 'غسيل', 'منظف', 'مناديل', 'أكياس نفايات', 'إسفنج'];
    const kitchenWords = ['ألمنيوم', 'نايلون', 'أكواب', 'صحون', 'ولاعة', 'ثقاب', 'حفظ طعام'];
    if (foodWords.some((w) => n.includes(w))) return 'food';
    if (cleanWords.some((w) => n.includes(w))) return 'cleaning';
    if (kitchenWords.some((w) => n.includes(w))) return 'kitchen';
    return 'other';
  }

  function getSelectedPriority() {
    const checked = form.querySelector('input[name="priority"]:checked');
    return checked ? checked.value : 'primary';
  }

  function itemTotal(item) {
    return (Number(item.price) || 0) * (Number(item.qty) || 0);
  }

  function getSpent() {
    return state.items.reduce((sum, item) => sum + itemTotal(item), 0);
  }

  function getRemaining() {
    return state.budget - getSpent();
  }

  function getTotalsByPriority() {
    let primary = 0;
    let secondary = 0;
    for (const item of state.items) {
      const t = itemTotal(item);
      if (item.priority === 'secondary') secondary += t;
      else primary += t;
    }
    return { primary, secondary };
  }

  function getPurchasedTotal() {
    return state.items.reduce((sum, item) => sum + (item.purchased ? itemTotal(item) : 0), 0);
  }

  function getCategorySpent(category) {
    return state.items.reduce((sum, item) => sum + ((item.category || 'other') === category ? itemTotal(item) : 0), 0);
  }

  function checkCategoryLimit(category, amount) {
    const limits = state.categoryLimits || {};
    const limit = Math.floor(Number(limits[category]) || 0);
    if (limit <= 0) return { ok: true };
    const spent = getCategorySpent(category);
    if (spent + amount > limit) {
      return {
        ok: false,
        message: 'لا يمكن الإضافة: سقف تصنيف "' + getCategoryLabel(category) + '" (' + formatMoney(limit) + ') سيتم تجاوزه. المصروف حالياً ' + formatMoney(spent) + '.'
      };
    }
    return { ok: true };
  }

  // ---------------------------
  // Persistence
  // ---------------------------
  function defaultState() {
    return {
      budget: DEFAULT_BUDGET,
      items: [],
      priceOverrides: {},
      customCatalog: [],
      snapshots: [],
      categoryLimits: { food: 0, cleaning: 0, kitchen: 0, other: 0 },
      currency: 'IQD',
      usdRate: 1500,
      lastPrices: {},
      passHash: ''
    };
  }

  function simpleHash(str) {
    let h = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return 'h_' + Math.abs(h).toString(36);
  }

  function sanitizeCategoryLimits(obj) {
    const out = { food: 0, cleaning: 0, kitchen: 0, other: 0 };
    if (!obj || typeof obj !== 'object') return out;
    for (const key of Object.keys(out)) {
      const value = Math.floor(Number(obj[key]));
      if (Number.isFinite(value) && value >= 0) out[key] = value;
    }
    return out;
  }

  function sanitizePriceOverrides(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [key, value] of Object.entries(obj)) {
      const id = String(key);
      const price = Math.floor(Number(value));
      if (id && Number.isFinite(price) && price > 0) out[id] = price;
    }
    return out;
  }

  function sanitizeCustomCatalog(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((it) => it && typeof it === 'object')
      .map((it) => ({
        id: typeof it.id === 'string' ? it.id : ('c_' + uid()),
        name: normalizeName(it.name).slice(0, 60),
        price: Math.max(0, Math.floor(Number(it.price) || 0)),
        unit: normalizeName(it.unit || 'قطعة').slice(0, 20) || 'قطعة',
        unitLabel: normalizeName(it.unitLabel || ('سعر ' + (it.unit || 'القطعة'))).slice(0, 30),
        category: ['food', 'cleaning', 'kitchen', 'other'].includes(it.category) ? it.category : 'other',
        defaultPriority: it.defaultPriority === 'secondary' ? 'secondary' : 'primary',
        custom: true
      }))
      .filter((it) => it.name && it.price > 0);
  }

  function sanitizeSnapshots(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((s) => s && typeof s === 'object')
      .map((s) => ({
        id: typeof s.id === 'string' ? s.id : uid(),
        name: normalizeName(s.name || 'نسخة').slice(0, 60) || 'نسخة',
        createdAt: Number(s.createdAt) || Date.now(),
        data: s.data && typeof s.data === 'object' ? s.data : null
      }))
      .filter((s) => s.data)
      .slice(0, 24);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaultState();

      const budget = Number(parsed.budget);
      const items = Array.isArray(parsed.items) ? parsed.items : [];

      const cleanItems = items
        .filter((it) => it && typeof it === 'object')
        .map((it) => ({
          id: typeof it.id === 'string' ? it.id : uid(),
          name: normalizeName(it.name).slice(0, 60),
          price: Math.max(0, Math.floor(Number(it.price) || 0)),
          qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
          unit: normalizeName(it.unit || 'قطعة').slice(0, 20) || 'قطعة',
          category: ['food', 'cleaning', 'kitchen', 'other'].includes(it.category) ? it.category : inferCategoryByName(it.name),
          priority: it.priority === 'secondary' ? 'secondary' : 'primary',
          purchased: Boolean(it.purchased),
          createdAt: Number(it.createdAt) || Date.now()
        }))
        .filter((it) => it.name && it.price > 0);

      return {
        budget: Number.isFinite(budget) && budget > 0 ? Math.floor(budget) : DEFAULT_BUDGET,
        items: cleanItems,
        priceOverrides: sanitizePriceOverrides(parsed.priceOverrides),
        customCatalog: sanitizeCustomCatalog(parsed.customCatalog),
        snapshots: sanitizeSnapshots(parsed.snapshots),
        categoryLimits: sanitizeCategoryLimits(parsed.categoryLimits),
        currency: parsed.currency === 'USD' ? 'USD' : 'IQD',
        usdRate: Number(parsed.usdRate) > 0 ? Math.floor(Number(parsed.usdRate)) : 1500,
        lastPrices: sanitizePriceOverrides(parsed.lastPrices),
        passHash: typeof parsed.passHash === 'string' ? parsed.passHash : ''
      };
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ---------------------------
  // Catalog (أسعار تقديرية)
  // ---------------------------
  const CATALOG = [
    // غذائية
    { id: 'rice',        name: 'رز (تمن)',                 price: 2500,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'flour',       name: 'طحين',                      price: 1500,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'sugar',       name: 'سكر',                       price: 1500,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'oil',         name: 'زيت طبخ',                   price: 3000,  unit: 'لتر',    unitLabel: 'سعر اللتر',   category: 'food',     defaultPriority: 'primary' },
    { id: 'tomato_paste',name: 'معجون طماطة',               price: 2500,  unit: 'علبة',   unitLabel: 'سعر العلبة',  category: 'food',     defaultPriority: 'primary' },
    { id: 'tea',         name: 'شاي',                       price: 4000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'food',     defaultPriority: 'primary' },
    { id: 'lentils',     name: 'عدس',                       price: 2000,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'beans',       name: 'حبوب (حمص/فاصوليا)',        price: 2500,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'pasta',       name: 'معكرونة',                   price: 1000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'food',     defaultPriority: 'primary' },
    { id: 'meat',        name: 'لحم',                       price: 20000, unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'chicken',     name: 'دجاج',                      price: 7000,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'eggs',        name: 'بيض',                       price: 6000,  unit: 'طبق (30)',unitLabel: 'سعر الطبق', category: 'food',     defaultPriority: 'primary' },
    { id: 'milk',        name: 'حليب',                      price: 1500,  unit: 'لتر',    unitLabel: 'سعر اللتر',   category: 'food',     defaultPriority: 'primary' },
    { id: 'cheese',      name: 'جبن',                       price: 5000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'food',     defaultPriority: 'secondary' },
    { id: 'salt',        name: 'ملح',                       price: 500,   unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'food',     defaultPriority: 'primary' },
    { id: 'spices',      name: 'بهارات مشكلة',              price: 2000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'food',     defaultPriority: 'primary' },
    { id: 'potato',      name: 'بطاطا',                     price: 1000,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'onion',       name: 'بصل',                       price: 1000,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'tomato',      name: 'طماطة',                     price: 1500,  unit: 'كيلو',   unitLabel: 'سعر الكيلو',  category: 'food',     defaultPriority: 'primary' },
    { id: 'bread',       name: 'خبز/طحين خبز',              price: 1000,  unit: 'ربطة',   unitLabel: 'سعر الربطة',  category: 'food',     defaultPriority: 'primary' },

    // تنظيف
    { id: 'dish_soap',   name: 'سائل جلي',                  price: 2500,  unit: 'قنينة',  unitLabel: 'سعر القنينة', category: 'cleaning', defaultPriority: 'primary' },
    { id: 'detergent',   name: 'مسحوق غسيل',                price: 5000,  unit: 'كيس',    unitLabel: 'سعر الكيس',   category: 'cleaning', defaultPriority: 'primary' },
    { id: 'shampoo',     name: 'شامبو',                     price: 4000,  unit: 'قنينة',  unitLabel: 'سعر القنينة', category: 'cleaning', defaultPriority: 'primary' },
    { id: 'soap',        name: 'صابون',                     price: 1000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'cleaning', defaultPriority: 'primary' },
    { id: 'bleach',      name: 'كلور/معقم',                 price: 2000,  unit: 'قنينة',  unitLabel: 'سعر القنينة', category: 'cleaning', defaultPriority: 'primary' },
    { id: 'floor_clean', name: 'منظف أرضيات',               price: 3000,  unit: 'قنينة',  unitLabel: 'سعر القنينة', category: 'cleaning', defaultPriority: 'primary' },
    { id: 'tissues',     name: 'مناديل ورقية',              price: 2000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'cleaning', defaultPriority: 'primary' },
    { id: 'trash_bags',  name: 'أكياس نفايات',              price: 1500,  unit: 'رول',    unitLabel: 'سعر الرول',   category: 'cleaning', defaultPriority: 'primary' },
    { id: 'sponge',      name: 'إسفنج غسيل',                price: 1000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'cleaning', defaultPriority: 'primary' },

    // أدوات مطبخ
    { id: 'foil',        name: 'ورق ألمنيوم',               price: 2000,  unit: 'رول',    unitLabel: 'سعر الرول',   category: 'kitchen',  defaultPriority: 'secondary' },
    { id: 'nylon',       name: 'نايلون تغليف',              price: 1500,  unit: 'رول',    unitLabel: 'سعر الرول',   category: 'kitchen',  defaultPriority: 'secondary' },
    { id: 'cups',        name: 'أكواب بلاستيك/ورق',         price: 2000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'kitchen',  defaultPriority: 'secondary' },
    { id: 'plates',      name: 'صحون استعمال',              price: 2500,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'kitchen',  defaultPriority: 'secondary' },
    { id: 'matches',     name: 'أعواد ثقاب/ولاعة',          price: 500,   unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'kitchen',  defaultPriority: 'primary' },
    { id: 'storage_bags',name: 'أكياس حفظ طعام',            price: 2000,  unit: 'علبة',   unitLabel: 'سعر العلبة',  category: 'kitchen',  defaultPriority: 'secondary' },

    // منزلية أخرى
    { id: 'bulb',        name: 'لمبة',                      price: 2000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'other',    defaultPriority: 'secondary' },
    { id: 'batteries',   name: 'بطاريات',                   price: 2000,  unit: 'باكيت',  unitLabel: 'سعر الباكيت', category: 'other',    defaultPriority: 'secondary' },
    { id: 'air_fresh',   name: 'معطر جو',                   price: 3000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'other',    defaultPriority: 'secondary' },
    { id: 'toothpaste',  name: 'معجون أسنان',               price: 3000,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'other',    defaultPriority: 'primary' },
    { id: 'toothbrush',  name: 'فرشاة أسنان',               price: 1500,  unit: 'قطعة',   unitLabel: 'سعر القطعة',  category: 'other',    defaultPriority: 'primary' }
  ];

  let catalogFilter = 'all';
  let catalogQuery = '';
  let listFilter = 'all';
  let listSort = 'default';

  function getCategoryLabel(cat) {
    switch (cat) {
      case 'food': return 'غذائية';
      case 'cleaning': return 'تنظيف';
      case 'kitchen': return 'مطبخ';
      case 'other': return 'منزلية';
      default: return 'أخرى';
    }
  }

  function getCatalogPrice(item) {
    const override = state.priceOverrides && Object.prototype.hasOwnProperty.call(state.priceOverrides, item.id)
      ? Number(state.priceOverrides[item.id])
      : NaN;
    if (Number.isFinite(override) && override > 0) return Math.floor(override);
    return item.price;
  }

  function isCatalogPriceOverridden(itemId) {
    return !!(state.priceOverrides && Object.prototype.hasOwnProperty.call(state.priceOverrides, itemId));
  }

  function setCatalogPrice(itemId, newPrice) {
    const item = getAllCatalog().find((x) => x.id === itemId);
    if (!item) return { ok: false, message: 'المادة غير موجودة.' };
    const price = Math.floor(Number(newPrice));
    if (!Number.isFinite(price) || price <= 0) {
      return { ok: false, message: 'يرجى إدخال سعر صحيح.' };
    }
    if (!state.priceOverrides) state.priceOverrides = {};
    state.priceOverrides[itemId] = price;
    saveState();
    render();
    return { ok: true };
  }

  function resetCatalogPrice(itemId) {
    if (state.priceOverrides && Object.prototype.hasOwnProperty.call(state.priceOverrides, itemId)) {
      delete state.priceOverrides[itemId];
      saveState();
      render();
    }
  }

  function resetAllCatalogPrices() {
    state.priceOverrides = {};
    saveState();
    render();
  }

  function getAllCatalog() {
    return CATALOG.concat(state.customCatalog || []);
  }

  function renderCatalog() {
    const grid = document.getElementById('catalogGrid');
    const empty = document.getElementById('catalogEmpty');
    if (!grid) return;

    const q = catalogQuery.trim().toLowerCase();
    const filtered = getAllCatalog().filter((item) => {
      const matchCat = catalogFilter === 'all' || item.category === catalogFilter;
      const matchQuery = !q || item.name.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });

    if (filtered.length === 0) {
      grid.innerHTML = '';
      empty.classList.add('show');
      return;
    }

    empty.classList.remove('show');
    const remaining = getRemaining();
    const isFull = remaining <= 0;

    grid.innerHTML = filtered.map((item) => {
      const badgeClass = 'cat-' + item.category;
      const effectivePrice = getCatalogPrice(item);
      const effectiveParts = formatMoneyParts(effectivePrice);
      const overridden = isCatalogPriceOverridden(item.id);
      const priceMeta = overridden
        ? '<div class="catalog-unit catalog-unit-custom">سعر معدل (الافتراضي: ' + formatMoney(item.price) + ')</div>'
        : '<div class="catalog-unit">' + escapeHtml(item.unitLabel) + '</div>';
      const customClass = item.custom ? ' is-custom' : '';
      const customDelete = item.custom
        ? '<button type="button" class="icon-btn-sm catalog-delete" data-catalog-delete="' + escapeHtml(item.id) + '" title="حذف المادة المخصصة" aria-label="حذف ' + escapeHtml(item.name) + '">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>' +
          '</button>'
        : '';

      return (
        '<div class="catalog-item' + (overridden ? ' is-overridden' : '') + customClass + '" data-catalog-id="' + escapeHtml(item.id) + '">' +
          '<div class="catalog-item-top">' +
            '<span class="catalog-item-name">' + escapeHtml(item.name) + '</span>' +
            '<span class="catalog-cat-badge ' + badgeClass + '">' + escapeHtml(getCategoryLabel(item.category)) + '</span>' +
          '</div>' +
          '<div class="catalog-price-row">' +
            '<div>' +
              '<div class="catalog-price">' + effectiveParts.value + ' <small>' + effectiveParts.symbol + ' / ' + escapeHtml(item.unit) + '</small></div>' +
              (state.lastPrices && state.lastPrices[item.name] && state.lastPrices[item.name] !== effectivePrice
                ? '<div class="price-compare ' + (state.lastPrices[item.name] > effectivePrice ? 'down' : 'up') + '">' +
                    '<span class="arrow">' + (state.lastPrices[item.name] > effectivePrice ? '▼' : '▲') + '</span> آخر سعر: ' + formatMoney(state.lastPrices[item.name]) +
                  '</div>'
                : '') +
            '</div>' +
            '<div class="catalog-price-actions">' +
              '<button type="button" class="icon-btn-sm" data-catalog-edit="' + escapeHtml(item.id) + '" title="تعديل السعر" aria-label="تعديل سعر ' + escapeHtml(item.name) + '">' +
                '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>' +
              '</button>' +
              (overridden ? '<button type="button" class="icon-btn-sm" data-catalog-reset="' + escapeHtml(item.id) + '" title="إرجاع السعر الافتراضي" aria-label="إرجاع السعر الافتراضي لـ ' + escapeHtml(item.name) + '">' +
                '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>' +
              '</button>' : '') +
              customDelete +
            '</div>' +
          '</div>' +
          priceMeta +
          '<div class="catalog-actions">' +
            '<input type="number" class="catalog-qty" id="qty-' + escapeHtml(item.id) + '" min="1" step="1" value="1" aria-label="كمية ' + escapeHtml(item.name) + '" ' + (isFull ? 'disabled' : '') + ' />' +
            '<button type="button" class="btn-add-catalog" data-catalog-add="' + escapeHtml(item.id) + '" ' + (isFull ? 'disabled' : '') + '>إضافة</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function addFromCatalog(catalogId) {
    const item = getAllCatalog().find((x) => x.id === catalogId);
    if (!item) return;

    const qtyInputEl = document.getElementById('qty-' + catalogId);
    const qty = qtyInputEl ? Math.floor(Number(qtyInputEl.value)) : 1;
    const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 1;

    // If item exists in same priority, we still add as a new line? Better merge quantities when same name+price+priority.
    const priority = item.defaultPriority || 'primary';
    const price = getCatalogPrice(item);
    const total = price * safeQty;
    const remaining = getRemaining();

    if (remaining <= 0) {
      showToast('لا يمكن الإضافة: لقد وصلت إلى الميزانية المحددة.', 'error');
      render();
      return;
    }
    if (total > remaining) {
      showToast('لا يمكن إضافة ' + item.name + ' بهذه الكمية. المتبقي ' + formatMoney(remaining) + ' فقط.', 'error');
      return;
    }

    const limitCheck = checkCategoryLimit(item.category, total);
    if (!limitCheck.ok) {
      showToast(limitCheck.message, 'error');
      return;
    }

    // Merge if exact same item already exists (same name and price and priority)
    const existing = state.items.find((it) => it.name === item.name && it.price === price && it.priority === priority);
    if (existing) {
      // Check merged total against remaining (we already checked total for this addition)
      existing.qty += safeQty;
      saveState();
      render();
      showToast('تم تحديث كمية "' + item.name + '".', 'success');
    } else {
      state.items.push({
        id: uid(),
        name: item.name,
        price: price,
        qty: safeQty,
        unit: item.unit || 'قطعة',
        category: item.category || 'other',
        priority: priority,
        purchased: false,
        createdAt: Date.now()
      });
      if (!state.lastPrices) state.lastPrices = {};
      state.lastPrices[item.name] = price;
      saveState();
      render();
      const remainingAfter = getRemaining();
      if (remainingAfter === 0) {
        showToast('تمت الإضافة. لقد استنفدت الميزانية بالكامل.', 'warn');
      } else {
        showToast('تمت إضافة "' + item.name + '" إلى القائمة.', 'success');
      }
    }

    if (qtyInputEl) qtyInputEl.value = '1';
  }

  // ---------------------------
  // Custom catalog items
  // ---------------------------
  function addCustomCatalogItem(payload) {
    const name = normalizeName(payload.name);
    const price = Math.floor(Number(payload.price));
    const unit = normalizeName(payload.unit || 'قطعة').slice(0, 20) || 'قطعة';
    const category = ['food', 'cleaning', 'kitchen', 'other'].includes(payload.category) ? payload.category : 'other';
    const priority = payload.priority === 'secondary' ? 'secondary' : 'primary';

    if (!name) { showToast('يرجى إدخال اسم المادة.', 'error'); return false; }
    if (!Number.isFinite(price) || price <= 0) { showToast('يرجى إدخال سعر صحيح.', 'error'); return false; }

    if (!state.customCatalog) state.customCatalog = [];
    state.customCatalog.push({
      id: 'c_' + uid(),
      name: name.slice(0, 60),
      price: price,
      unit: unit,
      unitLabel: 'سعر ' + unit,
      category: category,
      defaultPriority: priority,
      custom: true
    });
    saveState();
    render();
    showToast('تمت إضافة "' + name + '" إلى الكتالوج.', 'success');
    return true;
  }

  function deleteCustomCatalogItem(id) {
    if (!state.customCatalog) return;
    const index = state.customCatalog.findIndex((x) => x.id === id);
    if (index === -1) return;
    const [removed] = state.customCatalog.splice(index, 1);
    if (state.priceOverrides && Object.prototype.hasOwnProperty.call(state.priceOverrides, id)) {
      delete state.priceOverrides[id];
    }
    saveState();
    render();
    showToast('تم حذف "' + removed.name + '" من الكتالوج.', 'success');
  }

  // ---------------------------
  // Snapshots
  // ---------------------------
  function saveSnapshot() {
    if (!state.snapshots) state.snapshots = [];
    const date = new Date();
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const name = 'نسخة ' + y + '/' + m + '/' + d + ' - ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    state.snapshots.unshift({
      id: uid(),
      name: name,
      createdAt: Date.now(),
      data: {
        budget: state.budget,
        items: JSON.parse(JSON.stringify(state.items)),
        priceOverrides: JSON.parse(JSON.stringify(state.priceOverrides || {})),
        customCatalog: JSON.parse(JSON.stringify(state.customCatalog || [])),
        categoryLimits: JSON.parse(JSON.stringify(state.categoryLimits || {})),
        currency: state.currency || 'IQD',
        usdRate: state.usdRate || 1500,
        lastPrices: JSON.parse(JSON.stringify(state.lastPrices || {}))
      }
    });
    state.snapshots = state.snapshots.slice(0, 24);
    saveState();
    showToast('تم حفظ النسخة الشهرية.', 'success');
  }

  function loadSnapshot(id) {
    if (!state.snapshots) return;
    const snapshot = state.snapshots.find((s) => s.id === id);
    if (!snapshot || !snapshot.data) return;
    const d = snapshot.data;
    state.budget = Number(d.budget) > 0 ? Math.floor(Number(d.budget)) : DEFAULT_BUDGET;
    state.items = Array.isArray(d.items) ? d.items.map((it) => ({
      id: typeof it.id === 'string' ? it.id : uid(),
      name: normalizeName(it.name).slice(0, 60),
      price: Math.max(0, Math.floor(Number(it.price) || 0)),
      qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
      unit: normalizeName(it.unit || 'قطعة').slice(0, 20) || 'قطعة',
      category: ['food', 'cleaning', 'kitchen', 'other'].includes(it.category) ? it.category : inferCategoryByName(it.name),
      priority: it.priority === 'secondary' ? 'secondary' : 'primary',
      purchased: Boolean(it.purchased),
      createdAt: Number(it.createdAt) || Date.now()
    })).filter((it) => it.name && it.price > 0) : [];
    state.priceOverrides = sanitizePriceOverrides(d.priceOverrides);
    state.customCatalog = sanitizeCustomCatalog(d.customCatalog);
    state.categoryLimits = sanitizeCategoryLimits(d.categoryLimits);
    state.currency = d.currency === 'USD' ? 'USD' : 'IQD';
    state.usdRate = Number(d.usdRate) > 0 ? Math.floor(Number(d.usdRate)) : 1500;
    state.lastPrices = sanitizePriceOverrides(d.lastPrices);
    updateCurrencyUI();
    saveState();
    render();
    closeModal(document.getElementById('snapshotsModal'));
    showToast('تم استرجاع النسخة: ' + snapshot.name, 'success');
  }

  function deleteSnapshot(id) {
    if (!state.snapshots) return;
    const index = state.snapshots.findIndex((s) => s.id === id);
    if (index === -1) return;
    state.snapshots.splice(index, 1);
    saveState();
    renderSnapshots();
    showToast('تم حذف النسخة.', 'success');
  }

  function renderSnapshots() {
    const list = document.getElementById('snapshotsList');
    if (!list) return;
    const snapshots = state.snapshots || [];
    if (snapshots.length === 0) {
      list.innerHTML = '<div class="snapshot-empty">لا توجد نسخ محفوظة بعد.</div>';
      return;
    }
    list.innerHTML = snapshots.map((s) => {
      const spent = Array.isArray(s.data.items)
        ? s.data.items.reduce((sum, it) => sum + (Math.floor(Number(it.price) || 0) * Math.max(1, Math.floor(Number(it.qty) || 1))), 0)
        : 0;
      const dateText = new Date(s.createdAt).toLocaleString('en-GB');
      return (
        '<div class="snapshot-card" data-snapshot-id="' + escapeHtml(s.id) + '">' +
          '<div class="snapshot-info">' +
            '<div class="snapshot-name">' + escapeHtml(s.name) + '</div>' +
            '<div class="snapshot-meta">' + escapeHtml(dateText) + ' • ' + formatMoney(spent) + ' • ' + (s.data.items ? s.data.items.length : 0) + ' مادة</div>' +
          '</div>' +
          '<div class="snapshot-actions">' +
            '<button type="button" class="btn-mini btn-primary" data-snapshot-load="' + escapeHtml(s.id) + '">استرجاع</button>' +
            '<button type="button" class="btn-mini btn-danger" data-snapshot-delete="' + escapeHtml(s.id) + '">حذف</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  // ---------------------------
  // Share list as text
  // ---------------------------
  function buildShareText() {
    const spent = getSpent();
    const remaining = getRemaining();
    const lines = [];
    lines.push('قائمة التسوق الشهري');
    lines.push('الميزانية: ' + formatMoney(state.budget));
    lines.push('المصروف: ' + formatMoney(spent));
    lines.push('المتبقي: ' + formatMoney(Math.max(0, remaining)));
    lines.push('');

    const groups = [
      { title: 'المواد الأساسية', key: 'primary' },
      { title: 'المواد الثانوية', key: 'secondary' }
    ];

    for (const g of groups) {
      const items = state.items.filter((it) => it.priority === g.key);
      if (items.length === 0) continue;
      lines.push('【' + g.title + '】');
      items.forEach((it, i) => {
        const mark = it.purchased ? '✓ ' : '• ';
        lines.push((i + 1) + '. ' + mark + it.name + ' - ' + formatMoney(itemTotal(it)) + (it.qty > 1 ? ' (x' + formatNumber(it.qty) + ')' : ''));
      });
      lines.push('');
    }

    if (state.items.length === 0) lines.push('القائمة فارغة.');
    return lines.join('\n');
  }

  function shareWhatsApp() {
    const text = buildShareText();
    const url = 'https://wa.me/?text=' + encodeURIComponent(text);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function shareList() {
    const text = buildShareText();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast('تم نسخ القائمة إلى الحافظة.', 'success');
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('تم نسخ القائمة إلى الحافظة.', 'success');
    } catch (e) {
      showToast('تعذر النسخ تلقائياً. جرّب الطباعة.', 'warn');
    }
  }

  // ---------------------------
  // Templates
  // ---------------------------
  const TEMPLATES = {
    basic: [
      { id: 'rice', qty: 2, priority: 'primary' },
      { id: 'oil', qty: 2, priority: 'primary' },
      { id: 'sugar', qty: 1, priority: 'primary' },
      { id: 'flour', qty: 1, priority: 'primary' },
      { id: 'tea', qty: 1, priority: 'primary' }
    ],
    protein: [
      { id: 'meat', qty: 2, priority: 'primary' },
      { id: 'chicken', qty: 2, priority: 'primary' },
      { id: 'eggs', qty: 1, priority: 'primary' },
      { id: 'milk', qty: 2, priority: 'primary' }
    ],
    cleaning: [
      { id: 'dish_soap', qty: 1, priority: 'primary' },
      { id: 'detergent', qty: 1, priority: 'primary' },
      { id: 'soap', qty: 2, priority: 'primary' },
      { id: 'tissues', qty: 2, priority: 'primary' }
    ],
    kitchen: [
      { id: 'foil', qty: 1, priority: 'secondary' },
      { id: 'nylon', qty: 1, priority: 'secondary' },
      { id: 'cups', qty: 1, priority: 'secondary' },
      { id: 'matches', qty: 1, priority: 'primary' }
    ]
  };

  function applyTemplate(templateKey) {
    const tpl = TEMPLATES[templateKey];
    if (!tpl) return;
    const all = getAllCatalog();
    let added = 0;
    let skipped = 0;
    for (const row of tpl) {
      const catItem = all.find((x) => x.id === row.id);
      if (!catItem) continue;
      const price = getCatalogPrice(catItem);
      const total = price * row.qty;
      const remaining = getRemaining();
      if (remaining <= 0 || total > remaining) { skipped++; continue; }
      const limitCheck = checkCategoryLimit(catItem.category, total);
      if (!limitCheck.ok) { skipped++; continue; }
      const existing = state.items.find((it) => it.name === catItem.name && it.price === price && it.priority === row.priority);
      if (existing) {
        existing.qty += row.qty;
      } else {
        state.items.push({
          id: uid(),
          name: catItem.name,
          price: price,
          qty: row.qty,
          unit: catItem.unit || 'قطعة',
          category: catItem.category || 'other',
          priority: row.priority,
          purchased: false,
          createdAt: Date.now()
        });
      }
      if (!state.lastPrices) state.lastPrices = {};
      state.lastPrices[catItem.name] = price;
      added++;
    }
    saveState();
    render();
    if (added > 0) showToast('تمت إضافة ' + added + ' مادة من القالب.' + (skipped ? ' وتم تخطي ' + skipped + ' مادة بسبب الميزانية أو السقوف.' : ''), skipped ? 'warn' : 'success');
    else showToast('لم يتم إضافة مواد: الميزانية أو السقوف لا تسمح بذلك.', 'warn');
  }

  // ---------------------------
  // Lock / unlock
  // ---------------------------
  let isUnlocked = true;
  function lockApp() {
    isUnlocked = false;
    const overlay = document.getElementById('unlockOverlay');
    overlay.classList.add('show');
    document.getElementById('unlockPassInput').value = '';
    document.getElementById('unlockWarning').textContent = '';
    setTimeout(() => document.getElementById('unlockPassInput').focus(), 80);
  }
  function unlockApp() {
    const pass = document.getElementById('unlockPassInput').value;
    if (simpleHash(pass) !== state.passHash) {
      document.getElementById('unlockWarning').textContent = 'كلمة السر غير صحيحة.';
      return;
    }
    isUnlocked = true;
    document.getElementById('unlockOverlay').classList.remove('show');
    showToast('تم فتح البرنامج.', 'success');
  }
  function handleLockAction() {
    const passInput = document.getElementById('lockPassInput');
    const confirmInput = document.getElementById('lockConfirmInput');
    const confirmField = document.getElementById('lockConfirmField');
    const warning = document.getElementById('lockWarning');
    const modal = document.getElementById('lockModal');
    const desc = document.getElementById('lockModalDesc');
    const okBtn = document.getElementById('okLockBtn');

    if (!state.passHash) {
      desc.textContent = 'اختر كلمة سر لقفل البرنامج (تُحفظ بصيغة مشفرة محلياً).';
      confirmField.style.display = 'flex';
      okBtn.textContent = 'تعيين وقفل';
    } else {
      desc.textContent = 'أدخل كلمة السر لقفل البرنامج.';
      confirmField.style.display = 'none';
      okBtn.textContent = 'قفل';
    }
    passInput.value = '';
    confirmInput.value = '';
    warning.textContent = '';
    openModal(modal);
    setTimeout(() => passInput.focus(), 80);
  }
  function confirmLock() {
    const pass = document.getElementById('lockPassInput').value;
    const warning = document.getElementById('lockWarning');
    if (!pass) { warning.textContent = 'يرجى إدخال كلمة السر.'; return; }
    if (!state.passHash) {
      const confirm = document.getElementById('lockConfirmInput').value;
      if (pass !== confirm) { warning.textContent = 'تأكيد كلمة السر غير مطابق.'; return; }
      state.passHash = simpleHash(pass);
      saveState();
    } else if (simpleHash(pass) !== state.passHash) {
      warning.textContent = 'كلمة السر غير صحيحة.';
      return;
    }
    closeModal(document.getElementById('lockModal'));
    lockApp();
  }

  // ---------------------------
  // Rendering
  // ---------------------------
  function render() {
    const spent = getSpent();
    const remaining = getRemaining();
    const percent = state.budget > 0 ? (spent / state.budget) * 100 : 0;
    const percentClamped = clamp(percent, 0, 100);
    const totals = getTotalsByPriority();

    // Summary numbers
    const budgetParts = formatMoneyParts(state.budget);
    budgetValueEl.textContent = budgetParts.value;
    document.querySelector('.budget-amount small').textContent = budgetParts.symbol;
    spentValueEl.textContent = formatMoney(spent);
    remainingValueEl.textContent = formatMoney(Math.max(0, remaining));
    percentValueEl.textContent = Math.round(percentClamped) + '%';
    itemsCountEl.textContent = String(state.items.length);
    if (purchasedValueEl) purchasedValueEl.textContent = formatMoney(getPurchasedTotal());

    // Progress
    progressFillEl.style.width = percentClamped + '%';
    progressFillEl.classList.toggle('is-warning', percent >= 75 && percent < 100);
    progressFillEl.classList.toggle('is-danger', percent >= 100);

    // Donut + sidebar badge
    const donut = document.getElementById('budgetDonut');
    if (donut) {
      donut.style.setProperty('--p', percentClamped + '%');
      donut.classList.toggle('is-warning', percent >= 75 && percent < 100);
      donut.classList.toggle('is-danger', percent >= 100);
    }
    const donutPercent = document.getElementById('donutPercent');
    if (donutPercent) donutPercent.textContent = Math.round(percentClamped) + '%';
    const sideBadge = document.getElementById('sideItemsBadge');
    if (sideBadge) sideBadge.textContent = String(state.items.length);

    // Remaining color
    remainingValueEl.classList.toggle('is-warning', remaining > 0 && percent >= 75);
    remainingValueEl.classList.toggle('is-danger', remaining <= 0);

    // Status
    if (remaining <= 0) {
      statusValueEl.textContent = 'بلغت الحد الأقصى';
      statusValueEl.className = 'stat-value status-full';
    } else if (percent >= 75) {
      statusValueEl.textContent = 'اقتربت من الحد';
      statusValueEl.className = 'stat-value status-warn';
    } else {
      statusValueEl.textContent = 'ضمن الميزانية';
      statusValueEl.className = 'stat-value status-ok';
    }

    // Form note / button state
    updateFormAvailability(remaining);

    // Lists
    renderList('primary', totals.primary);
    renderList('secondary', totals.secondary);

    // Category limits
    renderCategoryLimits();

    // Catalog
    renderCatalog();
  }

  function updateFormAvailability(remaining) {
    const isFull = remaining <= 0;
    addBtn.disabled = isFull;

    if (isFull) {
      formNote.classList.add('is-blocked');
      formNote.querySelector('span').textContent =
        'لقد وصلت إلى الميزانية المحددة (' + formatMoney(state.budget) + '). لا يمكن إضافة أي مادة جديدة حتى تحذف مادة من القائمة.';
    } else {
      formNote.classList.remove('is-blocked');
      formNote.querySelector('span').textContent =
        'المتبقي المتاح للإضافة: ' + formatMoney(remaining) + '. لن تتم إضافة المادة إذا تجاوز سعرها المبلغ المتبقي.';
    }
  }

  function renderCategoryLimits() {
    const box = document.getElementById('categoryLimitsGrid');
    if (!box) return;
    const limits = state.categoryLimits || {};
    const cats = [
      { key: 'food', label: 'غذائية' },
      { key: 'cleaning', label: 'تنظيف' },
      { key: 'kitchen', label: 'أدوات مطبخ' },
      { key: 'other', label: 'منزلية أخرى' }
    ];
    box.innerHTML = cats.map((c) => {
      const limit = Math.floor(Number(limits[c.key]) || 0);
      const spent = getCategorySpent(c.key);
      const pct = limit > 0 ? clamp((spent / limit) * 100, 0, 100) : 0;
      const over = limit > 0 && spent >= limit;
      const limitText = limit > 0 ? 'السقف: ' + formatMoney(limit) : 'لا يوجد سقف';
      return (
        '<div class="limit-card' + (over ? ' is-over' : '') + '">' +
          '<span class="limit-name">' + escapeHtml(c.label) + '</span>' +
          '<span class="limit-numbers"><strong>' + formatMoney(spent) + '</strong> / ' + escapeHtml(limitText) + '</span>' +
          '<div class="limit-bar"><span style="width:' + pct + '%"></span></div>' +
        '</div>'
      );
    }).join('');
  }

  function renderList(priority, total) {
    const listEl = priority === 'primary' ? primaryList : secondaryList;
    const emptyEl = priority === 'primary' ? primaryEmpty : secondaryEmpty;
    const totalEl = priority === 'primary' ? primaryTotalEl : secondaryTotalEl;

    let items = state.items.filter((it) => it.priority === priority);
    if (listFilter === 'pending') items = items.filter((it) => !it.purchased);
    if (listFilter === 'purchased') items = items.filter((it) => it.purchased);

    if (listSort === 'price-desc') items = items.slice().sort((a, b) => itemTotal(b) - itemTotal(a));
    else if (listSort === 'price-asc') items = items.slice().sort((a, b) => itemTotal(a) - itemTotal(b));
    else if (listSort === 'name') items = items.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    else if (listSort === 'purchased') items = items.slice().sort((a, b) => Number(a.purchased) - Number(b.purchased));

    totalEl.textContent = formatMoney(total);

    if (items.length === 0) {
      listEl.innerHTML = '';
      emptyEl.classList.add('show');
      emptyEl.querySelector('p').textContent = listFilter === 'all'
        ? (priority === 'primary' ? 'لا توجد مواد أساسية بعد.' : 'لا توجد مواد ثانوية بعد.')
        : (listFilter === 'pending' ? 'لا توجد مواد غير مشتراة.' : 'لا توجد مواد تم شراؤها.');
      return;
    }

    emptyEl.classList.remove('show');
    listEl.innerHTML = items.map((item, index) => {
      const totalPrice = itemTotal(item);
      const totalParts = formatMoneyParts(totalPrice);
      const qtyLabel = 'الكمية: ' + formatNumber(item.qty) + ' ' + escapeHtml(item.unit || 'قطعة');
      const unitLabel = 'سعر الوحدة: ' + formatMoney(item.price);
      const metaExtra = '<span class="meta-dot" aria-hidden="true"></span><span>' + escapeHtml(unitLabel) + '</span>';
      const purchasedMeta = item.purchased
        ? '<span class="meta-dot" aria-hidden="true"></span><span class="purchased-label">تم الشراء</span>'
        : '';

      return (
        '<li class="item' + (item.purchased ? ' is-purchased' : '') + '" data-id="' + escapeHtml(item.id) + '">' +
          '<div class="item-main">' +
            '<button type="button" class="item-check" data-action="toggle-purchased" data-id="' + escapeHtml(item.id) + '" aria-label="' + (item.purchased ? 'إلغاء علامة الشراء' : 'تحديد كمشترى') + '" title="' + (item.purchased ? 'إلغاء علامة الشراء' : 'تم الشراء') + '">' +
              (item.purchased ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' : '') +
            '</button>' +
            '<span class="item-index">' + (index + 1) + '</span>' +
            '<div class="item-info">' +
              '<span class="item-name">' + escapeHtml(item.name) + '</span>' +
              '<div class="item-meta">' +
                '<span>' + qtyLabel + '</span>' +
                metaExtra +
                purchasedMeta +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="item-side">' +
            '<span class="item-price">' + totalParts.value + ' <small>' + totalParts.symbol + '</small></span>' +
            '<button type="button" class="item-delete" data-action="delete" data-id="' + escapeHtml(item.id) + '" aria-label="حذف ' + escapeHtml(item.name) + '" title="حذف">' +
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>' +
                '<path d="M10 11v6"/><path d="M14 11v6"/>' +
              '</svg>' +
            '</button>' +
          '</div>' +
        '</li>'
      );
    }).join('');
  }

  // ---------------------------
  // Actions
  // ---------------------------
  function addItem(payload) {
    const name = normalizeName(payload.name);
    const price = Math.floor(Number(payload.price));
    const qty = Math.floor(Number(payload.qty));
    const unit = normalizeName(payload.unit || 'قطعة').slice(0, 20) || 'قطعة';
    const category = ['food', 'cleaning', 'kitchen', 'other'].includes(payload.category) ? payload.category : 'other';
    const priority = payload.priority === 'secondary' ? 'secondary' : 'primary';

    if (!name) {
      showToast('يرجى إدخال اسم المادة.', 'error');
      nameInput.focus();
      return false;
    }
    if (!Number.isFinite(price) || price <= 0) {
      showToast('يرجى إدخال سعر صحيح.', 'error');
      priceInput.focus();
      return false;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('يرجى إدخال كمية صحيحة.', 'error');
      qtyInput.focus();
      return false;
    }

    const total = price * qty;
    const remaining = getRemaining();

    // HARD CAP: cannot add when budget is reached or item exceeds remaining
    if (remaining <= 0) {
      showToast('لا يمكن الإضافة: لقد وصلت إلى الميزانية المحددة.', 'error');
      render();
      return false;
    }
    if (total > remaining) {
      showToast(
        'لا يمكن الإضافة. تكلفة هذه المادة (' + formatMoney(total) + ') أكبر من المبلغ المتبقي (' + formatMoney(remaining) + ').',
        'error'
      );
      return false;
    }

    const limitCheck = checkCategoryLimit(category, total);
    if (!limitCheck.ok) {
      showToast(limitCheck.message, 'error');
      return false;
    }

    const item = {
      id: uid(),
      name: name.slice(0, 60),
      price: price,
      qty: qty,
      unit: unit,
      category: category,
      priority: priority,
      purchased: false,
      createdAt: Date.now()
    };

    state.items.push(item);
    if (!state.lastPrices) state.lastPrices = {};
    state.lastPrices[item.name] = item.price;
    saveState();
    render();

    const remainingAfter = getRemaining();
    if (remainingAfter === 0) {
      showToast('تمت الإضافة. لقد استنفدت الميزانية بالكامل.', 'warn');
    } else {
      showToast('تمت إضافة "' + item.name + '" بنجاح.', 'success');
    }
    return true;
  }

  function togglePurchased(id) {
    const item = state.items.find((it) => it.id === id);
    if (!item) return;
    item.purchased = !item.purchased;
    saveState();
    render();
    showToast(item.purchased ? 'تم تحديد "' + item.name + '" كمشترى.' : 'تم إلغاء علامة الشراء عن "' + item.name + '".', 'success');
  }

  function deleteItem(id) {
    const index = state.items.findIndex((it) => it.id === id);
    if (index === -1) return;
    const [removed] = state.items.splice(index, 1);
    saveState();
    render();
    showToast('تم حذف "' + removed.name + '".', 'success');
  }

  function clearAll() {
    if (state.items.length === 0) {
      showToast('القائمة فارغة بالفعل.', 'warn');
      return;
    }
    state.items = [];
    saveState();
    render();
    showToast('تم مسح كل المواد من القائمة.', 'success');
  }

  function setBudget(newBudget) {
    const budget = Math.floor(Number(newBudget));
    if (!Number.isFinite(budget) || budget <= 0) {
      return { ok: false, message: 'يرجى إدخال مبلغ صحيح أكبر من صفر.' };
    }
    const spent = getSpent();
    if (budget < spent) {
      return {
        ok: false,
        message: 'لا يمكن جعل الميزانية أقل من المصروف الحالي (' + formatNumber(spent) + ' د.ع). احذف بعض المواد أولاً أو أدخل مبلغاً أكبر.'
      };
    }
    state.budget = budget;
    saveState();
    render();
    return { ok: true };
  }

  // ---------------------------
  // Modal helpers
  // ---------------------------
  function openModal(overlay) {
    overlay.classList.add('show');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(overlay) {
    overlay.classList.remove('show');
    // only unlock scroll if no other modal is open
    if (!document.querySelector('.modal-overlay.show')) {
      document.body.style.overflow = '';
    }
  }

  function openBudgetModal() {
    budgetInput.value = String(state.budget);
    budgetWarning.textContent = '';
    openModal(budgetModal);
    setTimeout(() => {
      budgetInput.focus();
      budgetInput.select();
    }, 50);
  }

  function closeBudgetModalFn() {
    budgetWarning.textContent = '';
    closeModal(budgetModal);
  }

  let confirmAction = null;
  function openConfirm(message, onOk, opts) {
    const options = opts || {};
    confirmMessage.textContent = message;
    document.getElementById('confirmTitle').textContent = options.title || 'تأكيد';
    okConfirmBtn.textContent = options.okLabel || 'تأكيد';
    confirmAction = onOk;
    openModal(confirmModal);
    setTimeout(() => okConfirmBtn.focus(), 50);
  }
  function closeConfirm() {
    confirmAction = null;
    closeModal(confirmModal);
  }

  // ---------------------------
  // Toast
  // ---------------------------
  function showToast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  // ---------------------------
  // Events
  // ---------------------------
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const ok = addItem({
      name: nameInput.value,
      price: priceInput.value,
      qty: qtyInput.value,
      unit: document.getElementById('itemUnit').value,
      category: document.getElementById('itemCategory').value,
      priority: getSelectedPriority()
    });

    if (ok) {
      const keepPriority = getSelectedPriority();
      form.reset();
      // restore priority and qty default
      const toCheck = form.querySelector('input[name="priority"][value="' + keepPriority + '"]');
      if (toCheck) toCheck.checked = true;
      qtyInput.value = '1';
      document.getElementById('itemUnit').value = 'كيلو';
      document.getElementById('itemCategory').value = 'other';
      nameInput.focus();
    }
  });

  // ---------------------------
  // Category limits modal
  // ---------------------------
  const limitsModal = document.getElementById('limitsModal');
  const limitsWarning = document.getElementById('limitsWarning');
  const saveLimitsBtn = document.getElementById('saveLimitsBtn');
  const cancelLimitsBtn = document.getElementById('cancelLimitsBtn');
  const closeLimitsModalBtn = document.getElementById('closeLimitsModal');
  const editLimitsBtn = document.getElementById('editLimitsBtn');

  function openLimitsModal() {
    const limits = state.categoryLimits || {};
    document.getElementById('limitFood').value = String(limits.food || 0);
    document.getElementById('limitCleaning').value = String(limits.cleaning || 0);
    document.getElementById('limitKitchen').value = String(limits.kitchen || 0);
    document.getElementById('limitOther').value = String(limits.other || 0);
    limitsWarning.textContent = '';
    openModal(limitsModal);
  }
  function closeLimitsModal() {
    limitsWarning.textContent = '';
    closeModal(limitsModal);
  }
  function saveLimits() {
    const next = {
      food: Math.max(0, Math.floor(Number(document.getElementById('limitFood').value) || 0)),
      cleaning: Math.max(0, Math.floor(Number(document.getElementById('limitCleaning').value) || 0)),
      kitchen: Math.max(0, Math.floor(Number(document.getElementById('limitKitchen').value) || 0)),
      other: Math.max(0, Math.floor(Number(document.getElementById('limitOther').value) || 0))
    };
    const cats = [
      { key: 'food', label: 'الغذائية' },
      { key: 'cleaning', label: 'التنظيف' },
      { key: 'kitchen', label: 'أدوات المطبخ' },
      { key: 'other', label: 'المنزلية الأخرى' }
    ];
    for (const c of cats) {
      if (next[c.key] > 0 && getCategorySpent(c.key) > next[c.key]) {
        limitsWarning.textContent = 'لا يمكن جعل سقف ' + c.label + ' أقل من المصروف الحالي (' + formatNumber(getCategorySpent(c.key)) + ' د.ع).';
        return;
      }
    }
    state.categoryLimits = next;
    saveState();
    render();
    closeLimitsModal();
    showToast('تم حفظ سقوف التصنيفات.', 'success');
  }
  if (editLimitsBtn) editLimitsBtn.addEventListener('click', openLimitsModal);
  if (closeLimitsModalBtn) closeLimitsModalBtn.addEventListener('click', closeLimitsModal);
  if (cancelLimitsBtn) cancelLimitsBtn.addEventListener('click', closeLimitsModal);
  if (saveLimitsBtn) saveLimitsBtn.addEventListener('click', saveLimits);
  if (limitsModal) {
    limitsModal.addEventListener('click', (e) => { if (e.target === limitsModal) closeLimitsModal(); });
    limitsModal.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveLimitsBtn.click(); }
    });
  }

  // ---------------------------
  // Price modal
  // ---------------------------
  const priceModal = document.getElementById('priceModal');
  const priceModalDesc = document.getElementById('priceModalDesc');
  const catalogPriceInput = document.getElementById('priceInput');
  const priceWarning = document.getElementById('priceWarning');
  const savePriceBtn = document.getElementById('savePriceBtn');
  const cancelPriceBtn = document.getElementById('cancelPriceBtn');
  const closePriceModalBtn = document.getElementById('closePriceModal');
  let editingCatalogId = null;

  function openPriceModal(catalogId) {
    const item = getAllCatalog().find((x) => x.id === catalogId);
    if (!item || !priceModal) return;
    editingCatalogId = catalogId;
    priceModalDesc.textContent = 'عدّل سعر "' + item.name + '" (' + item.unitLabel + '). السعر الافتراضي: ' + formatNumber(item.price) + ' د.ع.';
    catalogPriceInput.value = String(getCatalogPrice(item));
    priceWarning.textContent = '';
    openModal(priceModal);
    setTimeout(() => { catalogPriceInput.focus(); catalogPriceInput.select(); }, 50);
  }
  function closePriceModal() {
    editingCatalogId = null;
    priceWarning.textContent = '';
    if (priceModal) closeModal(priceModal);
  }

  if (savePriceBtn) {
    savePriceBtn.addEventListener('click', () => {
      if (!editingCatalogId) return;
      const result = setCatalogPrice(editingCatalogId, catalogPriceInput.value);
      if (!result.ok) {
        priceWarning.textContent = result.message;
        return;
      }
      const item = getAllCatalog().find((x) => x.id === editingCatalogId);
      closePriceModal();
      showToast('تم حفظ سعر "' + (item ? item.name : 'المادة') + '".', 'success');
    });
  }
  if (cancelPriceBtn) cancelPriceBtn.addEventListener('click', closePriceModal);
  if (closePriceModalBtn) closePriceModalBtn.addEventListener('click', closePriceModal);
  if (priceModal) {
    priceModal.addEventListener('click', (e) => { if (e.target === priceModal) closePriceModal(); });
  }
  if (catalogPriceInput) {
    catalogPriceInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); savePriceBtn.click(); }
    });
  }

  // ---------------------------
  // Export / Import / Print
  // ---------------------------
  function exportData() {
    const payload = {
      schema: 'shopping-budget-v1',
      exportedAt: new Date().toISOString(),
      data: {
        budget: state.budget,
        items: state.items,
        priceOverrides: state.priceOverrides || {},
        customCatalog: state.customCatalog || [],
        snapshots: state.snapshots || [],
        categoryLimits: state.categoryLimits || { food: 0, cleaning: 0, kitchen: 0, other: 0 },
        currency: state.currency || 'IQD',
        usdRate: state.usdRate || 1500,
        lastPrices: state.lastPrices || {},
        passHash: state.passHash || ''
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const date = new Date();
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    a.href = url;
    a.download = 'shopping-budget-' + y + '-' + m + '-' + d + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('تم تصدير الملف بنجاح.', 'success');
  }

  function importDataFromFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const data = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object'
          ? parsed.data
          : parsed; // accept raw state too

        if (!data || typeof data !== 'object') throw new Error('bad');

        const budget = Number(data.budget);
        const items = Array.isArray(data.items) ? data.items : [];
        const priceOverrides = sanitizePriceOverrides(data.priceOverrides);

        const cleanItems = items
          .filter((it) => it && typeof it === 'object')
          .map((it) => ({
            id: typeof it.id === 'string' ? it.id : uid(),
            name: normalizeName(it.name).slice(0, 60),
            price: Math.max(0, Math.floor(Number(it.price) || 0)),
            qty: Math.max(1, Math.floor(Number(it.qty) || 1)),
            unit: normalizeName(it.unit || 'قطعة').slice(0, 20) || 'قطعة',
            category: ['food', 'cleaning', 'kitchen', 'other'].includes(it.category) ? it.category : inferCategoryByName(it.name),
            priority: it.priority === 'secondary' ? 'secondary' : 'primary',
            purchased: Boolean(it.purchased),
            createdAt: Number(it.createdAt) || Date.now()
          }))
          .filter((it) => it.name && it.price > 0);

        const nextState = {
          budget: Number.isFinite(budget) && budget > 0 ? Math.floor(budget) : DEFAULT_BUDGET,
          items: cleanItems,
          priceOverrides: priceOverrides,
          customCatalog: sanitizeCustomCatalog(data.customCatalog),
          snapshots: sanitizeSnapshots(data.snapshots),
          categoryLimits: sanitizeCategoryLimits(data.categoryLimits),
          currency: data.currency === 'USD' ? 'USD' : 'IQD',
          usdRate: Number(data.usdRate) > 0 ? Math.floor(Number(data.usdRate)) : 1500,
          lastPrices: sanitizePriceOverrides(data.lastPrices),
          passHash: typeof data.passHash === 'string' ? data.passHash : ''
        };

        const applyImport = () => {
          state = nextState;
          updateCurrencyUI();
          saveState();
          render();
          showToast('تم استيراد البيانات بنجاح.', 'success');
        };

        const hasExisting = state.items.length > 0 || (state.priceOverrides && Object.keys(state.priceOverrides).length > 0) || state.budget !== DEFAULT_BUDGET;
        if (hasExisting) {
          openConfirm('سيتم استبدال البيانات الحالية بالبيانات الموجودة في الملف. هل تريد المتابعة؟', () => {
            applyImport();
            closeConfirm();
          }, { title: 'تأكيد الاستيراد', okLabel: 'نعم، استورد' });
        } else {
          applyImport();
        }
      } catch (err) {
        showToast('فشل الاستيراد. تأكد أن الملف بصيغة JSON صحيحة.', 'error');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function printList() {
    window.print();
  }

  // Currency toggle & rate
  const currencyToggle = document.getElementById('currencyToggle');
  const usdRateRow = document.getElementById('usdRateRow');
  const usdRateInput = document.getElementById('usdRate');
  function updateCurrencyUI() {
    document.querySelectorAll('.currency-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-currency') === state.currency);
    });
    if (usdRateRow) usdRateRow.classList.toggle('show', state.currency === 'USD');
    if (usdRateInput) usdRateInput.value = String(state.usdRate || 1500);
  }
  if (currencyToggle) {
    currencyToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-currency]');
      if (!btn) return;
      state.currency = btn.getAttribute('data-currency') === 'USD' ? 'USD' : 'IQD';
      saveState();
      updateCurrencyUI();
      render();
    });
  }
  if (usdRateInput) {
    usdRateInput.addEventListener('change', () => {
      const rate = Math.floor(Number(usdRateInput.value));
      if (Number.isFinite(rate) && rate > 0) {
        state.usdRate = rate;
        saveState();
        render();
        showToast('تم تحديث سعر الصرف.', 'success');
      } else {
        usdRateInput.value = String(state.usdRate || 1500);
      }
    });
  }

  // WhatsApp
  const whatsappBtn = document.getElementById('whatsappBtn');
  if (whatsappBtn) whatsappBtn.addEventListener('click', shareWhatsApp);

  // Templates
  const templatesGrid = document.getElementById('templatesGrid');
  if (templatesGrid) {
    templatesGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-template]');
      if (!card) return;
      applyTemplate(card.getAttribute('data-template'));
    });
  }

  // Lock
  const lockBtn = document.getElementById('lockBtn');
  const lockModal = document.getElementById('lockModal');
  const closeLockModalBtn = document.getElementById('closeLockModal');
  const cancelLockBtn = document.getElementById('cancelLockBtn');
  const okLockBtn = document.getElementById('okLockBtn');
  const unlockBtn = document.getElementById('unlockBtn');
  const unlockPassInput = document.getElementById('unlockPassInput');
  if (lockBtn) lockBtn.addEventListener('click', handleLockAction);
  if (closeLockModalBtn) closeLockModalBtn.addEventListener('click', () => closeModal(lockModal));
  if (cancelLockBtn) cancelLockBtn.addEventListener('click', () => closeModal(lockModal));
  if (okLockBtn) okLockBtn.addEventListener('click', confirmLock);
  if (unlockBtn) unlockBtn.addEventListener('click', unlockApp);
  if (unlockPassInput) {
    unlockPassInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockApp(); });
  }
  if (lockModal) {
    lockModal.addEventListener('click', (e) => { if (e.target === lockModal) closeModal(lockModal); });
    lockModal.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); okLockBtn.click(); }
    });
  }

  // PWA install prompt
  let deferredInstallPrompt = null;
  const installBtn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) installBtn.style.display = 'inline-flex';
  });
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installBtn.style.display = 'none';
      if (choice && choice.outcome === 'accepted') showToast('تم تثبيت التطبيق.', 'success');
    });
  }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // List filter & sort
  const listFilters = document.getElementById('listFilters');
  if (listFilters) {
    listFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      listFilter = btn.getAttribute('data-filter') || 'all';
      listFilters.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === btn));
      render();
    });
  }
  const sortSelect = document.getElementById('sortSelect');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      listSort = e.target.value || 'default';
      render();
    });
  }

  // Custom catalog form
  const customCatalogForm = document.getElementById('customCatalogForm');
  if (customCatalogForm) {
    customCatalogForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const ok = addCustomCatalogItem({
        name: document.getElementById('customName').value,
        price: document.getElementById('customPrice').value,
        unit: document.getElementById('customUnit').value,
        category: document.getElementById('customCategory').value,
        priority: document.getElementById('customPriority').value
      });
      if (ok) {
        customCatalogForm.reset();
        document.getElementById('customUnit').value = 'قطعة';
        document.getElementById('customCategory').value = 'other';
        document.getElementById('customPriority').value = 'primary';
        document.getElementById('customName').focus();
      }
    });
  }

  // Snapshots modal
  const snapshotsModal = document.getElementById('snapshotsModal');
  const snapshotsListBtn = document.getElementById('snapshotsListBtn');
  const snapshotBtn = document.getElementById('snapshotBtn');
  const closeSnapshotsModalBtn = document.getElementById('closeSnapshotsModal');
  const cancelSnapshotsBtn = document.getElementById('cancelSnapshotsBtn');

  function openSnapshotsModal() {
    renderSnapshots();
    openModal(snapshotsModal);
  }
  function closeSnapshotsModal() {
    closeModal(snapshotsModal);
  }
  if (snapshotBtn) snapshotBtn.addEventListener('click', saveSnapshot);
  if (snapshotsListBtn) snapshotsListBtn.addEventListener('click', openSnapshotsModal);
  if (closeSnapshotsModalBtn) closeSnapshotsModalBtn.addEventListener('click', closeSnapshotsModal);
  if (cancelSnapshotsBtn) cancelSnapshotsBtn.addEventListener('click', closeSnapshotsModal);
  if (snapshotsModal) {
    snapshotsModal.addEventListener('click', (e) => {
      if (e.target === snapshotsModal) closeSnapshotsModal();
      const loadBtn = e.target.closest('[data-snapshot-load]');
      if (loadBtn) {
        const id = loadBtn.getAttribute('data-snapshot-load');
        if (id) {
          openConfirm('سيتم استبدال البيانات الحالية بالنسخة المحفوظة. هل تريد المتابعة؟', () => {
            loadSnapshot(id);
            closeConfirm();
          }, { title: 'تأكيد الاسترجاع', okLabel: 'نعم، استرجع' });
        }
        return;
      }
      const delBtn = e.target.closest('[data-snapshot-delete]');
      if (delBtn) {
        const id = delBtn.getAttribute('data-snapshot-delete');
        if (id) deleteSnapshot(id);
      }
    });
  }

  // Share
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', shareList);

  // Catalog events
  const catalogTabs = document.getElementById('catalogTabs');
  const catalogSearch = document.getElementById('catalogSearch');

  if (catalogTabs) {
    catalogTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      catalogFilter = btn.getAttribute('data-cat') || 'all';
      catalogTabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === btn));
      renderCatalog();
    });
  }

  if (catalogSearch) {
    catalogSearch.addEventListener('input', (e) => {
      catalogQuery = e.target.value || '';
      renderCatalog();
    });
  }

  document.addEventListener('click', (e) => {
    const addBtnEl = e.target.closest('[data-catalog-add]');
    if (!addBtnEl) return;
    const id = addBtnEl.getAttribute('data-catalog-add');
    if (id) addFromCatalog(id);
  });

  document.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-catalog-edit]');
    if (editBtn) {
      const id = editBtn.getAttribute('data-catalog-edit');
      if (id) openPriceModal(id);
      return;
    }
    const resetBtn = e.target.closest('[data-catalog-reset]');
    if (resetBtn) {
      const id = resetBtn.getAttribute('data-catalog-reset');
      if (id) {
        const item = getAllCatalog().find((x) => x.id === id);
        resetCatalogPrice(id);
        showToast('تم إرجاع السعر الافتراضي' + (item ? ' لـ "' + item.name + '"' : '') + '.', 'success');
      }
      return;
    }
    const deleteCustomBtn = e.target.closest('[data-catalog-delete]');
    if (deleteCustomBtn) {
      const id = deleteCustomBtn.getAttribute('data-catalog-delete');
      if (id) {
        openConfirm('سيتم حذف هذه المادة من الكتالوج المخصص. هل تريد المتابعة؟', () => {
          deleteCustomCatalogItem(id);
          closeConfirm();
        }, { title: 'حذف مادة مخصصة', okLabel: 'نعم، احذف' });
      }
    }
  });

  // Delegate item action clicks (delete / toggle purchased)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');
    if (!id) return;
    if (action === 'delete') deleteItem(id);
    else if (action === 'toggle-purchased') togglePurchased(id);
  });

  // Budget modal
  editBudgetBtn.addEventListener('click', openBudgetModal);
  closeBudgetModal.addEventListener('click', closeBudgetModalFn);
  cancelBudgetBtn.addEventListener('click', closeBudgetModalFn);
  saveBudgetBtn.addEventListener('click', () => {
    const result = setBudget(budgetInput.value);
    if (!result.ok) {
      budgetWarning.textContent = result.message;
      return;
    }
    closeBudgetModalFn();
    showToast('تم تحديث الميزانية إلى ' + formatMoney(state.budget) + '.', 'success');
  });
  budgetInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveBudgetBtn.click();
    }
  });

  // Close modals on overlay click
  budgetModal.addEventListener('click', (e) => {
    if (e.target === budgetModal) closeBudgetModalFn();
  });
  confirmModal.addEventListener('click', (e) => {
    if (e.target === confirmModal) closeConfirm();
  });

  // Confirm modal
  clearAllBtn.addEventListener('click', () => {
    if (state.items.length === 0) {
      showToast('القائمة فارغة بالفعل.', 'warn');
      return;
    }
    openConfirm('سيتم حذف جميع المواد من القائمة. هل تريد المتابعة؟', () => {
      clearAll();
      closeConfirm();
    }, { title: 'تأكيد المسح', okLabel: 'نعم، امسح' });
  });
  closeConfirmModal.addEventListener('click', closeConfirm);
  cancelConfirmBtn.addEventListener('click', closeConfirm);
  okConfirmBtn.addEventListener('click', () => {
    if (typeof confirmAction === 'function') confirmAction();
  });

  // Export / Import / Print / Reset prices
  const exportBtn = document.getElementById('exportBtn');
  const importBtn = document.getElementById('importBtn');
  const printBtn = document.getElementById('printBtn');
  const importFileInput = document.getElementById('importFileInput');
  const resetPricesBtn = document.getElementById('resetPricesBtn');

  if (exportBtn) exportBtn.addEventListener('click', exportData);
  if (printBtn) printBtn.addEventListener('click', printList);
  if (importBtn && importFileInput) {
    importBtn.addEventListener('click', () => importFileInput.click());
    importFileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importDataFromFile(file);
      importFileInput.value = '';
    });
  }
  if (resetPricesBtn) {
    resetPricesBtn.addEventListener('click', () => {
      const hasOverrides = state.priceOverrides && Object.keys(state.priceOverrides).length > 0;
      if (!hasOverrides) {
        showToast('الأسعار كلها على الوضع الافتراضي بالفعل.', 'warn');
        return;
      }
      openConfirm('سيتم إرجاع جميع أسعار الكتالوج إلى القيم الافتراضية. هل تريد المتابعة؟', () => {
        resetAllCatalogPrices();
        closeConfirm();
        showToast('تم إرجاع جميع الأسعار إلى الوضع الافتراضي.', 'success');
      });
    });
  }

  // Global escape to close modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (confirmModal.classList.contains('show')) closeConfirm();
      else if (budgetModal.classList.contains('show')) closeBudgetModalFn();
      else if (priceModal && priceModal.classList.contains('show')) closePriceModal();
      else if (limitsModal && limitsModal.classList.contains('show')) closeLimitsModal();
      else if (lockModal && lockModal.classList.contains('show')) closeModal(lockModal);
      else if (snapshotsModal && snapshotsModal.classList.contains('show')) closeSnapshotsModal();
    }
  });

  // Guard against typing negative/invalid via scroll or manual weirdness (soft)
  priceInput.addEventListener('input', () => {
    // no-op, validation happens on submit; keeps UX smooth
  });

  // ---------------------------
  // Init
  // ---------------------------
  function init() {
    updateCurrencyUI();
    render();

    const todayDate = document.getElementById('todayDate');
    if (todayDate) {
      todayDate.textContent = new Date().toLocaleDateString('ar', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
      });
    }

    // Sidebar shortcuts
    const sideSnapshotsBtn = document.getElementById('sideSnapshotsBtn');
    const sideLimitsBtn = document.getElementById('sideLimitsBtn');
    const sideExportBtn = document.getElementById('sideExportBtn');
    const topLockBtn = document.getElementById('topLockBtn');
    if (sideSnapshotsBtn) sideSnapshotsBtn.addEventListener('click', openSnapshotsModal);
    if (sideLimitsBtn) sideLimitsBtn.addEventListener('click', openLimitsModal);
    if (sideExportBtn) sideExportBtn.addEventListener('click', exportData);
    if (topLockBtn) topLockBtn.addEventListener('click', handleLockAction);

    document.querySelectorAll('.side-nav .nav-item[href]').forEach((link) => {
      link.addEventListener('click', () => {
        document.querySelectorAll('.side-nav .nav-item').forEach((n) => n.classList.remove('active'));
        link.classList.add('active');
      });
    });

    if (state.passHash) lockApp();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();













