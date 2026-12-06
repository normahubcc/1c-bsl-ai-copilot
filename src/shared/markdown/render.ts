import MarkdownIt from 'markdown-it';

// Only the host renders AI Markdown. Raw HTML and remote images are never enabled.
const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
const validateLink = markdown.validateLink.bind(markdown);
markdown.validateLink = url => validateLink(url) && /^(https?:\/\/|mailto:|#)/i.test(url);
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(tokens[index].content);
markdown.renderer.rules.table_open = () => '<div class="markdown-table"><table>\n';
markdown.renderer.rules.table_close = () => '</table></div>\n';
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('target', '_blank');
    tokens[index].attrSet('rel', 'noopener noreferrer');
    return renderer.renderToken(tokens, index, options);
};

export function renderExplanationMarkdown(source: string): string {
    return markdown.render(source);
}
