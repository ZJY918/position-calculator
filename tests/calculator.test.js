'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculate, format, price, percent, liquidationPrice, required } = require('../calculator');

const defaults = { capital: '10000', risk: '1.0', entry: '65000', stop: '63500', lev: '10', tp: '68000' };
function run(overrides = {}) {
  const { errors, result } = calculate({ ...defaults, ...overrides });
  assert.deepEqual(errors, {});
  assert.ok(result);
  return result;
}

test('做多与做空在相同价差下的仓位、盈亏和保证金相同', () => {
  const buy = run();
  const sell = run({ stop: 66500, tp: 62000 });
  assert.equal(buy.long, true);
  assert.equal(sell.long, false);
  assert.equal(buy.liq, 58500);
  assert.equal(sell.liq, 71500);
  for (const r of [buy, sell]) {
    assert.equal(r.loss, 100);
    assert.equal(r.profit, 200);
    assert.equal(format(r.size, 0, 6), '0.066667');
    assert.equal(format(r.value), '4,333.33');
    assert.equal(format(r.margin), '433.33');
    assert.equal(format(r.effective), '0.43');
    assert.equal(format(r.stopRate), '2.31');
    assert.equal(format(r.tpRate), '4.62');
    assert.equal(format(r.roi, 1), '46.2');
    assert.equal(r.ratio, 2);
    assert.ok(!r.insufficient && !r.atRisk);
  }
});

test('保证金按未舍入值判断，刚好够时不报警', () => {
  const large = run({ stop: 64990 });
  assert.equal(large.margin, 65000);
  assert.equal(large.value, 650000);
  assert.equal(percent(large.stopRate), '0.015%');
  assert.ok(large.insufficient);
  assert.ok(!run({ stop: 64935 }).insufficient);
  assert.ok(run({ stop: 64935.000001 }).insufficient);
  assert.ok(!run({ stop: 64934.999999 }).insufficient);
});

test('多空止损触及或越过预估爆仓价才报警', () => {
  for (const stop of [57000, 58500, 71500, 73000]) assert.ok(run({ stop, tp: '' }).atRisk);
  for (const stop of [58500.01, 71499.99]) assert.ok(!run({ stop, tp: '' }).atRisk);
  const exact = run({ entry: 0.1, stop: 0.09, tp: '' });
  assert.ok(exact.atRisk);
  assert.equal(exact.stopGap, 0);
  assert.equal(liquidationPrice(exact), '0.09');
  const beyond = run({ stop: 57000 });
  assert.equal(beyond.stopGap, 1500);
  assert.equal(format(beyond.effective), '0.08');
});

test('爆仓价与止损价相近但不相等时，保留足够小数位', () => {
  const r = run({ entry: 100, stop: 66.67, lev: 3 });
  assert.ok(!r.atRisk);
  assert.equal(liquidationPrice(r), '66.667');
});

test('止盈和杠杆均可留空，未填杠杆不产生保证金 ROI', () => {
  const r = run({ lev: '' });
  for (const key of ['margin', 'roi', 'liq']) assert.equal(r[key], null);
  assert.equal(r.ratio, 2);
  assert.equal(r.profit, 200);
  assert.ok(!r.atRisk && !r.insufficient);
  assert.equal(run({ lev: 1 }).liq, null);
  assert.equal(run({ lev: 1, stop: 66500, tp: '' }).liq, 130000);
  const noTp = run({ tp: '' });
  for (const key of ['profit', 'roi', 'ratio', 'tpRate']) assert.equal(noTp[key], null);
});

test('缺项、非法数字、风险范围和止损同价', () => {
  for (const key of required) {
    assert.equal(calculate({ ...defaults, [key]: '' }).result, null);
    for (const bad of [0, -1, Infinity, NaN, 'abc']) {
      const check = calculate({ ...defaults, [key]: bad });
      assert.ok(check.errors[key]);
      assert.equal(check.result, null);
    }
  }
  assert.equal(run({ risk: 100 }).loss, 10000);
  assert.ok(calculate({ ...defaults, risk: 100.1 }).errors.risk);
  assert.ok(calculate({ ...defaults, stop: 65000 }).errors.stop);
});

test('选填参数错误时标明原因，保留独立的仓位和预警', () => {
  for (const lev of [-1, 0, 0.5, NaN]) {
    const { errors, result } = calculate({ ...defaults, lev });
    assert.ok(errors.lev);
    assert.equal(result.margin, null);
    assert.equal(result.roi, null);
  }
  for (const [stop, tp] of [[57000, 65000], [57000, 64000], [73000, 68000]]) {
    const { errors, result } = calculate({ ...defaults, stop, tp });
    assert.ok(errors.tp);
    assert.equal(result.profit, null);
    assert.ok(result.atRisk);
  }
});

test('微小价差保留精度，非零的数量和金额不显示为零', () => {
  const r = run({ entry: 65000.004, stop: 65000.001 });
  assert.equal(r.size, 100 / 0.003);
  assert.equal(price(r.entry), '65,000.004');
  assert.equal(price(r.stop), '65,000.001');
  assert.equal(price(0.000000025), '0.000000025');
  assert.equal(format(0.000000015, 0, 6), '0.000000015');
  assert.equal(format(0.00015), '0.00015');
});

test('极端数值不会输出无穷、零仓位或 NaN', () => {
  for (const params of [{ capital: '1e308', stop: '64999' }, { capital: '5e-324' }, { lev: '1e308' }]) {
    const { errors, result } = calculate({ ...defaults, ...params });
    assert.equal(result, null);
    assert.ok(Object.keys(errors).length);
  }
});
