import { useEffect, useRef } from 'react';

/**
 * Text with bold and italic, kept as plain text with Markdown's markers: **bold**, *italic*, ***both***, \* for a
 * star. It's edited in a contentEditable box, so no HTML is ever stored.
 */
interface RichRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

function richLines(source: string): RichRun[][] {
  return source.split('\n').map((line) => {
    const runs: RichRun[] = [];
    let bold = false;
    let italic = false;
    let text = '';
    const flush = () => {
      if (text) runs.push({ text, bold, italic });
      text = '';
    };
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '\\' && i + 1 < line.length) {
        text += line[++i];
      } else if (c === '*') {
        flush();
        if (line[i + 1] === '*') {
          bold = !bold;
          i++;
        } else {
          italic = !italic;
        }
      } else {
        text += c;
      }
    }
    flush();
    return runs;
  });
}

const escapeMarkers = (text: string) => text.replace(/[\\*]/g, (c) => `\\${c}`);

function richSource(lines: RichRun[][]): string {
  return lines
    .map((runs) =>
      runs
        .map(({ text, bold, italic }) => {
          const open = (bold ? '**' : '') + (italic ? '*' : '');
          if (!open || !text.trim()) return escapeMarkers(text);
          // Markers hug the words; spaces at the edges stay outside them.
          const [, lead, core, trail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
          return `${lead}${open}${escapeMarkers(core)}${open}${trail}`;
        })
        .join(''),
    )
    .join('\n');
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The editor's contents for `source`; the text is escaped, so only <b>, <i> and <br> are markup. */
function richHtml(source: string): string {
  const lines = richLines(source).map((runs) =>
    runs
      .map(({ text, bold, italic }) => {
        let html = escapeHtml(text);
        if (italic) html = `<i>${html}</i>`;
        if (bold) html = `<b>${html}</b>`;
        return html;
      })
      .join(''),
  );
  // A browser shows a last empty line only with a <br> of its own.
  return lines.join('<br>') + (source.endsWith('\n') ? '<br>' : '');
}

const BLOCKS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'TR', 'DT', 'DD']);
const SKIPPED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG']);

/**
 * Text and its bold and italic in HTML: the editor's contents, or pasted HTML (from Word, Google Docs, web pages),
 * whose whitespace collapses as a browser shows it. Text in <b>/<strong>, <i>/<em>, headings or styled spans; lines
 * as blocks or <br>s. Everything else (colours, fonts, links, images) is dropped.
 */
function domLines(root: Node, pasted = false): RichRun[][] {
  const lines: RichRun[][] = [[]];
  let started = false;
  const newline = () => {
    lines.push([]);
    started = true;
  };
  const push = (text: string, bold: boolean, italic: boolean) => {
    if (!text) return;
    started = true;
    const line = lines[lines.length - 1];
    const last = line.at(-1);
    if (last && last.bold === bold && last.italic === italic) last.text += text;
    else line.push({ text, bold, italic });
  };
  const walk = (node: Node, bold: boolean, italic: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      if (pasted) {
        // Line breaks in HTML source are spaces; the start of a line has none.
        const collapsed = text.replace(/\s+/g, ' ');
        push(lines[lines.length - 1].length ? collapsed : collapsed.trimStart(), bold, italic);
        return;
      }
      // In a pre-wrap box some browsers write line breaks as text.
      text.split(/\r?\n/).forEach((part, i) => {
        if (i > 0) newline();
        push(part, bold, italic);
      });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    const tag = element.tagName.toUpperCase();
    if (SKIPPED.has(tag)) return;
    if (tag === 'BR') {
      // A block's last <br> only holds its line open.
      if (node !== node.parentNode?.lastChild) newline();
      return;
    }
    if (BLOCKS.has(tag) && started && (!pasted || lines[lines.length - 1].length)) newline();
    // A style beats the tag: Google Docs wraps everything in <b style="font-weight:normal">.
    const weight = element.style?.fontWeight ?? '';
    const b = weight ? weight === 'bold' || weight === 'bolder' || Number(weight) >= 600 : tag === 'B' || tag === 'STRONG' || /^H[1-6]$/.test(tag) || bold;
    const slant = element.style?.fontStyle ?? '';
    const i = slant ? slant === 'italic' || slant === 'oblique' : tag === 'I' || tag === 'EM' || italic;
    for (const child of node.childNodes) walk(child, b, i);
  };
  for (const child of root.childNodes) walk(child, false, false);
  if (pasted) {
    for (const line of lines) {
      const last = line.at(-1);
      if (last) last.text = last.text.trimEnd();
    }
  }
  return lines;
}

/** Pasted HTML as the editor's own markup: only its text, bold, italic and line breaks. */
function pastedHtml(html: string): string {
  // DOMParser builds an inert document: nothing in it loads or runs.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return richHtml(richSource(domLines(doc.body, true)));
}

/** A text box with Bold and Italic (also Ctrl+B and Ctrl+I); pasted text keeps only its bold and italic. */
export function RichTextEditor({
  value,
  onChange,
  maxLength,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  placeholder?: string;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // What the box last reported, so its own changes don't reset it (and the caret) from `value`.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (box.current && value !== reported.current) {
      box.current.innerHTML = richHtml(value);
      reported.current = value;
    }
  }, [value]);
  const report = () => {
    if (!box.current) return;
    const source = richSource(domLines(box.current));
    reported.current = source;
    onChange(source);
  };
  const format = (command: 'bold' | 'italic') => {
    box.current?.focus();
    document.execCommand(command);
    report();
  };
  return (
    <div className="rich-editor">
      <div className="rich-toolbar">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('bold')} title="Bold (Ctrl+B)" aria-label="Bold">
          <strong>B</strong>
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('italic')} title="Italic (Ctrl+I)" aria-label="Italic">
          <em>I</em>
        </button>
        {value.length > maxLength && <span className="small danger-text">Too long to save: shorten the text.</span>}
      </div>
      <div
        ref={box}
        className={`rich-text-input ${value ? '' : 'empty'}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={report}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData.getData('text/html');
          if (html) document.execCommand('insertHTML', false, pastedHtml(html));
          else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
          report();
        }}
      />
    </div>
  );
}
