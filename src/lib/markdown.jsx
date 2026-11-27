import React from 'react';

/**
 * 一个足够小、只覆盖模型常见输出的 Markdown 渲染器：
 * 标题、粗体、行内代码、代码块、有序/无序列表、链接、分隔线。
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

  for (const line of lines) {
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
      if (block.type === 'code') {
        return <pre key={key} className="md-code"><code>{block.text}</code></pre>;
      }
      if (block.type === 'hr') return <hr key={key} className="md-hr" />;
      return <p key={key}>{renderInline(block.text, key)}</p>;
    })}
  </div>;
}