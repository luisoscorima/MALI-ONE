import { useCallback, useRef, type RefObject } from 'react';
import type { NewsletterBrand } from '@mali-one/shared';
import type { NewsletterEditorHandle } from '@/components/newsletter-editor';
import { useConfirm } from '@/hooks/use-confirm';
import { preserveEditorExport } from '@/lib/newsletter-editor-save';

type DraftFields = {
  title: string;
  subject: string;
  brand: NewsletterBrand | null;
  slug?: string;
  status?: 'draft' | 'published';
};

const EMPTY_FIELDS: DraftFields = { title: '', subject: '', brand: null };

export function useNewsletterDiscard(editorRef: RefObject<NewsletterEditorHandle | null>) {
  const confirm = useConfirm();
  const savedFields = useRef(EMPTY_FIELDS);
  const preservedChanges = useRef(false);

  const resetDraft = useCallback((fields: DraftFields = EMPTY_FIELDS) => {
    savedFields.current = fields;
    preservedChanges.current = false;
  }, []);

  function preserveDraftContent() {
    const hasChanges = editorRef.current?.hasUnsavedChanges() ?? false;
    const exported = preserveEditorExport(editorRef);
    preservedChanges.current ||= hasChanges;
    return exported;
  }

  async function confirmDiscard(fields: DraftFields) {
    const saved = savedFields.current;
    const editor = editorRef.current;
    const hasChanges =
      fields.title.trim() !== saved.title.trim() ||
      fields.subject.trim() !== saved.subject.trim() ||
      fields.brand !== saved.brand ||
      fields.slug?.trim().toLowerCase() !== saved.slug?.trim().toLowerCase() ||
      fields.status !== saved.status ||
      preservedChanges.current ||
      editor?.hasPendingUploads() ||
      editor?.hasUnsavedChanges();

    return !hasChanges || confirm({
      title: '¿Descartar cambios sin guardar?',
      description: 'Si sales del editor, se perderán los cambios de este boletín.',
      confirmLabel: 'Descartar cambios',
      cancelLabel: 'Seguir editando',
      variant: 'destructive',
    });
  }

  return { resetDraft, preserveDraftContent, confirmDiscard };
}
