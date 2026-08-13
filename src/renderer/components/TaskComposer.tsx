import { useRef, useState } from 'react';
import { ArrowRight, FolderOpen, Paperclip, X } from 'lucide-react';
import type { ContentBlock } from '../types';
import { SkillMentionPicker } from './SkillMentionPicker';

type AttachedFile = {
  name: string;
  path: string;
  size: number;
  type: string;
  inlineDataBase64?: string;
};
type PastedImage = { url: string; base64: string; mediaType: string };

export interface TaskComposerSubmission {
  prompt: string;
  contentBlocks: ContentBlock[];
  firstFileName?: string;
}

interface TaskComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (submission: TaskComposerSubmission) => Promise<boolean | void>;
  placeholder: string;
  submitLabel: string;
  submittingLabel?: string;
  workingDir?: string | null;
  onSelectWorkingDir?: () => void;
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

export function TaskComposer(props: TaskComposerProps) {
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [images, setImages] = useState<PastedImage[]>([]);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const composing = useRef(false);
  const canSubmit = Boolean(props.value.trim() || files.length || images.length);

  const addBlobs = async (items: File[]) => {
    const nextImages: PastedImage[] = [];
    const nextFiles: AttachedFile[] = [];
    for (const file of items) {
      if (file.type.startsWith('image/')) {
        nextImages.push({
          url: URL.createObjectURL(file),
          base64: await blobToBase64(file),
          mediaType: file.type,
        });
      } else {
        const fileWithPath = file as File & { path?: string };
        nextFiles.push({
          name: file.name,
          path: fileWithPath.path || '',
          size: file.size,
          type: file.type || 'application/octet-stream',
          inlineDataBase64: fileWithPath.path ? undefined : await blobToBase64(file),
        });
      }
    }
    setImages((current) => [...current, ...nextImages]);
    setFiles((current) => [...current, ...nextFiles]);
  };

  const selectFiles = async () => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.selectFiles();
    setFiles((current) => [
      ...current,
      ...paths.map((filePath) => ({
        name: filePath.split(/[/\\]/).pop() || '附件',
        path: filePath,
        size: 0,
        type: 'application/octet-stream',
      })),
    ]);
  };

  const submit = async () => {
    if (!canSubmit || submitting) return;
    const contentBlocks: ContentBlock[] = [
      ...images.map(
        (image): ContentBlock => ({
          type: 'image',
          source: {
            type: 'base64',
            media_type: image.mediaType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
            data: image.base64,
          },
        })
      ),
      ...files.map(
        (file): ContentBlock => ({
          type: 'file_attachment',
          filename: file.name,
          relativePath: file.path,
          size: file.size,
          mimeType: file.type,
          inlineDataBase64: file.inlineDataBase64,
        })
      ),
      ...(props.value.trim() ? [{ type: 'text' as const, text: props.value.trim() }] : []),
    ];
    setSubmitting(true);
    try {
      const accepted = await props.onSubmit({
        prompt: props.value.trim(),
        contentBlocks,
        firstFileName: files[0]?.name,
      });
      if (accepted !== false) {
        images.forEach((image) => URL.revokeObjectURL(image.url));
        setImages([]);
        setFiles([]);
        props.onChange('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void addBlobs(Array.from(event.dataTransfer.files));
      }}
      className={`rounded-[1.35rem] border border-border-muted bg-background/90 shadow-soft px-5 py-4 space-y-3 transition ${dragging ? 'ring-2 ring-accent bg-accent/5' : ''}`}
    >
      {images.length > 0 && (
        <div className="flex gap-2 overflow-x-auto">
          {images.map((image, index) => (
            <div key={image.url} className="relative shrink-0">
              <img
                src={image.url}
                alt={`资料图片 ${index + 1}`}
                className="h-20 w-20 rounded-xl object-cover border border-border"
              />
              <button
                type="button"
                aria-label="移除图片"
                onClick={() => setImages((current) => current.filter((_, item) => item !== index))}
                className="absolute -right-1 -top-1 rounded-full bg-error p-1 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map((file, index) => (
            <span
              key={`${file.path}-${index}`}
              className="inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-1.5 text-sm text-text-secondary"
            >
              <span className="truncate">{file.name}</span>
              <button
                type="button"
                aria-label="移除附件"
                onClick={() => setFiles((current) => current.filter((_, item) => item !== index))}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="relative">
        <textarea
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onPaste={(event) => {
            const pasted = Array.from(event.clipboardData.items).flatMap((item) =>
              item.type.startsWith('image/') && item.getAsFile() ? [item.getAsFile()!] : []
            );
            if (pasted.length) {
              event.preventDefault();
              void addBlobs(pasted);
            }
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !composing.current
            ) {
              event.preventDefault();
              void submit();
            }
          }}
          rows={3}
          placeholder={props.placeholder}
          className="min-h-[78px] max-h-48 w-full resize-none bg-transparent text-base leading-relaxed text-text-primary outline-none placeholder:text-text-muted"
        />
        <SkillMentionPicker
          value={props.value}
          onChange={props.onChange}
          className="top-full mt-2"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-muted pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          {props.onSelectWorkingDir && (
            <button
              type="button"
              onClick={props.onSelectWorkingDir}
              className="flex max-w-56 items-center gap-2 text-sm text-text-secondary hover:text-text-primary"
            >
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {props.workingDir?.split(/[/\\]/).pop() || '选择工作文件夹'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void selectFiles()}
            className="flex items-center gap-2 text-sm text-text-secondary hover:text-text-primary"
          >
            <Paperclip className="h-4 w-4" />
            添加附件
          </button>
        </div>
        <button
          type="submit"
          disabled={!canSubmit || submitting}
          className="btn btn-primary rounded-xl px-5 py-2.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? props.submittingLabel || '正在开始…' : props.submitLabel}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}
