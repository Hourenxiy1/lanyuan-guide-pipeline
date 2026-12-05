import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
export const SCRIPTS_DIR = path.dirname(__filename);
export const WORK_DIR = path.resolve(SCRIPTS_DIR, '..');
export const DATA_DIR = path.join(WORK_DIR, 'data');
export const OUT_DIR = path.join(WORK_DIR, 'output');

function readLocalWikiConfig() {
  const cfgPath = path.join(WORK_DIR, 'wiki.local.json');
  if (!fs.existsSync(cfgPath)) return '';
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    return typeof parsed?.wikiRoot === 'string' ? parsed.wikiRoot.trim() : '';
  } catch (err) {
    throw new Error(`解析 wiki.local.json 失败 (${cfgPath}): ${err.message}`);
  }
}

function normalizeWikiDir(rawPath) {
  const abs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(WORK_DIR, rawPath);
  const directV2 = path.join(abs, 'content', 'v2');
  const nestedDir = path.join(abs, '蓝色星原公测WIKI');
  const nestedV2 = path.join(nestedDir, 'content', 'v2');
  if (!fs.existsSync(directV2) && fs.existsSync(nestedV2)) {
    return nestedDir;
  }
  return abs;
}

export function resolveWikiRoot(argv = process.argv.slice(2)) {
  let cliPath = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--wiki' && i + 1 < argv.length) {
      cliPath = argv[i + 1].trim();
      break;
    }
    if (arg.startsWith('--wiki=')) {
      cliPath = arg.slice('--wiki='.length).trim();
      break;
    }
  }

  const raw =
    cliPath ||
    (process.env.LANYUAN_WIKI_ROOT || '').trim() ||
    readLocalWikiConfig() ||
    path.join(WORK_DIR, 'wiki');

  return normalizeWikiDir(raw);
}
