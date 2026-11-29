import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';

const MarkdownRenderer = ({ content, className = '' }) => {
  if (!content) return null;
  return (
    <div className={`prose prose-invert prose-sm max-w-none break-words [overflow-wrap:anywhere] [&>p]:my-1 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0 [&>ul]:my-1.5 [&>ol]:my-1.5 [&>pre]:max-w-full [&>pre]:overflow-x-auto [&_code]:break-words ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default MarkdownRenderer;
