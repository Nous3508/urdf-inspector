import React from 'react';

/**
 * 一个足够小、只覆盖模型常见输出的 Markdown 渲染器：
 * 标题、粗体、行内代码、代码块、列表、链接、分隔线和表格。
 * 不引入额外依赖，生成的节点全部由 React 转义。
 */
function renderInline(text, keyPrefix) {
  const nodes = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  let lastIndex = 0;
  let index = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<React.Fragment key={`${keyPrefix}-t${index++}`}>{text.slice(lastIndex, match.index)}</React.Fragment>);
    }
    const token = match[0];
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b${index++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code key={`${keyPrefix}-c${index++}`}>{token.slice(1, -1)}</code>);
    } else {
      const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      nodes.push(<a key={`${keyPrefix}-a${index++}`} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) {
    nodes.push(<React.Fragment key={`${keyPrefix}-t${index++}`}>{text.slice(lastIndex)}</React.Fragment>);
  }
  return nodes;
}

// 管道符可以省略在行首或行末，行内代码与转义竖线属于单元格内容。
function tableCells(line) {
  const cells = [''];
  const row = line.trim();
  let inCode = false;
  let endPipe = false;
  for (let pos = row.startsWith('|') ? 1 : 0; pos < row.length; pos++) {
    const char = row[pos];
    endPipe = false;
    if (char === '\\' && row[pos + 1] === '|') {
      cells[cells.length - 1] += '|';
      pos++;
    } else if (char === '|' && !inCode) {
      cells.push('');
      endPipe = true;
    } else {
      if (char === '`') inCode = !inCode;
      cells[cells.length - 1] += char;
    }
  }
  if (endPipe) cells.pop();
  return cells.map(cell => cell.trim());
}

function readTable(lines, start) {
  if (!lines[start].includes('|') || !lines[start + 1]?.includes('|')) return null;
  const separators = tableCells(lines[start + 1]);
  if (!separators.every(value => /^:?-+:?$/.test(value))) return null;
  const header = tableCells(lines[start]);
  if (header.length !== separators.length) return null;

  const rows = [];
  let end = start + 2;
  while (lines[end]?.includes('|') && !/^\s*```/.test(lines[end])) {
    const cells = tableCells(lines[end]);
    if (cells.length !== header.length) break;
    rows.push(cells);
    end++;
  }
  // 尊重 Markdown 显式对齐。无标记的纯数值列靠右，便于比较质量和限位。
  const align = separators.map((value, column) => {
    if (value.endsWith(':')) return value.startsWith(':') ? 'center' : 'right';
    if (value.startsWith(':')) return 'left';
    return rows.length && rows.every(row => /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(row[column])) ? 'right' : 'left';
  });
  return { type: 'table', header, align, rows, end };
}

function parseBlocks(source) {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let list = null;
  let code = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: 'p', text: paragraph.join('\n') });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push(list);
      list = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (code !== null) {
      if (/^\s*```/.test(line)) {
        blocks.push({ type: 'code', text: code.join('\n') });
        code = null;
      } else {
        code.push(line);
      }
      continue;
    }

    if (/^\s*```/.test(line)) {
      flushParagraph();
      flushList();
      code = [];
      continue;
    }

    const table = readTable(lines, i);
    if (table) {
      flushParagraph();
      flushList();
      blocks.push(table);
      i = table.end - 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] });
      continue;
    }

    if (/^\s*([-*_])\s*\1\s*\1+\s*$/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push({ type: 'hr' });
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (ordered || bullet) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { type: 'list', ordered: isOrdered, items: [] };
      }
      list.items.push((ordered || bullet)[1]);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    paragraph.push(line);
  }

  if (code !== null) blocks.push({ type: 'code', text: code.join('\n') });
  flushParagraph();
  flushList();
  return blocks;
}

export default function Markdown({ text = '' }) {
  const blocks = parseBlocks(text);
  return <div className="markdown">
    {blocks.map((block, index) => {
      const key = `md-${index}`;
      if (block.type === 'h') {
        const level = Math.min(block.level, 4);
        return React.createElement(`h${level}`, { key, className: `md-h md-h${level}` }, renderInline(block.text, key));
      }
      if (block.type === 'list') {
        const Tag = block.ordered ? 'ol' : 'ul';
        return React.createElement(
          Tag,
          { key, className: 'md-list' },
          block.items.map((item, itemIndex) => <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>),
        );
      }
      if (block.type === 'table') {
        // 复用行内格式渲染，表格中也不允许助手直接注入 HTML。
        return <div key={key} className="md-table" tabIndex={0} role="region" aria-label="消息表格">
          <table>
            <thead><tr>{block.header.map((cell, col) =>
              <th key={col} scope="col" style={{ textAlign: block.align[col] }}>{renderInline(cell, key)}</th>)}</tr></thead>
            <tbody>{block.rows.map((row, i) => <tr key={i}>{row.map((cell, col) =>
              <td key={col} style={{ textAlign: block.align[col] }}>{renderInline(cell, key)}</td>)}</tr>)}</tbody>
          </table>
        </div>;
      }
      if (block.type === 'code') {
        return <pre key={key} className="md-code"><code>{block.text}</code></pre>;
      }
      if (block.type === 'hr') return <hr key={key} className="md-hr" />;
      return <p key={key}>{renderInline(block.text, key)}</p>;
    })}
  </div>;
}