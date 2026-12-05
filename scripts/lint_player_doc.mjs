import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_TARGET = path.resolve(__dirname, '../output/蓝色星原公测攻略_玩家可读版.md');

function parseArgs(argv) {
  let targetArg = null;
  let json = false;
  for (const arg of argv) {
    if (arg === '--json') {
      json = true;
    } else if (!arg.startsWith('-') && targetArg === null) {
      targetArg = arg;
    } else {
      throw new Error(`未知参数: ${arg}\n用法: node scripts/lint_player_doc.mjs [target.md] [--json]`);
    }
  }
  const resolved = targetArg ? path.resolve(process.cwd(), targetArg) : DEFAULT_TARGET;
  return { targetPath: resolved, json };
}

function makeSnippet(line, idx, len) {
  const start = Math.max(0, idx - 20);
  const end = Math.min(line.length, idx + len + 20);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < line.length ? '...' : '';
  return `${prefix}${line.slice(start, end).trim()}${suffix}`;
}

function makeLineFindings(lines) {
  const findings = [];
  const add = (severity, category, rule, line, col, match, snippet) => {
    findings.push({ severity, category, rule, line, col, match, snippet });
  };

  // Rule 1: Source code & engineering artifacts (error)
  const engineeringPatterns = [
    { rule: 'file-ext-json-mjs', re: /\.(?:json|mjs)\b/gi },
    { rule: 'file-url', re: /file:\/\//gi },
    { rule: 'eng-identifier', re: /\b(?:ruleMode|calc_engine|verify_stage\w*|batch_[A-Za-z0-9_]+|merge_v1|merge_stage\w*|build_compendium|damageGroups|v2Primary)\b/g },
    { rule: 'wiki-chunk-8963', re: /(?<![,\d.])\b8963\b(?![,\d.])/g },
    { rule: 'wiki-field-path', re: /\b(?:formula\.parameters|petSkills\.battle|raw\.skills)\b/g },
    { rule: 'stage-cycle-label', re: /\b(?:Stage\s*[1-4]|Cycle\s*1)\b/gi },
    { rule: 'debug-status-label', re: /(?:err=|(?:\b0\s+(?:warnings|blocked)\b)|\bgrade:\s*0\b)/gi },
  ];

  // Rule 3: Terminology errors & placeholders (error)
  const termPatterns = [
    { rule: 'typo-baoshang', re: /爆伤/g },
    { rule: 'typo-menkan', re: /门坎/g },
    { rule: 'placeholder-en', re: /\b(?:TBD|TODO|FIXME)\b/gi },
    { rule: 'placeholder-zh', re: /待补充/g },
  ];

  // Rule 4: Keybind Q & excessive backticks (warn)
  const qKeyRe = /(?:星决(?:技)?[：:\s（(]{0,4}[Qq](?![A-Za-z0-9_&版])|(?<![A-Za-z0-9_])[Qq]\s*键|[（(\[「【→+`\/\s][Qq](?=[）)\]」】→+`\/\s]))/g;

  const idTokenRe = /(?<![,\d.])(\d{6,8})(?![,\d.])/g;
  const nearIdBoundaryRe = /[\u4e00-\u9fa5()（）【】\[\]`_\/\\]/;
  const date8Re = /^20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;

  let inFence = false;
  let totalBacktickSpans = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }

    // Rule 1
    for (const { rule, re } of engineeringPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        add('error', 'engineering_residue', rule, lineNo, m.index + 1, m[0], makeSnippet(line, m.index, m[0].length));
      }
    }

    // Rule 2: 6~8 digit internal ID without thousands separators
    idTokenRe.lastIndex = 0;
    let idMatch;
    while ((idMatch = idTokenRe.exec(line)) !== null) {
      const val = idMatch[1];
      if (val.length === 8 && date8Re.test(val)) continue;
      const start = idMatch.index;
      const end = start + val.length;
      const leftWindow = line.slice(Math.max(0, start - 3), start);
      const rightWindow = line.slice(end, Math.min(line.length, end + 3));
      if (nearIdBoundaryRe.test(leftWindow) || nearIdBoundaryRe.test(rightWindow)) {
        add('error', 'internal_id', 'internal-6-8-digit-id', lineNo, start + 1, val, makeSnippet(line, start, val.length));
      }
    }

    // Rule 3
    for (const { rule, re } of termPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        add('error', 'term_or_placeholder', rule, lineNo, m.index + 1, m[0], makeSnippet(line, m.index, m[0].length));
      }
    }

    // Rule 4a: Star-ult Q keybind
    qKeyRe.lastIndex = 0;
    let qMatch;
    while ((qMatch = qKeyRe.exec(line)) !== null) {
      add('warn', 'keybind_or_format', 'star-ult-q-keybind', lineNo, qMatch.index + 1, qMatch[0].trim(), makeSnippet(line, qMatch.index, qMatch[0].length));
    }

    // Rule 4b: Backticks outside code fences
    if (!inFence) {
      const spans = [...line.matchAll(/`[^`\n]+`/g)];
      for (const sp of spans) {
        totalBacktickSpans++;
        add('warn', 'keybind_or_format', 'excessive-backtick', lineNo, sp.index + 1, sp[0], makeSnippet(line, sp.index, sp[0].length));
      }
      const stripped = line.replace(/`[^`\n]+`/g, '');
      const loneIdx = stripped.indexOf('`');
      if (loneIdx !== -1) {
        totalBacktickSpans++;
        add('warn', 'keybind_or_format', 'unpaired-backtick', lineNo, loneIdx + 1, '`', makeSnippet(line, loneIdx, 1));
      }
    }
  }

  return { findings, totalBacktickSpans };
}

function summarize(findings, totalBacktickSpans, targetPath, totalLines) {
  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warn');
  const byCategory = {
    engineering_residue: 0,
    internal_id: 0,
    term_or_placeholder: 0,
    keybind_or_format: 0,
  };
  for (const f of findings) {
    byCategory[f.category] = (byCategory[f.category] || 0) + 1;
  }
  return {
    file: targetPath,
    totalLines,
    summary: {
      errors: errors.length,
      warnings: warnings.length,
      backtickSpans: totalBacktickSpans,
      byCategory,
      passed: errors.length === 0,
    },
    findings,
  };
}

function formatHumanReport(report) {
  const { file, totalLines, summary, findings } = report;
  const out = [];
  out.push(`=== lint_player_doc 检测报告 ===`);
  out.push(`目标文件: ${file} (${totalLines} 行)`);
  out.push(
    `汇总: ${summary.errors} errors, ${summary.warnings} warnings (源码残留=${summary.byCategory.engineering_residue}, 内部ID=${summary.byCategory.internal_id}, 错词占位=${summary.byCategory.term_or_placeholder}, 键位/反引号=${summary.byCategory.keybind_or_format}, 反引号片段=${summary.backtickSpans})`
  );

  if (findings.length === 0) {
    out.push('结论: PASS（0 errors, 0 warnings）');
    return out.join('\n');
  }

  const groups = [
    ['engineering_residue', '1. 源码与工程残留 (error)'],
    ['internal_id', '2. 内部 6~8 位数字 ID 残留 (error)'],
    ['term_or_placeholder', '3. 术语错词与占位符 (error)'],
    ['keybind_or_format', '4. 键位与格式统计 (warn)'],
  ];

  for (const [cat, title] of groups) {
    const items = findings.filter((f) => f.category === cat);
    if (!items.length) continue;
    out.push(`\n[${title}] 共 ${items.length} 处:`);
    for (const item of items) {
      out.push(`  L${item.line}:${item.col} [${item.rule}] "${item.match}" | ${item.snippet}`);
    }
  }

  out.push(`\n结论: ${summary.passed ? 'PASS（0 errors）' : `FAIL（共 ${summary.errors} 个 error）`}`);
  return out.join('\n');
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  if (!fs.existsSync(opts.targetPath)) {
    const msg = `目标文件不存在: ${opts.targetPath}`;
    if (opts.json) {
      console.log(JSON.stringify({ error: msg }));
    } else {
      console.error(msg);
    }
    process.exit(1);
  }

  const raw = fs.readFileSync(opts.targetPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const { findings, totalBacktickSpans } = makeLineFindings(lines);
  const report = summarize(findings, totalBacktickSpans, opts.targetPath, lines.length);

  if (opts.json) {
    console.log(JSON.stringify(report));
  } else {
    console.log(formatHumanReport(report));
  }

  process.exit(report.summary.passed ? 0 : 1);
}

main();
