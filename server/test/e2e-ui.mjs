// 端到端 UI 验证脚本（自启服务端 + playwright-core 驱动本机 Chrome）
// 用法：node server/test/e2e-ui.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const APP_PORT = 3101;
const APP = `http://127.0.0.1:${APP_PORT}`;
const tmp = path.join(root, 'data-test', 'e2e');
const dataDir = path.join(tmp, 'db');
const shotsDir = path.join(tmp, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });
fs.rmSync(dataDir, { recursive: true, force: true }); // 每次从干净数据库开始

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHealth() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${APP}/api/health`);
      if (r.ok) return;
    } catch (e) {}
    await sleep(120);
  }
  throw new Error('服务端启动超时');
}
const serverState = async () => (await fetch(`${APP}/api/bootstrap`)).json();

let passed = 0;
function ok(cond, label) {
  if (!cond) throw new Error('断言失败: ' + label);
  passed++;
  console.log('  ✓ ' + label);
}

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/index.js'], {
  cwd: path.join(root, 'server'),
  env: { ...process.env, PORT: String(APP_PORT), DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverErr = '';
server.stderr.on('data', (d) => (serverErr += d));
let browser;
let page;
async function waitForExpr(expr, label = expr, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.evaluate(expr)) return;
    await sleep(80);
  }
  throw new Error('等待超时: ' + label);
}

try {
  await waitHealth();
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--disable-gpu'] });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(APP + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.recipe-card');

  console.log('1) 首屏与本地化资源');
  ok((await page.locator('.recipe-card').count()) === 12, '渲染 12 道菜谱卡片');
  ok((await page.locator('#category-tabs .cat-pill').count()) === 6, '侧栏精简为 6 个基础分类');
  ok((await page.locator('.menu-count-badge').first().textContent()) === '3', '今日菜单角标为 3');
  ok(await page.locator('#floating-menu-bar').isVisible(), '底部悬浮菜单条显示');
  ok((await page.locator('svg.lucide').count()) > 0, '本地 Lucide 图标已渲染');
  ok(
    (await page.evaluate("getComputedStyle(document.querySelector('.bg-card')).backgroundColor")) === 'rgb(255, 253, 249)',
    '本地 Tailwind 样式生效'
  );
  ok((await page.locator('.recipe-card img').first().getAttribute('src')) === '/images/presets/r1.jpg', '图片来自服务端静态路径');

  console.log('2) 点菜 / 取消点菜（写库）');
  await page.locator('.recipe-card .btn-toggle-menu').first().click();
  await waitForExpr("document.querySelector('.menu-count-badge').textContent === '2'");
  let s = await serverState();
  ok(s.todayMenuIds.length === 2 && !s.todayMenuIds.includes('r1'), '服务端菜单已移除 r1');
  await page.locator('.recipe-card .btn-toggle-menu').first().click();
  await waitForExpr("document.querySelector('.menu-count-badge').textContent === '3'");
  s = await serverState();
  ok(s.todayMenuIds.includes('r1'), '服务端菜单重新包含 r1');

  console.log('3) 菜谱详情弹窗与步骤勾选');
  await page.locator('.recipe-card').first().click();
  await page.waitForSelector('#modal-detail:not(.hidden)');
  ok((await page.locator('#detail-title').textContent()) === '可乐鸡翅', '详情标题正确');
  ok((await page.locator('#detail-img').getAttribute('src')) === '/images/presets/r1.jpg', '详情图来自服务端路径');
  await page.locator('#detail-steps .detail-step-item').first().click();
  ok((await page.locator('#detail-steps .detail-step-item').first().getAttribute('class')).includes('bg-sage-light'), '步骤勾选样式生效');
  await page.locator('#btn-close-detail').click();
  ok(await page.locator('#modal-detail').evaluate((el) => el.classList.contains('hidden')), '详情弹窗关闭');
  await page.locator('.recipe-card').first().click();
  await page.waitForSelector('#modal-detail:not(.hidden)');
  ok(await page.evaluate(() => document.body.classList.contains('modal-open')), '弹窗打开时锁定背景滚动');
  await page.keyboard.press('Escape');
  await sleep(120);
  ok(await page.locator('#modal-detail').evaluate((el) => el.classList.contains('hidden')), 'Escape 键可关闭详情弹窗');
  ok(await page.evaluate(() => !document.body.classList.contains('modal-open')), '弹窗关闭后恢复页面滚动');

  console.log('4) 今日菜单视图');
  await page.locator('.nav-btn[data-nav="menu"]').first().click();
  ok((await page.locator('.menu-item-card').count()) === 3, '菜单列表 3 道菜');
  ok((await page.locator('#menu-summary-text').textContent()).includes('分钟'), '菜单汇总文案渲染');

  console.log('5) 买菜清单：勾选、临时加买、调料开关');
  await page.locator('.nav-btn[data-nav="shopping"]').first().click();
  await page.waitForSelector('.shop-row');
  await page.locator('.shop-row').first().click();
  await waitForExpr("document.getElementById('shopping-content').textContent.includes('已买清单')");
  s = await serverState();
  ok(Object.keys(s.boughtMap).length === 1, '服务端记录 1 条已买勾选');
  ok((await page.locator('#shopping-content [role="checkbox"]').count()) > 0, '买菜项提供语义化复选状态');
  await page.locator('#shopping-content .shop-check-target').first().focus();
  await page.keyboard.press('Space');
  await sleep(250);
  s = await serverState();
  ok(Object.keys(s.boughtMap).length === 2, '键盘空格可切换买菜勾选状态');

  await page.fill('#manual-item-name', '测试牛奶');
  await page.fill('#manual-item-qty', '2盒');
  await page.locator('#manual-item-form button[type="submit"]').click();
  await waitForExpr("document.getElementById('shopping-content').textContent.includes('测试牛奶')");
  s = await serverState();
  ok(s.manualItems.length === 1 && s.manualItems[0].name === '测试牛奶', '服务端已保存临时加买项');

  await page.locator('#toggle-seasonings').check();
  await waitForExpr("document.getElementById('shopping-content').textContent.includes('常用调料核对')");
  s = await serverState();
  ok(s.includeSeasonings === true, '服务端保存调料开关');

  console.log('6) 今天吃什么：抽菜并全部加入菜单');
  await page.locator('.nav-btn[data-nav="random"]').first().click();
  await page.locator('#btn-roll-random').click();
  await page.waitForSelector('.random-card');
  const randomIds = await page.evaluate("Array.from(document.querySelectorAll('.random-card')).map(el => el.dataset.recipeId)");
  ok(randomIds.length === 3, '抽出 3 道菜');
  await page.locator('#btn-add-all-random').click();
  await waitForExpr("document.getElementById('toast').textContent.includes('今日菜单')", '加入结果提示');
  s = await serverState();
  ok(randomIds.every((id) => s.todayMenuIds.includes(id)), '随机抽出的菜全部加入服务端菜单');

  console.log('7) 通过编辑器新建菜谱');
  await page.locator('#btn-open-add').click();
  await page.waitForSelector('#modal-editor:not(.hidden)');
  await page.fill('#edit-name', 'UI测试菜');
  await page.fill('#edit-time', '20');
  await page.fill('#edit-desc', '来自端到端测试');
  await page.locator('#edit-ingredients-list > div').first().locator('.kv-name').fill('鸡蛋');
  await page.locator('#edit-ingredients-list > div').first().locator('.kv-amt').fill('2个');
  await page.locator('#edit-steps-list .step-input').first().fill('打散鸡蛋');
  await page.locator('button[form="recipe-form"]').click();
  await waitForExpr("document.getElementById('modal-editor').classList.contains('hidden')", '编辑器关闭');
  await page.locator('.nav-btn[data-nav="recipes"]').first().click();
  await waitForExpr("document.getElementById('recipe-grid').textContent.includes('UI测试菜')", '列表出现新菜');
  s = await serverState();
  ok(s.recipes.length === 13 && s.recipes[0].name === 'UI测试菜', '服务端新增菜谱成功');
  ok(s.recipes[0].ingredients[0].name === '鸡蛋' && s.recipes[0].ingredients[0].amount === '2个', '食材随菜谱落库');
  ok(s.recipes[0].image === '', '未上传图片时 image 为空');

  console.log('7b) 新建菜谱时通过 JSON 快速填入');
  await page.locator('#btn-open-add').click();
  await page.waitForSelector('#modal-editor:not(.hidden)');
  ok(await page.locator('#manual-editor-pane').isVisible() && !(await page.locator('#json-import-panel').isVisible()), '新建菜谱默认进入独立的手动填写界面');
  await page.locator('#btn-toggle-json-import').click();
  await page.waitForSelector('#json-import-panel:not(.hidden)');
  ok(!(await page.locator('#manual-editor-pane').isVisible()), 'JSON 导入界面与手动表单互斥显示');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  await page.locator('#btn-copy-json-sample').click();
  await sleep(120);
  const copiedSample = await page.evaluate(() => navigator.clipboard.readText());
  ok(JSON.parse(copiedSample).name === '番茄炒蛋', '复制 JSON 示例按钮写入可解析的示例内容');
  await page.fill('#ai-dish-name-input', '红烧牛腩');
  await page.locator('#btn-copy-ai-prompt').click();
  await sleep(120);
  const aiPrompt = await page.evaluate(() => navigator.clipboard.readText());
  ok(aiPrompt.includes('红烧牛腩') && aiPrompt.includes('ingredients') && aiPrompt.includes('凉菜/快手菜'), 'AI 提示词包含目标菜名、字段约束与示例');
  const toastClearOfTabs = await page.evaluate(() => {
    const t = document.getElementById('toast').getBoundingClientRect();
    const tabs = document.querySelector('#modal-editor [role="tablist"]').getBoundingClientRect();
    return !(t.left < tabs.right && t.right > tabs.left && t.top < tabs.bottom && t.bottom > tabs.top);
  });
  ok(toastClearOfTabs, '弹窗内 Toast 提示不遮挡顶部模式切换标签');
  await page.fill('#json-import-text', '{bad json');
  await page.locator('#btn-apply-json').click();
  await page.waitForSelector('#json-import-error:not(.hidden)');
  ok((await page.locator('#json-import-error').textContent()).includes('JSON 解析失败'), '无效 JSON 显示错误提示');
  await page.fill('#json-import-text', JSON.stringify({
    '菜名': 'JSON测试菜',
    '分类': '素菜',
    '耗时': '约20分钟',
    '难度': '中等',
    '标签': '快手、下饭',
    '简介': '来自 JSON 导入',
    '图片': '/images/presets/r2.jpg',
    '食材': ['土豆 2个', '青椒：1个'],
    '调料': { '盐': '适量', '生抽': '1勺' },
    '步骤': '1. 土豆切丝\n2. 下锅翻炒'
  }));
  await page.locator('#btn-apply-json').click();
  await waitForExpr("document.getElementById('json-import-panel').classList.contains('hidden')", 'JSON 面板收起');
  ok((await page.inputValue('#edit-name')) === 'JSON测试菜', '菜名已填入');
  ok((await page.inputValue('#edit-category')) === '素菜', '分类已填入');
  ok((await page.inputValue('#edit-time')) === '20', '耗时解析为 20');
  ok((await page.inputValue('#edit-difficulty')) === '中等', '难度已填入');
  ok((await page.inputValue('#edit-tags')) === '快手、下饭', '标签已填入');
  ok((await page.inputValue('#edit-desc')) === '来自 JSON 导入', '简介已填入');
  ok((await page.inputValue('#edit-img-url')) === '/images/presets/r2.jpg', '图片链接已填入');
  ok((await page.locator('#edit-ingredients-list > div').count()) === 2, '食材行数 2');
  ok((await page.locator('#edit-ingredients-list .kv-name').first().inputValue()) === '土豆', '食材名解析');
  ok((await page.locator('#edit-ingredients-list .kv-amt').first().inputValue()) === '2个', '食材用量解析');
  ok((await page.locator('#edit-seasonings-list .kv-name').nth(1).inputValue()) === '生抽', '调料对象解析');
  ok((await page.locator('#edit-steps-list .step-input').count()) === 2, '步骤按换行拆分 2 步');
  ok((await page.locator('#edit-steps-list .step-input').first().inputValue()) === '土豆切丝', '步骤序号已去除');
  await page.locator('button[form="recipe-form"]').click();
  await waitForExpr("document.getElementById('modal-editor').classList.contains('hidden')", '编辑器关闭');
  await waitForExpr("document.getElementById('recipe-grid').textContent.includes('JSON测试菜')", '列表出现 JSON 导入的菜');
  s = await serverState();
  const imported = s.recipes.find((r) => r.name === 'JSON测试菜');
  ok(imported && imported.category === '素菜' && imported.time === 20 && imported.difficulty === '中等', 'JSON 导入的菜谱已保存');
  ok(imported.ingredients.length === 2 && imported.ingredients[0].name === '土豆' && imported.ingredients[0].amount === '2个', '食材落库正确');
  ok(imported.seasonings.length === 2 && imported.seasonings[1].name === '生抽', '调料落库正确');
  ok(imported.steps.length === 2 && imported.steps[0] === '土豆切丝', '步骤落库正确');
  ok(imported.image === '/images/presets/r2.jpg', '图片链接落库正确');

  // AI 回复带 Markdown 代码块与说明文字也可解析
  await page.locator('#btn-open-add').click();
  await page.waitForSelector('#modal-editor:not(.hidden)');
  await page.locator('#btn-toggle-json-import').click();
  await page.fill('#json-import-text', '为你整理如下：\n```json\n' + JSON.stringify({ name: 'AI围栏测试菜', category: '汤羹', ingredients: [{ name: '冬瓜', amount: '300克' }], steps: ['冬瓜切块煮汤'] }) + '\n```\n以上供参考');
  await page.locator('#btn-apply-json').click();
  ok((await page.inputValue('#edit-name')) === 'AI围栏测试菜', '兼容 AI 回复中的 Markdown 代码块与附带文字');
  await page.locator('#btn-close-editor').click();

  // 备份文件（{ recipes: [...] }）也能直接填入第一道
  await page.locator('#btn-open-add').click();
  await page.waitForSelector('#modal-editor:not(.hidden)');
  await page.locator('#btn-toggle-json-import').click();
  await page.fill('#json-import-text', JSON.stringify({ recipes: [{ name: '备份第一道', category: '汤羹', ingredients: [{ name: '番茄', amount: '1个' }] }] }));
  await page.locator('#btn-apply-json').click();
  ok((await page.inputValue('#edit-name')) === '备份第一道' && (await page.inputValue('#edit-category')) === '汤羹', '备份格式 JSON 可填入');
  await page.locator('#btn-close-editor').click();

  // JSON 模式直接导入保存（无需切回手动表单）
  await page.locator('#btn-open-add').click();
  await page.waitForSelector('#modal-editor:not(.hidden)');
  await page.locator('#btn-toggle-json-import').click();
  await page.fill('#json-import-text', JSON.stringify({ name: 'JSON直导菜', category: '素菜', time: 12, ingredients: [{ name: '黄瓜', amount: '1根' }], steps: ['黄瓜拍碎凉拌'] }));
  await page.locator('#btn-import-save-json').click();
  await waitForExpr("document.getElementById('modal-editor').classList.contains('hidden')", '直接导入后编辑器关闭');
  await waitForExpr("document.getElementById('recipe-grid').textContent.includes('JSON直导菜')", '列表出现直接导入的菜');
  s = await serverState();
  ok(s.recipes.some((r) => r.name === 'JSON直导菜' && r.category === '素菜'), 'JSON 一键直接导入已落库');

  console.log('8) 通过详情弹窗删除菜谱（确认弹窗流程）');
  for (const targetName of ['JSON直导菜', 'JSON测试菜', 'UI测试菜']) {
    await page.locator('.recipe-card', { hasText: targetName }).first().click();
    await page.waitForSelector('#modal-detail:not(.hidden)');
    ok((await page.locator('#detail-title').textContent()) === targetName, '详情为 ' + targetName);
    await page.locator('#btn-detail-delete').click();
    await page.waitForSelector('#modal-confirm:not(.hidden)');
    await page.locator('#btn-confirm-ok').click();
    await waitForExpr(`!document.getElementById('recipe-grid').textContent.includes('${targetName}')`, '列表移除 ' + targetName);
  }
  await waitForExpr("document.querySelectorAll('.recipe-card').length === 12");
  s = await serverState();
  ok(s.recipes.length === 12 && !s.recipes.some((r) => r.name === 'UI测试菜' || r.name === 'JSON测试菜'), '服务端已删除测试菜谱');

  console.log('9) 备份弹窗与恢复默认菜谱');
  await page.locator('#btn-open-backup').click();
  await page.waitForSelector('#modal-backup:not(.hidden)');
  ok((await page.locator('#modal-backup').textContent()).includes('服务器数据库'), '文案已更新为服务端存储');
  await page.locator('#btn-restore-presets').click();
  await page.waitForSelector('#modal-confirm:not(.hidden)');
  await page.locator('#btn-confirm-ok').click();
  await waitForExpr("document.getElementById('modal-backup').classList.contains('hidden')", '备份弹窗关闭');
  s = await serverState();
  ok(s.recipes.length === 12 && s.todayMenuIds.length === 3 && Object.keys(s.boughtMap).length === 0, '已恢复默认菜谱、菜单与勾选状态');
  ok(s.includeSeasonings === true && s.manualItems.length === 1, '调料开关与临时加买项按原逻辑保留');

  console.log('10) 桌面端 / 移动端截图');
  await page.locator('.nav-btn[data-nav="recipes"]').first().click();
  await sleep(300);
  await page.screenshot({ path: path.join(shotsDir, 'desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(400);
  await page.screenshot({ path: path.join(shotsDir, 'mobile.png') });
  ok(fs.existsSync(path.join(shotsDir, 'desktop.png')), '桌面端截图已保存');
  ok(fs.existsSync(path.join(shotsDir, 'mobile.png')), '移动端截图已保存');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '移动端无横向页面溢出');
  ok(await page.evaluate(() => getComputedStyle(document.getElementById('category-tabs')).flexDirection === 'column'), '移动端保留垂直分类侧栏');
  ok(await page.locator('#btn-open-add').evaluate((el) => el.getBoundingClientRect().height >= 44), '移动端主要按钮满足触控尺寸');
  ok(await page.evaluate(() => !document.querySelector('meta[name="viewport"]').content.includes('user-scalable=no')), '允许双指缩放以满足无障碍要求');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('nav[aria-label="移动端导航"]')).backgroundColor === 'rgb(255, 253, 249)'), '移动端底部导航背景不透明、不文字串色');
  await page.locator('.mnav-btn[data-nav="shopping"]').click();
  await sleep(80);
  ok(await page.evaluate(() => {
    const h1 = document.getElementById('manual-item-name').getBoundingClientRect().height;
    const h2 = document.getElementById('manual-item-qty').getBoundingClientRect().height;
    return h1 >= 40 && h2 >= 40 && Math.abs(h1 - h2) < 2;
  }), '移动端手动加购名称与数量输入框高度一致不压扁');
  await page.setViewportSize({ width: 768, height: 1024 });
  await sleep(120);
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('nav[aria-label="主导航"]')).display === 'none' && getComputedStyle(document.querySelector('nav[aria-label="移动端导航"]')).display !== 'none'), '平板宽度使用底部导航避免顶部菜单挤压折行');
  ok(pageErrors.length === 0, '无未捕获的页面异常' + (pageErrors.length ? ': ' + pageErrors.join('; ') : ''));

  console.log(`\n全部通过：${passed} 项断言`);
} catch (err) {
  console.error('\nE2E 失败:', err.message);
  if (serverErr) console.error('服务端 stderr:', serverErr);
  process.exitCode = 1;
} finally {
  try { browser && (await browser.close()); } catch (e) {}
  try { server.kill('SIGTERM'); } catch (e) {}
  await sleep(300);
}
