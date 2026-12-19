import { useCallback, useState } from 'react';
import { saveFile, type SaveFileOptions } from './files';

/** Local replacement for the hosted file-upload hook. Same call shape: `upload(file, opts?) → { url }`. */
export function useUpload() {
  const [isUploading, setIsUploading] = useState(false);

  const upload = useCallback(async (
    file: File,
    opts?: SaveFileOptions,
  ): Promise<{ url: string; name: string; size: number; type: string }> => {
    setIsUploading(true);
    try {
      const saved = await saveFile(file, opts);
      return { url: saved.url, name: saved.name, size: saved.size, type: saved.type };
    } finally {
      setIsUploading(false);
    }
  }, []);

  return { upload, isUploading };
}
