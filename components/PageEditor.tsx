"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  CheckSquare,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Table as TableIcon,
  Trash2,
  Undo2,
} from "lucide-react";
import { normalizeRichTextHtml } from "@/lib/constants";

interface PageEditorProps {
  initialContent: string;
  placeholder?: string;
  onContentChange: (html: string) => void;
  onAutoSave: (html: string) => Promise<boolean | void> | void;
  onDirtyChange?: (dirty: boolean) => void;
  debounceMs?: number;
}

export function PageEditor({
  initialContent,
  placeholder = "Write rough observations, examples, questions, or checklists here...",
  onContentChange,
  onAutoSave,
  onDirtyChange,
  debounceMs = 600,
}: PageEditorProps) {
  const parsedInitial = useMemo(
    () => normalizeRichTextHtml(initialContent),
    [initialContent],
  );

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const latestHtmlRef = useRef(parsedInitial);

  const onContentChangeRef = useRef(onContentChange);
  const onAutoSaveRef = useRef(onAutoSave);
  const onDirtyChangeRef = useRef(onDirtyChange);

  useEffect(() => {
    onContentChangeRef.current = onContentChange;
    onAutoSaveRef.current = onAutoSave;
    onDirtyChangeRef.current = onDirtyChange;
  }, [onContentChange, onAutoSave, onDirtyChange]);

  const inFlight = useRef<string | null>(null);
  const flush = useCallback(async (html: string) => {
    if (inFlight.current === html) return;
    inFlight.current = html;
    try {
      const ok = await onAutoSaveRef.current(html);
      if (ok !== false && latestHtmlRef.current === html)
        dirtyRef.current = false;
    } catch {
      onDirtyChangeRef.current?.(true);
    } finally {
      if (inFlight.current === html) inFlight.current = null;
    }
  }, []);
  const editor = useEditor({
    immediatelyRender: false,
    editorProps: {
      attributes: { "aria-label": placeholder, "aria-multiline": "true" },
    },
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2],
        },
      }),
      Highlight.configure({
        multicolor: false,
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      TableKit.configure({
        table: {
          resizable: true,
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: parsedInitial,
    onUpdate: ({ editor: instance }) => {
      const html = instance.getHTML();
      latestHtmlRef.current = html;
      dirtyRef.current = true;
      onDirtyChangeRef.current?.(true);
      onContentChangeRef.current(html);

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flush(latestHtmlRef.current);
      }, debounceMs);
    },
    onBlur: ({ editor: instance }) => {
      if (!dirtyRef.current) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const html = instance.getHTML();
      latestHtmlRef.current = html;
      void flush(html);
    },
  });

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        void flush(latestHtmlRef.current);
      }
    };
  }, [flush]);

  const activeState = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed) {
        return {
          h1: false,
          h2: false,
          bold: false,
          italic: false,
          highlight: false,
          bulletList: false,
          orderedList: false,
          taskList: false,
          blockquote: false,
          inTable: false,
          canUndo: false,
          canRedo: false,
        };
      }
      return {
        h1: ed.isActive("heading", { level: 1 }),
        h2: ed.isActive("heading", { level: 2 }),
        bold: ed.isActive("bold"),
        italic: ed.isActive("italic"),
        highlight: ed.isActive("highlight"),
        bulletList: ed.isActive("bulletList"),
        orderedList: ed.isActive("orderedList"),
        taskList: ed.isActive("taskList"),
        blockquote: ed.isActive("blockquote"),
        inTable: ed.isActive("table"),
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo(),
      };
    },
  });

  const toolbarBtnClass = (active: boolean) =>
    `inline-flex h-8 w-8 items-center justify-center border-2 transition-colors ${
      active
        ? "border-ink bg-ink text-white"
        : "border-transparent bg-transparent text-ink hover:border-ink hover:bg-nb-yellow"
    }`;

  const tableActionBtnClass =
    "inline-flex h-7 items-center border-2 border-ink bg-paper px-1.5 font-mono text-[11px] font-bold text-ink transition-colors hover:bg-nb-yellow";

  return (
    <div className="flex flex-1 flex-col">
      {/* Distraction-free Formatting Toolbar */}
      <div
        role="toolbar"
        aria-label="Formatting toolbar"
        className="no-print sticky top-0 z-10 mb-5 flex flex-wrap items-center gap-0.5 border-2 border-ink bg-surface p-1 shadow-nb-sm"
      >
        <button
          type="button"
          onClick={() =>
            editor?.chain().focus().toggleHeading({ level: 1 }).run()
          }
          disabled={!editor}
          title="Heading 1"
          aria-label="Heading 1"
          className={toolbarBtnClass(Boolean(activeState?.h1))}
        >
          <Heading1 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() =>
            editor?.chain().focus().toggleHeading({ level: 2 }).run()
          }
          disabled={!editor}
          title="Heading 2"
          aria-label="Heading 2"
          className={toolbarBtnClass(Boolean(activeState?.h2))}
        >
          <Heading2 className="h-4 w-4" />
        </button>

        <span className="mx-1 h-5 w-0.5 bg-ink" aria-hidden />

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleBold().run()}
          disabled={!editor}
          title="Bold"
          aria-label="Bold"
          className={toolbarBtnClass(Boolean(activeState?.bold))}
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          disabled={!editor}
          title="Italic"
          aria-label="Italic"
          className={toolbarBtnClass(Boolean(activeState?.italic))}
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleHighlight().run()}
          disabled={!editor}
          title="Highlight (Yellow Marker)"
          aria-label="Highlight"
          className={toolbarBtnClass(Boolean(activeState?.highlight))}
        >
          <Highlighter className="h-3.5 w-3.5" />
        </button>

        <span className="mx-1 h-5 w-0.5 bg-ink" aria-hidden />

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          disabled={!editor}
          title="Bullet List"
          aria-label="Bullet List"
          className={toolbarBtnClass(Boolean(activeState?.bulletList))}
        >
          <List className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          disabled={!editor}
          title="Numbered List"
          aria-label="Numbered List"
          className={toolbarBtnClass(Boolean(activeState?.orderedList))}
        >
          <ListOrdered className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleTaskList().run()}
          disabled={!editor}
          title="Checklist"
          aria-label="Checklist"
          className={toolbarBtnClass(Boolean(activeState?.taskList))}
        >
          <CheckSquare className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          disabled={!editor}
          title="Quote / Callout"
          aria-label="Quote"
          className={toolbarBtnClass(Boolean(activeState?.blockquote))}
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() =>
            editor
              ?.chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run()
          }
          disabled={!editor}
          title="Insert 3×3 Table"
          aria-label="Insert Table"
          className={toolbarBtnClass(Boolean(activeState?.inTable))}
        >
          <TableIcon className="h-3.5 w-3.5" />
        </button>

        <span className="mx-1 h-5 w-0.5 bg-ink" aria-hidden />

        <button
          type="button"
          onClick={() => editor?.chain().focus().undo().run()}
          disabled={!editor || !activeState?.canUndo}
          title="Undo"
          aria-label="Undo"
          className={`${toolbarBtnClass(false)} disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-transparent disabled:hover:bg-transparent`}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor?.chain().focus().redo().run()}
          disabled={!editor || !activeState?.canRedo}
          title="Redo"
          aria-label="Redo"
          className={`${toolbarBtnClass(false)} disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-transparent disabled:hover:bg-transparent`}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        {/* Contextual Table Row/Col Controls */}
        {activeState?.inTable && (
          <div className="mt-1 flex w-full flex-wrap items-center gap-1 border-t-2 border-ink pt-1.5">
            <span className="mr-1 font-mono text-[10px] font-bold uppercase text-muted">
              Table:
            </span>
            <button
              type="button"
              onClick={() => editor?.chain().focus().addRowAfter().run()}
              className={tableActionBtnClass}
            >
              +Row
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteRow().run()}
              className={tableActionBtnClass}
            >
              -Row
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().addColumnAfter().run()}
              className={tableActionBtnClass}
            >
              +Col
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteColumn().run()}
              className={tableActionBtnClass}
            >
              -Col
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteTable().run()}
              title="Delete table"
              aria-label="Delete table"
              className="ml-auto inline-flex h-7 items-center gap-1 border-2 border-ink bg-nb-pink-soft px-2 font-mono text-[11px] font-bold text-ink hover:bg-nb-pink"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete table</span>
            </button>
          </div>
        )}
      </div>

      {/* TipTap Editor Surface */}
      <div className="flex-1">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
