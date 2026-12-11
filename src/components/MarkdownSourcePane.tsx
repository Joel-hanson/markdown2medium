"use client"

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
    MARKDOWN_FILE_ACCEPT,
    formatFileSize,
    isStandaloneHttpUrl,
} from '@/lib/markdown-import';
import {
    AlertCircle,
    CheckCircle2,
    Code2,
    ExternalLink,
    Eye,
    FileText,
    Info,
    Link2,
    Loader2,
    Pencil,
    RefreshCw,
    Upload,
    X,
} from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';

export type MarkdownInputMode = 'write' | 'url' | 'upload';

export type LoadedMarkdownSource =
    | {
          type: 'url';
          originalUrl: string;
          fetchedUrl: string;
          label: string;
          wasNormalized: boolean;
          edited: boolean;
      }
    | {
          type: 'file';
          name: string;
          size: number;
          edited: boolean;
      };

interface MarkdownSourcePaneProps {
    inputMode: MarkdownInputMode;
    onInputModeChange: (mode: MarkdownInputMode) => void;
    markdown: string;
    wordCount: number;
    onMarkdownChange: (value: string) => void;
    onLoadSample: () => void;
    onClear: () => void;
    urlInput: string;
    onUrlInputChange: (value: string) => void;
    isFetchingUrl: boolean;
    urlError: string | null;
    onFetchUrl: (urlOverride?: string) => void;
    onCancelFetch: () => void;
    fileError: string | null;
    onFileSelected: (file: File) => void;
    loadedSource: LoadedMarkdownSource | null;
    onDismissSource: () => void;
    tableTip: string | null;
    onOpenAdvanced: () => void;
    onViewPreviewMobile?: () => void;
}

const getMarkdownSnippet = (
    markdown: string,
    maxLines = 12
): { text: string; truncated: boolean; lineCount: number } => {
    const lines = markdown.split(/\r?\n/);
    return {
        text: lines.slice(0, maxLines).join('\n'),
        truncated: lines.length > maxLines,
        lineCount: lines.length,
    };
};

