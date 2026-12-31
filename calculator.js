'use strict';

// 输入和计算不依赖页面，浏览器直接加载，Node 可单独测试。
const PositionCalculator = (() => {
  const fields = {
    capital: '总资金', risk: '单笔风险', entry: '入场价',
    stop: '止损价', lev: '杠杆', tp: '止盈价'
  };
  const required = ['capital', 'risk', 'entry', 'stop'];

  function validate(raw) {
    const inputs = {};
    const errors = {};
    for (const [key, label] of Object.entries(fields)) {
      const value = raw[key];
      if (value == null || value === '') continue;
      const n = Number(value);
      if (!Number.isFinite(n)) errors[key] = '请输入有效数字';
      else if (key === 'risk' && (n <= 0 || n > 100)) errors.risk = '风险须大于 0 且不超过 100%';
      else if (key === 'lev' && n < 1) errors.lev = '杠杆不能小于 1 倍';
      else if (n <= 0) errors[key] = label + '须大于 0';
      else inputs[key] = n;
    }
    const { entry, stop, tp } = inputs;
    if (entry && stop) {
      if (entry === stop) errors.stop = '止损价不能等于入场价';
      else if (tp && stop < entry && tp <= entry) errors.tp = '做多时止盈价须高于入场价';
      else if (tp && stop > entry && tp >= entry) errors.tp = '做空时止盈价须低于入场价';
    }
    return { inputs, errors };
  }

  // 先把同精度报价换成整数再相减，避免很小的价差放大浮点误差。
  function decimals(n) {
    const [mantissa, exponent = 0] = String(n).split('e');
    return Math.max(0, (mantissa.split('.')[1] || '').length - Number(exponent));
  }

  function gap(a, b) {
    const scale = 10 ** Math.max(decimals(a), decimals(b));
    if (Math.max(a, b) * scale <= Number.MAX_SAFE_INTEGER) {
      return Math.abs(Math.round(a * scale) - Math.round(b * scale)) / scale;
    }
    return Math.abs(a - b);
  }

  function calculate(raw) {
    const { inputs, errors } = validate(raw);
    if (required.some(key => !inputs[key]) || errors.stop) return { errors, result: null };
    const { capital, risk, entry, stop, lev, tp } = inputs;
    const long = stop < entry;
    const distance = gap(entry, stop);
    const loss = capital * (risk / 100);
    const size = loss / distance;
    const value = size * entry;
    const margin = lev ? value / lev : null;
    const effective = value / capital;
    const stopRate = distance / entry * 100;

    // 逐仓简化估算，未计维持保证金和费用。1 倍多仓的理论边界为零。
    const liq = lev && (lev > 1 || !long) ? entry + (long ? -1 : 1) * (entry / lev) : null;
    const gain = tp && !errors.tp ? gap(tp, entry) : null;
    const profit = gain ? size * gain : null;
    const tpRate = gain ? gain / entry * 100 : null;
    const ratio = gain ? gain / distance : null;
    const roi = gain && lev ? tpRate * lev : null;
    const metrics = { loss, size, value, margin, effective, stopRate, liq, profit, tpRate, ratio, roi };
    if (Object.values(metrics).some(n => n !== null && (!Number.isFinite(n) || n <= 0))) {
      errors.stop = '计算超出范围，请检查金额、价差和杠杆';
      return { errors, result: null };
    }

    // 两个阈值都按未格式化的值判断，兼顾刚好相等时的舍入误差。
    const insufficient = margin != null && margin > capital * (1 + 4 * Number.EPSILON);
    const boundary = lev ? entry / lev : null;
    const samePrice = liq != null && Math.abs(distance - boundary) <= boundary * 4 * Number.EPSILON;
    const atRisk = liq != null && (samePrice || distance > boundary);
    const stopGap = liq == null ? null : samePrice ? 0 : Math.abs(distance - boundary);
    return { errors, result: { ...inputs, ...metrics, long, insufficient, atRisk, stopGap } };
  }

  function format(n, min = 2, max = min) {
    // 很小的非零值保留至少两位有效数字，超出常规显示范围时使用科学计数。
    if (n >= 1e15 || (n > 0 && n < 1e-12)) return n.toExponential(6);
    if (n > 0 && n < 0.01) max = Math.max(max, 1 - Math.floor(Math.log10(n)));
    return n.toLocaleString('zh-CN', { minimumFractionDigits: min, maximumFractionDigits: max });
  }

  function price(n) {
    const digits = decimals(n);
    if (digits > 20 || n >= 1e15 || n < 1e-12) return String(n);
    const min = n >= 1 ? 2 : 0;
    return format(n, min, Math.max(min, digits));
  }

  function percent(n) {
    return format(n, 2, n < 0.1 ? 3 : 2) + '%';
  }

  function liquidationPrice(r) {
    if (r?.liq == null) return '—';
    if (r.stopGap === 0) return price(r.stop);
    // 接近止损时增加小数位，避免两个不同价格显示成相同数字。
    const digits = Math.max(2, decimals(r.entry), decimals(r.stop), -Math.floor(Math.log10(r.stopGap)));
    return format(r.liq, 2, Math.min(20, digits));
  }

  return { fields, required, calculate, format, price, percent, liquidationPrice };
})();

if (typeof module !== 'undefined') module.exports = PositionCalculator;
