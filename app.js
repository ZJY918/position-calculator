'use strict';

(() => {
  const { fields, required, calculate, format, price, percent, liquidationPrice } = PositionCalculator;
  const ids = Object.keys(fields);
  const storeKey = 'poscalc_v1';
  const $ = id => document.getElementById(id);
  const set = (id, value) => {
    if ($(id).textContent !== value) $(id).textContent = value;
  };
  const touched = new Set();
  let copyText = '';
  let copyTimer;
  let copyVersion = 0;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey));
      if (!saved) return;
      for (const id of ids) {
        if (typeof saved[id] === 'string') $(id).value = saved[id];
      }
    } catch { /* 禁用本地存储时仍可计算。 */ }
  }

  function save() {
    const data = Object.fromEntries(ids.map(id => [id, $(id).value]));
    try {
      localStorage.setItem(storeKey, JSON.stringify(data));
    } catch { /* 仅保留本次输入。 */ }
  }

  function renderErrors(raw, errors) {
    for (const id of ids) {
      const missing = required.includes(id) && touched.has(id) && raw[id] === '';
      const message = errors[id] || (missing ? '请输入' + fields[id] : '');
      $(id).setAttribute('aria-invalid', String(!!message));
      set(id + 'Error', message);
    }
  }

  function renderWarning(name, show, reason, detail) {
    const panel = $(name + 'Warning');
    panel.hidden = !show;
    if (!show) panel.open = false;
    set(name + 'Reason', reason);
    set(name + 'Detail', detail);
  }

  function renderResult(r) {
    const warnings = [];
    let marginReason = '', marginDetail = '', stopReason = '', stopDetail = '';
    const liq = liquidationPrice(r);
    if (r?.insufficient) {
      marginReason = '所需保证金比总资金多 ' + format(r.margin - r.capital, 0, 2) + ' USDT。';
      marginDetail = '保证金占总资金 ' + format(r.margin / r.capital * 100) +
        '%。按当前杠杆，全部资金对应的仓位上限为 ' + format(r.capital * r.lev) + ' USDT（未计费用）。';
      warnings.push('保证金不足，' + marginReason);
    }
    if (r?.atRisk) {
      const relation = r.stopGap === 0 ? '等于' : r.long ? '低于' : '高于';
      const compact = value => value.replace(/\.00$/, '');
      stopReason = '止损价 ' + compact(price(r.stop)) + ' ' + relation + '预估爆仓价 ' + compact(liq) + '。';
      stopDetail = '两者相距 ' + format(r.stopGap) + ' USDT。估算未计维持保证金和费用。';
      warnings.push('可能先爆仓，再触及止损价。' + stopReason);
    }
    renderWarning('margin', r?.insufficient, marginReason, marginDetail);
    renderWarning('stop', r?.atRisk, stopReason, stopDetail);

    const direction = r ? (r.long ? '做多 BTC' : '做空 BTC') : '';
    const label = warnings.length ? '理论仓位' : '仓位价值';
    const hasTarget = r?.profit != null;
    const hasROI = r?.roi != null;
    const roiLabel = hasROI ? '保证金 ROI / 盈亏比' : '盈亏比';
    const view = {
      dir: direction,
      valueLabel: label,
      value: r ? format(r.value) : '—',
      size: r ? format(r.size, 0, 6) + ' BTC' : '—',
      margin: r?.margin != null ? format(r.margin) + ' USDT' : '—',
      stopRate: r ? percent(r.stopRate) : '',
      loss: r ? '−' + format(r.loss) + ' USDT' : '—',
      efflev: r ? format(r.effective) + 'x' : '—',
      liq,
      tpRate: hasTarget ? percent(r.tpRate) : '',
      tpprofit: hasTarget ? '+' + format(r.profit) + ' USDT' : '—',
      roiLabel,
      tproi: hasTarget ? (hasROI ? format(r.roi, 1) + '% / ' : '') + format(r.ratio) : '—'
    };
    for (const [id, text] of Object.entries(view)) set(id, text);
    $('dir').hidden = !r;
    $('dir').className = r ? (r.long ? 'long' : 'short') : '';
    $('tpProfitRow').hidden = $('tpRoiRow').hidden = !hasTarget;
    return { view, warnings };
  }

  function summary(r, { view, warnings }) {
    const lines = [
      view.dir + '｜入场 ' + price(r.entry) + '｜止损 ' + price(r.stop),
      ...warnings.map(w => '风险提示：' + w),
      view.valueLabel + ' ' + view.value + ' USDT｜持仓数量 ' + view.size,
      '止损亏损 ' + view.loss + '｜止损幅度 ' + view.stopRate,
      '实际杠杆 ' + view.efflev
    ];
    if (r.lev) lines.push('杠杆 ' + r.lev + 'x｜所需保证金 ' + view.margin);
    if (r.liq) lines.push('预估爆仓价（逐仓） ' + view.liq);
    if (r.tp) {
      lines.push('止盈价 ' + price(r.tp) + '｜止盈收益 ' + view.tpprofit + '｜止盈幅度 ' + view.tpRate);
      lines.push(view.roiLabel + ' ' + view.tproi);
    }
    return lines.join('\n');
  }

  function refresh() {
    const raw = Object.fromEntries(ids.map(id => [id, $(id).validity.badInput ? NaN : $(id).value]));
    const { errors, result } = calculate(raw);
    renderErrors(raw, errors);
    for (const chip of document.querySelectorAll('.chip')) {
      chip.setAttribute('aria-pressed', String(Number(chip.dataset.risk) === Number(raw.risk)));
    }
    const display = renderResult(result);
    copyText = result && !Object.keys(errors).length ? summary(result, display) : '';
    copyVersion++;
    clearTimeout(copyTimer);
    set('copyLabel', '复制结果');
    $('copyBtn').disabled = !copyText;
  }

  function update() {
    refresh();
    save();
  }

  async function writeClipboard(text) {
    if (window.isSecureContext && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch { /* 继续尝试浏览器的传统复制方式。 */ }
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    const previous = document.activeElement;
    document.body.appendChild(area);
    try {
      area.select();
      area.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
      previous?.focus({ preventScroll: true });
    }
  }

  $('copyBtn').addEventListener('click', async () => {
    if (!copyText) return;
    const version = ++copyVersion;
    clearTimeout(copyTimer);
    set('copyLabel', '复制中…');
    const ok = await writeClipboard(copyText);
    if (version !== copyVersion) return;
    set('copyLabel', ok ? '已复制' : '复制失败');
    copyTimer = setTimeout(() => set('copyLabel', '复制结果'), 1500);
  });

  for (const id of ids) {
    const error = document.createElement('div');
    error.id = id + 'Error';
    error.className = 'error';
    error.setAttribute('aria-live', 'polite');
    $(id).after(error);
    $(id).setAttribute('aria-describedby', error.id);
    $(id).required = required.includes(id);
    $(id).addEventListener('input', update);
    $(id).addEventListener('blur', () => {
      touched.add(id);
      if (!$(id).value) refresh();
    });
  }

  $('chips').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    $('risk').value = chip.dataset.risk;
    update();
  });
  $('clearBtn').addEventListener('click', () => {
    for (const id of ['entry', 'stop', 'tp']) {
      $(id).value = '';
      touched.delete(id);
    }
    update();
  });

  load();
  refresh();
  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(err => console.warn('无法启用离线缓存', err));
  }
})();
