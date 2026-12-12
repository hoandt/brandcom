import { marked, Parser, type Token } from "marked";

type DetailField = "description" | "materials" | "care";

function paragraphLines(tokens: Token[]) {
  let line: Token[] = [];
  const lines = [line];

  for (const token of tokens) {
    if (token.type === "br" || (token.type === "html" && /^<br\s*\/?>$/i.test(token.raw))) {
      line = [];
      lines.push(line);
    } else if (token.type === "html") {
      return [];
    } else if (token.type === "text" && !token.tokens && token.raw === token.text && token.raw.includes("\n")) {
      token.raw.split("\n").forEach((text, index) => {
        if (index > 0) {
          line = [];
          lines.push(line);
        }
        if (text) line.push({ ...token, raw: text, text });
      });
    } else {
      line.push(token);
    }
  }

  return lines.filter((row) => row.some((token) => token.raw.trim()));
}

export function renderProductDetailCopy(markdown: string | null | undefined, field: DetailField) {
  if (!markdown) return "";

  const parser = new Parser(marked.defaults);
  const listTag = field === "care" ? "ol" : "ul";
  const output: string[] = [];
  let listItems: string[] = [];

  function flushList() {
    if (listItems.length === 1) output.push(`<p>${listItems[0]}</p>\n`);
    if (listItems.length > 1) {
      output.push(`<${listTag}>\n${listItems.map((item) => `<li>${item}</li>`).join("\n")}\n</${listTag}>\n`);
    }
    listItems = [];
  }

  for (const block of marked.lexer(markdown)) {
    if (block.type === "space") continue;
    if (block.type === "paragraph" && block.tokens) {
      const [first] = block.tokens;
      if (block.tokens.length === 1 && first?.type === "strong" && first.tokens && first.text.length <= 72 && !/[.!?:;]$/.test(first.text.trim())) {
        flushList();
        output.push(`<h3>${parser.parseInline(first.tokens)}</h3>\n`);
        continue;
      }

      const lines = paragraphLines(block.tokens);
      const labeled = lines.length > 0 && lines.every((line) =>
        line[0].type === "text" && /^[\p{L}\p{N}][^:.!?\n]{0,39}:\s+\S/u.test(line.map((token) => token.raw).join("").trim()),
      );
      if (labeled || (field === "materials" && lines.length > 1)) {
        listItems.push(...lines.map((line) => parser.parseInline(line).trim()));
        continue;
      }
    }

    flushList();
    output.push(parser.parse([block]));
  }

  flushList();
  return output.join("");
}
