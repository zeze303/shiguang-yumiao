// 运行 node pages/bindings/check-collapse.js；只读验证，不依赖小程序运行时。
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

async function check() {
  let definition;
  vm.runInNewContext(fs.readFileSync(__dirname + '/index.js', 'utf8'), {
    require: (name) => name.endsWith('/page') ? { guard: async () => false } : {},
    Page: (page) => { definition = page; }
  });
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(data) { Object.assign(this.data, data); }
  };
  const items = Array.from({ length: 34 }, (_, id) => ({ id, urgent: id < 10 }));
  const filter = (value) => page.filter({ currentTarget: { dataset: { filter: value } } });
  const collapsed = (count) => {
    assert.strictEqual(page.data.expanded, false);
    assert.strictEqual(page.data.filtered.length, count);
    assert.strictEqual(page.data.visibleItems.length, Math.min(count, 8));
  };
  page.applyItems(items);
  collapsed(34);
  assert.strictEqual(page.data.filtered.length - page.data.visibleItems.length, 26);
  page.toggleExpanded();
  assert.strictEqual(page.data.expanded, true);
  assert.strictEqual(page.data.visibleItems.length, 34);
  assert.strictEqual(page.data.items, items);
  page.toggleExpanded();
  collapsed(34);
  page.toggleExpanded();
  filter('urgent');
  collapsed(10);
  page.toggleExpanded();
  assert.strictEqual(page.data.visibleItems.length, 10);
  page.clear();
  collapsed(34);
  page.toggleExpanded();
  await page.onShow();
  collapsed(34);
  for (const count of [0, 1, 8, 9]) {
    page.applyItems(items.slice(0, count));
    collapsed(count);
    assert.strictEqual(page.data.filtered.length > 8, count === 9);
  }
  page.applyItems(items.map((item) => ({ ...item, urgent: false })));
  page.toggleExpanded();
  filter('urgent');
  collapsed(0);
  assert.strictEqual(page.data.items.length, 34);
  console.log('PASS: bindings 默认8人、34人展开/收起、筛选/清除/返回重置、0/1/8/9人边界、空筛选、原数据不变');
}

if (require.main === module) check().catch((error) => { console.error(error); process.exitCode = 1; });
module.exports = check;