const MarkdownSourcePane: React.FC<MarkdownSourcePaneProps> = ({
    inputMode,
    onInputModeChange,
    markdown,
    wordCount,
    onMarkdownChange,
    onLoadSample,
    onClear,
    urlInput,
    onUrlInputChange,
    isFetchingUrl,
    urlError,
    onFetchUrl,
    onCancelFetch,
    fileError,
    onFileSelected,
    loadedSource,
    onDismissSource,
    tableTip,
    onOpenAdvanced,
    onViewPreviewMobile,
}) => {
    const urlInputId = useId();
    const fileInputId = useId();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

    const snippet = useMemo(() => getMarkdownSnippet(markdown), [markdown]);

    const openFilePicker = (): void => {
        fileInputRef.current?.click();
    };

    const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) onFileSelected(file);
    };

    const hasDraggedFiles = (event: React.DragEvent): boolean =>
        Array.from(event.dataTransfer.types).includes('Files');

    const handleDragOver = (event: React.DragEvent): void => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        if (!isDraggingFile) setIsDraggingFile(true);
    };

    const handleDragLeave = (event: React.DragEvent): void => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDraggingFile(false);
        }
    };

    const handleDrop = (event: React.DragEvent): void => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        setIsDraggingFile(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFileSelected(file);
    };

    const handleUrlSubmit = (event: React.FormEvent): void => {
        event.preventDefault();
        if (isFetchingUrl) return;
        onFetchUrl();
    };

    const handleUrlPaste = (event: React.ClipboardEvent<HTMLInputElement>): void => {
        const pasted = event.clipboardData.getData('text').trim();
        if (!isStandaloneHttpUrl(pasted)) return;

        const target = event.currentTarget;
        const replacesAll =
            target.value.trim().length === 0 ||
            (target.selectionStart === 0 && target.selectionEnd === target.value.length);

        if (!replacesAll) return;

        event.preventDefault();
        onUrlInputChange(pasted);
        onFetchUrl(pasted);
    };

    const loadedSnippet = markdown.trim() ? (
        <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Loaded Markdown</span>
                <span className="tabular-nums">
                    {snippet.lineCount} {snippet.lineCount === 1 ? 'line' : 'lines'} · {wordCount}{' '}
                    {wordCount === 1 ? 'word' : 'words'}
                </span>
            </div>
            <pre className="max-h-48 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-muted-foreground">
                {snippet.text}
                {snippet.truncated ? '\n…' : ''}
            </pre>
        </div>
    ) : null;

    return (
        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden shadow-sm">
            <input
                id={fileInputId}
                ref={fileInputRef}
                type="file"
                accept={MARKDOWN_FILE_ACCEPT}
                onChange={handleFileInputChange}
                className="sr-only"
                aria-label="Upload Markdown file"
            />

            <CardHeader className="flex min-h-[3.25rem] shrink-0 flex-row items-center justify-between gap-2 space-y-0 border-b px-4 py-2">
                <Tabs
                    value={inputMode}
                    onValueChange={(value) => onInputModeChange(value as MarkdownInputMode)}
                >
                    <TabsList className="h-8">
                        <TabsTrigger value="write" className="gap-1.5 px-2.5 text-xs">
                            <Code2 className="h-3.5 w-3.5" />
                            Write
                        </TabsTrigger>
                        <TabsTrigger value="url" className="gap-1.5 px-2.5 text-xs">
                            <Link2 className="h-3.5 w-3.5" />
                            URL
                        </TabsTrigger>
                        <TabsTrigger value="upload" className="gap-1.5 px-2.5 text-xs">
                            <Upload className="h-3.5 w-3.5" />
                            Upload
                        </TabsTrigger>
                    </TabsList>
                </Tabs>

                <div className="flex items-center gap-1">
                    {inputMode === 'write' && (
                        <Button type="button" variant="ghost" size="sm" onClick={onLoadSample}>
                            Sample
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onClear}
                        disabled={!markdown && !urlInput && !loadedSource}
                    >
                        <X />
                        Clear
                    </Button>
                </div>
            </CardHeader>

            {inputMode === 'write' && (
                <CardContent
                    className="relative flex min-h-0 flex-1 flex-col p-0"
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                >
                    {loadedSource && (
                        <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
                            <div className="flex min-w-0 items-center gap-1.5">
                                {loadedSource.type === 'url' ? (
                                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                    <FileText className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span className="truncate font-medium text-foreground">
                                    {loadedSource.type === 'url' ? loadedSource.label : loadedSource.name}
                                </span>
                                {loadedSource.type === 'file' && (
                                    <span className="shrink-0">({formatFileSize(loadedSource.size)})</span>
                                )}
                                {loadedSource.edited && (
                                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal">
                                        edited
                                    </Badge>
                                )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                {loadedSource.type === 'url' && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 px-2 text-xs"
                                        disabled={isFetchingUrl}
                                        onClick={() => onFetchUrl(loadedSource.originalUrl)}
                                    >
                                        <RefreshCw className={`h-3 w-3 ${isFetchingUrl ? 'animate-spin' : ''}`} />
                                        Refetch
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={onDismissSource}
                                    aria-label="Dismiss source banner"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </div>
                    )}

                    <Textarea
                        placeholder="Paste or write your Markdown here, or drop a .md file…"
                        className="h-full min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent font-mono text-sm shadow-none focus-visible:ring-0"
                        value={markdown}
                        onChange={(e) => onMarkdownChange(e.target.value)}
                    />

                    {isDraggingFile && (
                        <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/60 bg-background/90 backdrop-blur-sm">
                            <Upload className="h-6 w-6 text-primary" />
                            <p className="text-sm font-medium">Drop Markdown file to load</p>
                        </div>
                    )}
                </CardContent>
            )}

            {inputMode === 'url' && (
                <CardContent className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                    <form onSubmit={handleUrlSubmit} noValidate className="space-y-3">
                        <div className="space-y-1.5">
                            <Label htmlFor={urlInputId} className="text-sm font-medium">
                                Fetch Markdown from URL
                            </Label>
                            <p className="text-xs text-muted-foreground">
                                Paste a raw Markdown URL, or a GitHub, GitLab, or Gist link. Fetched directly in your
                                browser.
                            </p>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                                id={urlInputId}
                                type="text"
                                inputMode="url"
                                autoComplete="url"
                                spellCheck={false}
                                placeholder="https://raw.githubusercontent.com/user/repo/main/README.md"
                                value={urlInput}
                                onChange={(e) => onUrlInputChange(e.target.value)}
                                onPaste={handleUrlPaste}
                                disabled={isFetchingUrl}
                                className="flex-1 font-mono text-xs sm:text-sm"
                            />
                            {isFetchingUrl ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={onCancelFetch}
                                    className="shrink-0"
                                >
                                    <Loader2 className="animate-spin" />
                                    Cancel
                                </Button>
                            ) : (
                                <Button
                                    type="submit"
                                    disabled={!urlInput.trim()}
                                    className="shrink-0"
                                >
                                    <Link2 />
                                    Fetch
                                </Button>
                            )}
                        </div>
                    </form>

                    {urlError && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{urlError}</AlertDescription>
                        </Alert>
                    )}

                    {loadedSource?.type === 'url' && !isFetchingUrl && (
                        <div className="space-y-4 rounded-lg border bg-card p-4">
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                                    <span className="truncate text-sm font-medium">{loadedSource.label}</span>
                                    {loadedSource.wasNormalized && (
                                        <Badge variant="secondary" className="text-[11px] font-normal">
                                            Raw URL resolved
                                        </Badge>
                                    )}
                                </div>
                                <a
                                    href={loadedSource.fetchedUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={loadedSource.fetchedUrl}
                                    className="inline-flex max-w-full items-center gap-1 truncate text-xs text-muted-foreground transition-colors hover:text-foreground hover:underline"
                                >
                                    <span className="truncate">{loadedSource.fetchedUrl}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onInputModeChange('write')}
                                >
                                    <Pencil />
                                    Edit Markdown
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onFetchUrl(loadedSource.originalUrl)}
                                >
                                    <RefreshCw />
                                    Refetch
                                </Button>
                                {onViewPreviewMobile && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        className="lg:hidden"
                                        onClick={onViewPreviewMobile}
                                    >
                                        <Eye />
                                        View Preview
                                    </Button>
                                )}
                            </div>

                            {loadedSnippet}
                        </div>
                    )}

                    {!loadedSource && !urlError && !isFetchingUrl && (
                        <div className="rounded-lg border border-dashed bg-muted/30 p-4 text-xs text-muted-foreground">
                            <p className="font-medium text-foreground">Supported URLs</p>
                            <ul className="mt-2 list-disc space-y-1 pl-4">
                                <li>
                                    Any CORS-enabled raw Markdown URL (
                                    <code className="font-mono">.md</code>,{' '}
                                    <code className="font-mono">.markdown</code>,{' '}
                                    <code className="font-mono">.txt</code>)
                                </li>
                                <li>
                                    GitHub file URLs — automatically fetched via{' '}
                                    <code className="font-mono">raw.githubusercontent.com</code>
                                </li>
                                <li>GitHub Gist and GitLab file URLs</li>
                            </ul>
                        </div>
                    )}
                </CardContent>
            )}

            {inputMode === 'upload' && (
                <CardContent className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                    <div
                        role="button"
                        tabIndex={0}
                        onClick={openFilePicker}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                openFilePicker();
                            }
                        }}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isDraggingFile
                                ? 'border-primary bg-primary/5'
                                : 'border-muted-foreground/25 bg-muted/20 hover:border-muted-foreground/45 hover:bg-muted/40'
                        }`}
                    >
                        <div className="mb-3 rounded-full bg-background p-3 shadow-sm ring-1 ring-border">
                            <Upload className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <p className="text-sm font-medium">
                            {isDraggingFile
                                ? 'Drop your Markdown file here'
                                : 'Drop a Markdown file here, or click to browse'}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            .md, .markdown, .mdx, or .txt up to 5 MB · Stays in your browser
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mt-4"
                            onClick={(event) => {
                                event.stopPropagation();
                                openFilePicker();
                            }}
                        >
                            <Upload />
                            Choose Markdown file
                        </Button>
                    </div>

                    {fileError && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{fileError}</AlertDescription>
                        </Alert>
                    )}

                    {loadedSource?.type === 'file' && (
                        <div className="space-y-4 rounded-lg border bg-card p-4">
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                                    <span className="truncate text-sm font-medium">{loadedSource.name}</span>
                                    <Badge variant="secondary" className="text-[11px] font-normal">
                                        {formatFileSize(loadedSource.size)}
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Ready to preview and copy for Medium.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onInputModeChange('write')}
                                >
                                    <Pencil />
                                    Edit Markdown
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={openFilePicker}
                                >
                                    <Upload />
                                    Replace file
                                </Button>
                                {onViewPreviewMobile && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        className="lg:hidden"
                                        onClick={onViewPreviewMobile}
                                    >
                                        <Eye />
                                        View Preview
                                    </Button>
                                )}
                            </div>

                            {loadedSnippet}
                        </div>
                    )}
                </CardContent>
            )}

            {tableTip ? (
                <CardFooter className="shrink-0 animate-in fade-in slide-in-from-bottom-1 border-t px-4 py-3 duration-200">
                    <Alert className="w-full py-2">
                        <Info className="h-4 w-4" />
                        <AlertDescription className="text-muted-foreground">
                            {tableTip}{' '}
                            <button
                                type="button"
                                onClick={onOpenAdvanced}
                                className="font-medium text-foreground underline-offset-4 transition-colors hover:underline"
                            >
                                Change in Advanced
                            </button>
                        </AlertDescription>
                    </Alert>
                </CardFooter>
            ) : null}
        </Card>
    );
};

export default MarkdownSourcePane;
