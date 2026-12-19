#!/usr/bin/env node
/**
 * Docker 构建期补丁脚本（替代原先 Dockerfile 中的两段内联 sed）。
 *
 * Next.js 以 standalone 模式运行在容器里时：
 * 1. API Route 的 edge runtime 必须改成 nodejs，才能使用 Node 侧依赖；
 * 2. layout 必须强制动态渲染，才能在请求期读取运行时环境变量。
 *
 * 两处改动都带锚点断言：上游代码结构变化时构建直接失败，而不是静默跳过。
 * 脚本幂等，可重复执行。
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LAYOUT = path.join(ROOT, 'src/app/layout.tsx');
const API_DIR = path.join(ROOT, 'src/app/api');

const EDGE_TEST = /export\s+const\s+runtime\s*=\s*['"]edge['"]\s*;/;
const EDGE_REPLACE = /export\s+const\s+runtime\s*=\s*['"]edge['"]\s*;/g;
const NODE_RUNTIME = "export const runtime = 'nodejs';";

const DYNAMIC_DECL = "export const dynamic = 'force-dynamic';";
const LAYOUT_ANCHOR = "const inter = Inter({ subsets: ['latin'] });";

const problems = [];

function report(message) {
  console.log(`[docker-runtime-patch] ${message}`);
}

function problem(message) {
  console.error(`[docker-runtime-patch] ERROR: ${message}`);
  problems.push(message);
}

function collectRoutes(dir) {
  const routes = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      routes.push(...collectRoutes(full));
    } else if (entry === 'route.ts') {
      routes.push(full);
    }
  }
  return routes;
}

// 1) edge runtime -> node runtime
let routes = [];
try {
  routes = collectRoutes(API_DIR);
} catch (error) {
  problem(`无法遍历 ${path.relative(ROOT, API_DIR)}：${error.message}`);
}

if (routes.length === 0) {
  problem(`${path.relative(ROOT, API_DIR)} 下没有找到任何 route.ts，补丁锚点可能已失效`);
}

let patched = 0;
for (const route of routes) {
  const source = readFileSync(route, 'utf8');
  if (!EDGE_TEST.test(source)) continue;
  writeFileSync(route, source.replace(EDGE_REPLACE, NODE_RUNTIME));
  patched += 1;
}

const leftover = routes.filter(route => EDGE_TEST.test(readFileSync(route, 'utf8')));
if (leftover.length > 0) {
  problem(`以下路由仍为 edge runtime：${leftover.map(f => path.relative(ROOT, f)).join(', ')}`);
}
report(`API Route：共 ${routes.length} 个，本次改写 ${patched} 个`);

// 2) layout 强制动态渲染
try {
  const layout = readFileSync(LAYOUT, 'utf8');
  if (layout.includes(DYNAMIC_DECL)) {
    report('layout.tsx：已包含 force-dynamic，跳过');
  } else if (!layout.includes(LAYOUT_ANCHOR)) {
    problem(`layout.tsx 未找到锚点「${LAYOUT_ANCHOR}」，请同步更新本脚本后再构建`);
  } else {
    writeFileSync(LAYOUT, layout.replace(LAYOUT_ANCHOR, `${LAYOUT_ANCHOR}\n${DYNAMIC_DECL}`));
    report('layout.tsx：已注入 force-dynamic');
  }
  if (!readFileSync(LAYOUT, 'utf8').includes(DYNAMIC_DECL)) {
    problem('layout.tsx 校验失败：缺少 force-dynamic 声明');
  }
} catch (error) {
  problem(`读取 ${path.relative(ROOT, LAYOUT)} 失败：${error.message}`);
}

if (problems.length > 0) {
  console.error(`[docker-runtime-patch] 共 ${problems.length} 项校验失败，中止构建`);
  process.exit(1);
}

report('完成：Docker 运行期补丁已应用并通过校验');
