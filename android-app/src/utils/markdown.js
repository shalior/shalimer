import { marked } from 'marked';
import DOMPurify from 'dompurify';

// Configure marked for clean GFM and line breaks
marked.setOptions({
  gfm: true,
  breaks: true,
});

let configuredPurifier = null;

function getPurifier() {
  if (configuredPurifier) return configuredPurifier;
  const instance =
    typeof DOMPurify?.sanitize === 'function'
      ? DOMPurify
      : typeof DOMPurify === 'function' && typeof window !== 'undefined'
        ? DOMPurify(window)
        : null;
  if (!instance) return null;

  instance.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'input') {
      const type = node.getAttribute?.('type');
      if (type !== 'checkbox') {
        node.parentNode?.removeChild(node);
      }
    }
  });

  instance.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.hasAttribute('href')) {
      const href = node.getAttribute('href') || '';
      if (/^https?:/i.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if (node.tagName === 'INPUT' && node.getAttribute('type') === 'checkbox') {
      node.setAttribute('type', 'checkbox');
    }
  });

  configuredPurifier = instance;
  return configuredPurifier;
}

/**
 * Safely parses markdown text into sanitized HTML string.
 * @param {string} md
 * @param {{ interactiveCheckboxes?: boolean }} [options]
 * @returns {string}
 */
export function renderMarkdown(md, { interactiveCheckboxes = false } = {}) {
  if (!md || typeof md !== 'string') return '';
  try {
    const rawHtml = marked.parse(md);
    const purifier = getPurifier();
    if (!purifier) return `<p>${escapeHtml(md)}</p>`;

    let checkboxIdx = 0;
    const clean = purifier.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      ADD_TAGS: ['input'],
      ADD_ATTR: ['type', 'checked', 'disabled', 'target', 'rel'],
      FORBID_TAGS: ['style', 'form', 'textarea', 'select', 'option', 'button', 'iframe', 'object', 'embed'],
      FORBID_ATTR: ['style'],
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
    });

    if (!interactiveCheckboxes || typeof DOMParser === 'undefined') {
      return clean;
    }

    const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return clean;
    for (const cb of root.querySelectorAll('input[type="checkbox"]')) {
      cb.removeAttribute('disabled');
      cb.setAttribute('data-checkbox-index', String(checkboxIdx++));
    }
    return root.innerHTML;
  } catch (err) {
    console.error('Failed to parse markdown:', err);
    return `<p>${escapeHtml(md)}</p>`;
  }
}

/**
 * Extracts a clean plain-text excerpt from markdown for compact list displays.
 * @param {string} md
 * @param {number} [maxLength=85]
 * @returns {string}
 */
export function getMarkdownExcerpt(md, maxLength = 85) {
  if (!md || typeof md !== 'string') return '';
  const plain = md
    .replace(/^#+\s+/gm, '') // Remove heading markers
    .replace(/```[\s\S]*?```/g, '') // Remove code blocks
    .replace(/`([^`]+)`/g, '$1') // Inline code
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Link titles
    .replace(/[*_~>]/g, '') // Formatting chars
    .replace(/\r?\n+/g, ' ') // Collapse newlines to space
    .trim();
  if (!plain) return '';
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength).trim()}…`;
}

const checklistLine = (entry, indent = '') =>
  `${indent}- [${entry.done ? 'x' : ' '}] ${entry.title}`;

/**
 * Formats a todo or subtask as a GFM task-list line, with any given
 * subtasks indented beneath it.
 * @param {{done: boolean, title: string}} entry
 * @param {Array<{done: boolean, title: string}>} [subtasks]
 * @returns {string}
 */
export function formatChecklist(entry, subtasks = []) {
  return [checklistLine(entry), ...subtasks.map((s) => checklistLine(s, '  '))].join('\n');
}

/**
 * Parses multiline clipboard text into an array of clean item titles.
 * Strips leading markdown list markers, checklists (- [ ], - [x]), bullets, and numbering.
 * @param {string} rawText
 * @returns {string[]}
 */
export function parseMultilineTodos(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText.split(/\r?\n/);
  const items = [];
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    // Strip markdown checklists (- [ ], - [x], * [ ], etc.)
    line = line.replace(/^[-*+]\s+\[[ xX]\]\s+/, '');
    // Strip standard bullets (- , * , + , • )
    line = line.replace(/^[-*+•]\s+/, '');
    // Strip numbered list markers (1. , 1) , etc.)
    line = line.replace(/^\d+[\.\)]\s+/, '');
    line = line.trim();
    if (line) {
      items.push(line);
    }
  }
  return items;
}

/**
 * Extracts inline #tag tokens from a draft title while leaving numeric refs (#123) intact.
 * Falls back to keeping the original title if stripping tags would leave it empty.
 * @param {string} rawTitle
 * @returns {{ title: string, tags: string[] }}
 */
export function parseInlineTags(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return { title: '', tags: [] };
  const tags = [];
  const seen = new Set();
  const stripped = rawTitle.replace(/(^|\s)#([a-zA-Z][\w-]*)/g, (match, prefix, name) => {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(name);
    }
    return prefix;
  });
  const title = stripped.replace(/\s+/g, ' ').trim();
  if (!title) {
    return { title: rawTitle.trim(), tags: [] };
  }
  return { title, tags };
}

/**
 * Toggles the N-th (0-based) GFM task-list checkbox in raw Markdown, skipping fenced code blocks.
 * @param {string} md
 * @param {number} checkboxIndex
 * @returns {string}
 */
export function toggleMarkdownChecklist(md, checkboxIndex) {
  if (!md || typeof md !== 'string' || typeof checkboxIndex !== 'number' || checkboxIndex < 0) {
    return md;
  }
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const lines = md.split(/\r?\n/);
  let idx = 0;
  let fenceChar = null;
  let fenceLen = 0;
  let changed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    if (fenceChar) continue;

    const m = line.match(/^(\s*(?:>\s*)*(?:[-*+]|\d+\.)\s+\[)([ xX])(\](?:$|\s).*)$/);
    if (!m) continue;
    if (idx === checkboxIndex) {
      const nextMark = m[2].toLowerCase() === 'x' ? ' ' : 'x';
      lines[i] = `${m[1]}${nextMark}${m[3]}`;
      changed = true;
      break;
    }
    idx++;
  }

  return changed ? lines.join(eol) : md;
}

/**
 * Formats an ISO or SQL timestamp into a concise relative string (e.g. "2h ago", "Nov 6").
 * @param {string | null | undefined} isoString
 * @param {number} [nowMs]
 * @returns {string}
 */
export function formatRelativeTime(isoString, nowMs = Date.now()) {
  if (!isoString || typeof isoString !== 'string') return '';
  let normalized = isoString.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(normalized)) {
    normalized = `${normalized.replace(' ', 'T')}Z`;
  }
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return '';

  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;

  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const sameYear = d.getUTCFullYear() === new Date(nowMs).getUTCFullYear();
  return sameYear
    ? `${months[d.getUTCMonth()]} ${d.getUTCDate()}`
    : `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
