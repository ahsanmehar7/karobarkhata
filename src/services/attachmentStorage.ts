import {
  AttachmentKind,
  LedgerAttachmentPayload,
  SupportedAttachmentMime,
} from '../types';

export const MAX_ATTACHMENTS_PER_ENTRY = 3;
export const MAX_RAW_PDF_BYTES = 320 * 1024; // ~430KB base64, safely under 500KB Firestore rule ceiling
export const MAX_DATA_URL_LENGTH = 490_000;

const DB_NAME = 'karobar_khata_attachments_db';
const DB_VERSION = 1;
const STORE_NAME = 'attachments';

// In-memory fallback if IndexedDB is blocked in restricted browsers
const memoryStore = new Map<string, LedgerAttachmentPayload>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAttachmentLocal(payload: LedgerAttachmentPayload): Promise<void> {
  memoryStore.set(payload.id, payload);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveAttachmentsLocal(payloads: LedgerAttachmentPayload[]): Promise<void> {
  for (const p of payloads) {
    await saveAttachmentLocal(p);
  }
}

export async function getAttachmentLocal(id: string): Promise<LedgerAttachmentPayload | null> {
  const cached = memoryStore.get(id);
  if (cached) return cached;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        const result = (req.result as LedgerAttachmentPayload | undefined) || null;
        if (result) memoryStore.set(id, result);
        resolve(result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteAttachmentLocal(id: string): Promise<void> {
  memoryStore.delete(id);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteAttachmentsLocal(ids: string[]): Promise<void> {
  for (const id of ids) {
    await deleteAttachmentLocal(id);
  }
}

export async function clearAllAttachmentsLocal(): Promise<void> {
  memoryStore.clear();
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export class AttachmentValidationError extends Error {
  code: 'UNSUPPORTED_TYPE' | 'PDF_TOO_LARGE' | 'IMAGE_TOO_LARGE' | 'READ_FAILED';
  constructor(
    code: 'UNSUPPORTED_TYPE' | 'PDF_TOO_LARGE' | 'IMAGE_TOO_LARGE' | 'READ_FAILED',
    message: string
  ) {
    super(message);
    this.code = code;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () =>
      reject(new AttachmentValidationError('READ_FAILED', 'Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new AttachmentValidationError('READ_FAILED', 'Unable to decode image file.'));
    img.src = src;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.max(1, Math.round((base64Len * 3) / 4));
}

async function compressImageToDataUrl(file: File): Promise<{
  dataUrl: string;
  mimeType: SupportedAttachmentMime;
  size: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const presets: Array<{ maxEdge: number; quality: number }> = [
      { maxEdge: 1280, quality: 0.78 },
      { maxEdge: 1024, quality: 0.7 },
      { maxEdge: 820, quality: 0.6 },
      { maxEdge: 640, quality: 0.5 },
    ];

    for (const preset of presets) {
      const ratio = Math.min(1, preset.maxEdge / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new AttachmentValidationError('READ_FAILED', 'Canvas unavailable.');
      }
      // White background prevents black transparency when saving PNG screenshots as JPEG
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      const dataUrl = canvas.toDataURL('image/jpeg', preset.quality);
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
        return {
          dataUrl,
          mimeType: 'image/jpeg',
          size: estimateBase64Bytes(dataUrl),
        };
      }
    }

    throw new AttachmentValidationError(
      'IMAGE_TOO_LARGE',
      'Image could not be compressed under 350 KB.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function sanitizeFileName(raw: string, mimeType: SupportedAttachmentMime): string {
  const cleaned = raw.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 140);
  if (cleaned) return cleaned;
  return mimeType === 'application/pdf' ? 'receipt.pdf' : 'receipt.jpg';
}

export async function processAttachmentFile(
  file: File,
  kind: AttachmentKind
): Promise<LedgerAttachmentPayload> {
  const mime = (file.type || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = mime.startsWith('image/');

  if (!isPdf && !isImage) {
    throw new AttachmentValidationError(
      'UNSUPPORTED_TYPE',
      'Only images (JPG, PNG, WebP) and PDF files are supported.'
    );
  }

  const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  if (isPdf) {
    if (file.size > MAX_RAW_PDF_BYTES) {
      throw new AttachmentValidationError(
        'PDF_TOO_LARGE',
        'PDF must be 320 KB or smaller. You can attach a photo/screenshot of the bill instead.'
      );
    }
    const rawDataUrl = await readFileAsDataUrl(file);
    const dataUrl = rawDataUrl.startsWith('data:application/pdf;base64,')
      ? rawDataUrl
      : `data:application/pdf;base64,${rawDataUrl.split(',')[1] || ''}`;

    if (dataUrl.length > MAX_DATA_URL_LENGTH || dataUrl.length < 28) {
      throw new AttachmentValidationError(
        'PDF_TOO_LARGE',
        'PDF exceeds the attachment size limit.'
      );
    }

    return {
      id,
      name: sanitizeFileName(file.name, 'application/pdf'),
      mimeType: 'application/pdf',
      size: estimateBase64Bytes(dataUrl),
      kind,
      dataUrl,
    };
  }

  const compressed = await compressImageToDataUrl(file);
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
  return {
    id,
    name: sanitizeFileName(`${baseName}.jpg`, compressed.mimeType),
    mimeType: compressed.mimeType,
    size: compressed.size,
    kind,
    dataUrl: compressed.dataUrl,
  };
}

export function formatAttachmentSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(1, bytes || 0)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function dataUrlToBlobUrl(dataUrl: string): string {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);base64/.exec(header || '');
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

export function downloadAttachment(payload: LedgerAttachmentPayload): void {
  const url = dataUrlToBlobUrl(payload.dataUrl);
  const link = document.createElement('a');
  link.href = url;
  link.download = payload.name || 'attachment';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
