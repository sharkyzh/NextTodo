import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import { ArrowUpRight } from "lucide-react";
import { articleImage, articleLink, type Article } from "./helpArticles";

function articleComponents(article: Article): Components {
  return {
    a: ({ href, children }) => {
      const target = articleLink(article, href ?? "");
      if (!target) return <>{children}</>;
      if (target.startsWith("?") || target.startsWith("#")) return <a href={target}>{children}</a>;
      return (
        <a href={target} target="_blank" rel="noopener noreferrer">
          {children}<ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3 align-baseline" />
        </a>
      );
    },
    img: ({ src, alt }) => {
      const url = typeof src === "string" ? articleImage(article, src) : undefined;
      return url ? <img src={url} alt={alt ?? ""} className="my-5 max-w-full rounded-xl border border-border" /> : null;
    },
  };
}

// The published guides use pipe tables with inline Markdown in individual cells.
const tablePattern = /(^\|.*\|\n\|(?: *:?-+:? *\|)+\n(?:\|.*\|(?:\n|$))+)/gm;

function GuideTable({ source, components }: { source: string; components: Components }) {
  const [headers, , ...rows] = source.trim().split("\n").map(line => line.slice(1, -1).split("|"));
  const inline: Components = { ...components, p: ({ children }) => <>{children}</> };
  const cell = (content: string) => /[`*[\]]/.test(content)
    ? <Markdown skipHtml components={inline}>{content.trim()}</Markdown>
    : content.trim();
  return (
    <div className="my-4 overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted text-text-secondary">
          <tr>{headers.map((name, i) => <th key={i} scope="col">{cell(name)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-border">
              {row.map((value, i) => <td key={i}>{cell(value)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const HelpArticle = memo(function HelpArticle({ article }: { article: Article }) {
  const components = articleComponents(article);
  return (
    <article lang={article.locale} className="prose-nexttodo help-article">
      {article.sections.map(({ level, title, id, body }) => {
        const Heading = level === 2 ? "h2" : "h3";
        return (
          <section key={id} id={id} tabIndex={-1}>
            {level !== 1 && <Heading>{title}</Heading>}
            {body.trim().split(tablePattern).map((part, i) => i % 2
              ? <GuideTable key={i} source={part} components={components} />
              : <Markdown key={i} skipHtml components={components}>{part}</Markdown>
            )}
          </section>
        );
      })}
    </article>
  );
});
