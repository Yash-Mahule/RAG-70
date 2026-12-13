import { useState } from 'react';
import { apiClient, type ManualRecord } from '../lib/api-client';
import { useToast } from '../lib/toast';

/** Manages loading state and error feedback for downloading manual PDFs. */
export function useManualDownload() {
  const toast = useToast();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  async function downloadManual(
    manual: Pick<ManualRecord, 'id' | 'originalFilename'>,
  ): Promise<void> {
    setDownloadingId(manual.id);
    try {
      await apiClient.downloadManual(manual.id, manual.originalFilename);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Could not download manual.');
    } finally {
      setDownloadingId((current) => (current === manual.id ? null : current));
    }
  }

  return { downloadingId, downloadManual };
}
