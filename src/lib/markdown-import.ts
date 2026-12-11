const MAX_MARKDOWN_BYTES = 5 * 1024 * 1024;
const DEFAULT_FETCH_TIMEOUT_MS = 15_000;

const MARKDOWN_EXTENSIONS = ['.md', '.markdown', '.mdown', '.mkd', '.mkdn', '.mdx'] as const;
const ALLOWED_EXTENSIONS = [...MARKDOWN_EXTENSIONS, '.txt'] as const;

export const MARKDOWN_FILE_ACCEPT =
    '.md,.markdown,.mdown,.mkd,.mkdn,.mdx,.txt,text/markdown,text/plain';

interface NormalizedUrl {
    originalUrl: string;
    fetchUrl: string;
    sourceLabel: string;
    isGist: boolean;
}

export interface FetchedMarkdown {
    content: string;
    originalUrl: string;
    fetchedUrl: string;
    sourceLabel: string;
    wasNormalized: boolean;
}

export interface ReadMarkdownFile {
    content: string;
    fileName: string;
    size: number;
}

interface GistApiFile {
    filename?: string;
    content?: string;
    raw_url?: string;
    truncated?: boolean;
}

interface GistApiResponse {
    files?: Record<string, GistApiFile>;
}

const stripBom = (text: string): string => text.replace(/^\uFEFF/, '');

const getByteLength = (text: string): number => new TextEncoder().encode(text).byteLength;

const extractLabelFromUrl = (url: URL): string => {
    const segments = url.pathname.split('/').filter(Boolean);
    const lastSegment = segments[segments.length - 1];
    if (!lastSegment) return url.hostname;
    try {
        return decodeURIComponent(lastSegment);
    } catch {
        return lastSegment;
    }
};

export const isAbortError = (error: unknown): boolean =>
    error instanceof DOMException && error.name === 'AbortError';

export const isStandaloneHttpUrl = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed || /\s/.test(trimmed) || !/^https?:\/\//i.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
    } catch {
        return false;
    }
};

/**
 * Validate a user-supplied URL and rewrite GitHub, GitLab, and Gist links
 * to raw or CORS-enabled endpoints.
 */
const normalizeMarkdownUrl = (rawInput: string): NormalizedUrl => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
        throw new Error('Enter a URL to fetch.');
    }
    if (/\s/.test(trimmed)) {
        throw new Error('URL cannot contain spaces.');
    }

    const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    let candidate = trimmed;

    if (schemeMatch) {
        const scheme = schemeMatch[1].toLowerCase();
        if (scheme !== 'http' && scheme !== 'https') {
            throw new Error('Only http:// and https:// URLs are supported.');
        }
    } else if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/|$)/.test(trimmed)) {
        candidate = `https://${trimmed}`;
    } else {
        throw new Error('Enter a valid URL starting with https:// or http://.');
    }

    let parsed: URL;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new Error('Enter a valid URL.');
    }

    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
        throw new Error('Enter a valid http:// or https:// URL.');
    }

    const originalUrl = parsed.toString();
    const hostname = parsed.hostname.toLowerCase();

    // GitHub file URL → raw.githubusercontent.com
    if (hostname === 'github.com' || hostname === 'www.github.com') {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (parts.length >= 5 && parts[2] === 'blob') {
            const [owner, repo, , ...rest] = parts;
            const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`;
            return {
                originalUrl,
                fetchUrl: rawUrl,
                sourceLabel: extractLabelFromUrl(new URL(rawUrl)),
                isGist: false,
            };
        }
    }

    // GitLab file URL → /-/raw/
    if (hostname === 'gitlab.com' || hostname === 'www.gitlab.com') {
        const blobMarker = '/-/blob/';
        if (parsed.pathname.includes(blobMarker)) {
            const rawParsed = new URL(originalUrl);
            rawParsed.pathname = parsed.pathname.replace(blobMarker, '/-/raw/');
            rawParsed.search = '';
            rawParsed.hash = '';
            return {
                originalUrl,
                fetchUrl: rawParsed.toString(),
                sourceLabel: extractLabelFromUrl(rawParsed),
                isGist: false,
            };
        }
    }

    // GitHub Gist URL → CORS-enabled Gists API
    if (hostname === 'gist.github.com') {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (!parts.includes('raw') && parts.length >= 2 && /^[a-f0-9]+$/i.test(parts[1])) {
            const gistId = parts[1];
            return {
                originalUrl,
                fetchUrl: `https://api.github.com/gists/${gistId}`,
                sourceLabel: `gist/${gistId.slice(0, 8)}`,
                isGist: true,
            };
        }
    }

    return {
        originalUrl,
        fetchUrl: originalUrl,
        sourceLabel: extractLabelFromUrl(parsed),
        isGist: false,
    };
};

const isDisallowedContentType = (contentType: string): boolean => {
    const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!type) return false;
    return (
        type.startsWith('image/') ||
        type.startsWith('audio/') ||
        type.startsWith('video/') ||
        type.startsWith('font/') ||
        type === 'application/pdf' ||
        type === 'application/zip' ||
        type === 'application/gzip' ||
        type === 'application/octet-stream'
    );
};

const looksLikeHtmlDocument = (text: string): boolean => {
    const start = text.trimStart().slice(0, 256).toLowerCase();
    return (
        start.startsWith('<!doctype html') ||
        start.startsWith('<html') ||
        /^<head[\s>]/.test(start)
    );
};

const pickGistMarkdownFile = (files: Record<string, GistApiFile>): GistApiFile | null => {
    const entries = Object.values(files).filter(Boolean);
    if (!entries.length) return null;

    const mdFile = entries.find((file) =>
        MARKDOWN_EXTENSIONS.some((ext) => (file.filename || '').toLowerCase().endsWith(ext))
    );
    if (mdFile) return mdFile;

    return entries.find((file) => (file.filename || '').toLowerCase().endsWith('.txt')) ?? entries[0];
};

const fetchWithTimeout = async (
    url: string,
    init: RequestInit,
    signal?: AbortSignal
): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = (): void => controller.abort();
    if (signal) {
        if (signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }
        signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, DEFAULT_FETCH_TIMEOUT_MS);

    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        if (timedOut) {
            throw new Error('Request timed out. The server took too long to respond.');
        }
        if (signal?.aborted || isAbortError(error)) {
            throw new DOMException('Aborted', 'AbortError');
        }
        throw new Error(
            "Couldn't fetch this URL. The server may block browser requests (CORS) or be unreachable. Try a raw URL or upload the file instead."
        );
    } finally {
        window.clearTimeout(timer);
        if (signal) {
            signal.removeEventListener('abort', onExternalAbort);
        }
    }
};

export const fetchMarkdownFromUrl = async (
    rawInput: string,
    signal?: AbortSignal
): Promise<FetchedMarkdown> => {
    const normalized = normalizeMarkdownUrl(rawInput);

    if (normalized.isGist) {
        const response = await fetchWithTimeout(
            normalized.fetchUrl,
            { method: 'GET', headers: { Accept: 'application/vnd.github+json' } },
            signal
        );

        if (!response.ok) {
            throw new Error(`Couldn't fetch GitHub Gist (HTTP ${response.status}).`);
        }

        const data = (await response.json()) as GistApiResponse;
        const file = data.files ? pickGistMarkdownFile(data.files) : null;
        if (!file) {
            throw new Error('This GitHub Gist has no files.');
        }

        let content = file.content ?? '';
        let fetchedUrl = file.raw_url || normalized.fetchUrl;

        if ((file.truncated || !content) && file.raw_url) {
            const rawResponse = await fetchWithTimeout(
                file.raw_url,
                { method: 'GET', headers: { Accept: 'text/markdown, text/plain, */*' } },
                signal
            );
            if (!rawResponse.ok) {
                throw new Error(`Couldn't fetch Gist file (HTTP ${rawResponse.status}).`);
            }
            content = await rawResponse.text();
            fetchedUrl = file.raw_url;
        }

        content = stripBom(content);
        if (getByteLength(content) > MAX_MARKDOWN_BYTES) {
            throw new Error('Fetched file is too large (max 5 MB).');
        }
        if (!content.trim()) {
            throw new Error('The Gist file is empty.');
        }

        return {
            content,
            originalUrl: normalized.originalUrl,
            fetchedUrl,
            sourceLabel: file.filename || normalized.sourceLabel,
            wasNormalized: true,
        };
    }

    const response = await fetchWithTimeout(
        normalized.fetchUrl,
        {
            method: 'GET',
            // CORS-safelisted header so servers with content negotiation can return Markdown
            headers: { Accept: 'text/markdown, text/plain, */*' },
        },
        signal
    );

    if (!response.ok) {
        const statusText = response.statusText ? ` ${response.statusText}` : '';
        throw new Error(`Couldn't fetch URL (HTTP ${response.status}${statusText}).`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (isDisallowedContentType(contentType)) {
        const mime = contentType.split(';')[0]?.trim();
        throw new Error(`This URL returned a non-text file (${mime}). Link to a Markdown file instead.`);
    }

    const declaredBytes = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_MARKDOWN_BYTES) {
        throw new Error('Fetched file is too large (max 5 MB).');
    }

    const content = stripBom(await response.text());

    if (getByteLength(content) > MAX_MARKDOWN_BYTES) {
        throw new Error('Fetched file is too large (max 5 MB).');
    }

    if (contentType.toLowerCase().includes('text/html') && looksLikeHtmlDocument(content)) {
        throw new Error(
            'This URL returned an HTML page instead of Markdown. Link to a raw .md file or a GitHub file URL.'
        );
    }

    if (!content.trim()) {
        throw new Error('The fetched URL returned empty content.');
    }

    return {
        content,
        originalUrl: normalized.originalUrl,
        fetchedUrl: normalized.fetchUrl,
        sourceLabel: normalized.sourceLabel,
        wasNormalized: normalized.fetchUrl !== normalized.originalUrl,
    };
};

const isAllowedMarkdownFile = (file: File): boolean => {
    const name = file.name.toLowerCase();
    if (ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) return true;

    const type = (file.type || '').toLowerCase();
    if (type === 'text/markdown' || type === 'text/x-markdown') return true;
    return !name.includes('.') && type === 'text/plain';
};

export const readMarkdownFile = async (file: File): Promise<ReadMarkdownFile> => {
    if (!isAllowedMarkdownFile(file)) {
        throw new Error(
            'Unsupported file type. Choose a Markdown (.md, .markdown, .mdx) or plain text (.txt) file.'
        );
    }

    if (file.size > MAX_MARKDOWN_BYTES) {
        throw new Error('File is too large (max 5 MB).');
    }

    const content = stripBom(await file.text());
    if (!content.trim()) {
        throw new Error('The selected file is empty.');
    }

    return {
        content,
        fileName: file.name,
        size: file.size,
    };
};

export const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
