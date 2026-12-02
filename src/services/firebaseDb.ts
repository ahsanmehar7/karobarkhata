import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AppData,
  BusinessSettings,
  DevicePairingSession,
  DevicePairingStatus,
  Invoice,
  LedgerAttachmentMeta,
  LedgerAttachmentPayload,
  LedgerEntry,
  Party,
  Product,
  StockMovement,
  SupportedAttachmentMime,
  SyncedDevice,
} from '../types';
import { getAttachmentLocal } from './attachmentStorage';
import { auth, firebaseApp } from './googleAuth';

export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Firestore connectivity on app boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// --- Device Identity Helpers ---
const DEVICE_ID_KEY = 'karobar_khata_device_id';
const DEVICE_NAME_KEY = 'karobar_khata_device_name';
const LINKED_WORKSPACE_PREFIX = 'karobar_khata_linked_ws_';
export const PAIRING_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_WORKSPACE_MEMBERS = 10;

export function getLocalLinkedWorkspaceOwnerId(myUid: string): string | null {
  try {
    const val = localStorage.getItem(`${LINKED_WORKSPACE_PREFIX}${myUid}`);
    if (val && /^[a-zA-Z0-9_-]{1,128}$/.test(val) && val !== myUid) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function setLocalLinkedWorkspaceOwnerId(myUid: string, ownerUid: string | null): void {
  try {
    const key = `${LINKED_WORKSPACE_PREFIX}${myUid}`;
    if (ownerUid && ownerUid !== myUid && /^[a-zA-Z0-9_-]{1,128}$/.test(ownerUid)) {
      localStorage.setItem(key, ownerUid);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function detectDevicePlatform(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const os = /CrOS/i.test(ua)
    ? 'ChromeOS'
    : /Android/i.test(ua)
      ? /Mobile/i.test(ua)
        ? 'Android'
        : 'Android Tablet'
      : /iPad/i.test(ua)
        ? 'iPadOS'
        : /iPhone|iPod/i.test(ua)
          ? 'iOS'
          : /Windows/i.test(ua)
            ? 'Windows'
            : /Mac OS X/i.test(ua)
              ? 'macOS'
              : /Linux/i.test(ua)
                ? 'Linux'
                : 'Web';

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
      ? 'Chrome'
      : /Safari/i.test(ua)
        ? 'Safari'
        : /Firefox/i.test(ua)
          ? 'Firefox'
          : 'Browser';

  return `${os} · ${browser}`.slice(0, 60);
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const created = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `dev-${Date.now().toString(36)}`;
  }
}

export function getLocalDeviceName(): string {
  try {
    const saved = localStorage.getItem(DEVICE_NAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 80);
  } catch {
    // Fallback below
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/CrOS/i.test(ua)) return 'Chromebook';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Phone' : 'Android Tablet';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'My Device';
}

export function setLocalDeviceName(name: string): void {
  try {
    localStorage.setItem(DEVICE_NAME_KEY, name.trim().slice(0, 80));
  } catch {
    // Ignore storage errors
  }
}

export function generateSecurePairingId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let token = '';
  for (let i = 0; i < bytes.length; i += 1) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return `pair_${token}`;
}

export function extractPairingIdFromScan(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Direct pairing code e.g. pair_AbCd...
  if (/^pair_[a-zA-Z0-9_-]{12,64}$/.test(trimmed)) {
    return trimmed;
  }

  // URL containing ?pair=...
  try {
    const parsedUrl = new URL(trimmed);
    const param = parsedUrl.searchParams.get('pair')?.trim();
    if (param && /^pair_[a-zA-Z0-9_-]{12,64}$/.test(param)) {
      return param;
    }
  } catch {
    // Not a full URL; check query-string pattern fallback
    const match = trimmed.match(/[?&]pair=(pair_[a-zA-Z0-9_-]{12,64})/);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}

function sanitizeMemberIds(memberIds?: string[]): string[] {
  if (!Array.isArray(memberIds) || memberIds.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of memberIds) {
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
      if (out.length >= MAX_WORKSPACE_MEMBERS) break;
    }
  }
  return out;
}

// --- Defensive Payload Sanitizers matching firebase-blueprint.json ---
function clampStr(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).trim().slice(0, max);
}

function safeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}-${Date.now()}`;
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof val === 'string' ? val : new Date().toISOString();
}

function normalizeLanguage(val: unknown): BusinessSettings['language'] {
  if (val === 'en') return 'en';
  if (val === 'roman') return 'roman';
  return 'ur';
}

function buildWorkspacePayload(uid: string, settings: BusinessSettings, isCreate: boolean) {
  const base: Record<string, unknown> = {
    ownerId: uid,
    businessName: clampStr(settings.businessName, 140, 'Karobar Khata') || 'Karobar Khata',
    ownerName: clampStr(settings.ownerName, 100),
    phone: clampStr(settings.phone, 40),
    address: clampStr(settings.address, 240),
    currency: clampStr(settings.currency, 12, 'Rs.') || 'Rs.',
    defaultTaxPercent: Math.min(100, Math.max(0, Number(settings.defaultTaxPercent) || 0)),
    lowStockThreshold: Math.min(
      100000,
      Math.max(1, Math.round(Number(settings.lowStockThreshold) || 10))
    ),
    language: normalizeLanguage(settings.language),
    updatedAt: serverTimestamp(),
  };
  if (settings.lastCloudBackupAt) {
    base.lastCloudBackupAt = clampStr(settings.lastCloudBackupAt, 64);
  }
  if (isCreate) {
    base.createdAt = serverTimestamp();
  }
  return base;
}

function buildProductPayload(uid: string, p: Product, isCreate: boolean, memberIds?: string[]) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const base: Record<string, unknown> = {
    ownerId: uid,
    name: clampStr(p.name, 160, 'Item') || 'Item',
    sku: clampStr(p.sku, 64, 'SKU-001').toUpperCase() || 'SKU-001',
    category: clampStr(p.category, 80),
    unit: clampStr(p.unit, 40, 'Pcs') || 'Pcs',
    purchasePrice: Math.max(0, Number(p.purchasePrice) || 0),
    salePrice: Math.max(0, Number(p.salePrice) || 0),
    quantity: Math.max(0, Number(p.quantity) || 0),
    minStock: Math.max(0, Number(p.minStock) || 0),
    updatedDate: clampStr(p.updatedAt, 32, new Date().toISOString().slice(0, 10)),
    updatedAt: serverTimestamp(),
  };
  if (cleanMembers.length > 0) {
    base.memberIds = cleanMembers;
  }
  if (isCreate) {
    base.createdAt = serverTimestamp();
  }
  return base;
}

function buildMovementPayload(uid: string, m: StockMovement, memberIds?: string[]) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    productId: safeId(m.productId, 'prod'),
    productName: clampStr(m.productName, 160, 'Item') || 'Item',
    type: m.type === 'out' ? 'out' : 'in',
    quantity: Math.max(0.001, Number(m.quantity) || 1),
    reason: clampStr(m.reason, 200),
    date: clampStr(m.date, 32, new Date().toISOString().slice(0, 10)),
    createdAt: serverTimestamp(),
  };
  if (cleanMembers.length > 0) {
    payload.memberIds = cleanMembers;
  }
  return payload;
}

function buildPartyPayload(uid: string, party: Party, isCreate: boolean, memberIds?: string[]) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const base: Record<string, unknown> = {
    ownerId: uid,
    name: clampStr(party.name, 140, 'Party') || 'Party',
    type: party.type === 'supplier' ? 'supplier' : 'customer',
    phone: clampStr(party.phone, 40),
    whatsapp: clampStr(party.whatsapp, 40),
    altPhone: clampStr(party.altPhone, 40),
    email: clampStr(party.email, 140),
    contactPerson: clampStr(party.contactPerson, 100),
    city: clampStr(party.city, 80),
    address: clampStr(party.address, 240),
    notes: clampStr(party.notes, 400),
    openingBalance: Number(party.openingBalance) || 0,
    createdDate: clampStr(party.createdAt, 32, new Date().toISOString().slice(0, 10)),
    updatedAt: serverTimestamp(),
  };
  if (cleanMembers.length > 0) {
    base.memberIds = cleanMembers;
  }
  if (isCreate) {
    base.createdAt = serverTimestamp();
  }
  return base;
}

const ALLOWED_ATTACHMENT_MIMES: SupportedAttachmentMime[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function sanitizeAttachmentMetaList(
  attachments?: LedgerAttachmentMeta[]
): LedgerAttachmentMeta[] {
  if (!Array.isArray(attachments)) return [];
  return attachments.slice(0, 3).map((att) => ({
    id: safeId(att.id, 'att'),
    name: clampStr(att.name, 160, 'attachment') || 'attachment',
    mimeType: ALLOWED_ATTACHMENT_MIMES.includes(att.mimeType)
      ? att.mimeType
      : 'image/jpeg',
    size: Math.min(380000, Math.max(1, Math.round(Number(att.size) || 1))),
    kind: att.kind === 'bill' ? 'bill' : 'payment',
  }));
}

function buildLedgerPayload(uid: string, entry: LedgerEntry, memberIds?: string[]) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    partyId: safeId(entry.partyId, 'party'),
    type: entry.type === 'received' ? 'received' : 'given',
    amount: Math.max(0.01, Number(entry.amount) || 0.01),
    date: clampStr(entry.date, 32, new Date().toISOString().slice(0, 10)),
    note: clampStr(entry.note, 300),
    method: ['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque'].includes(entry.method)
      ? entry.method
      : 'cash',
    createdAt: serverTimestamp(),
  };
  if (entry.invoiceId) {
    payload.invoiceId = safeId(entry.invoiceId, 'inv');
  }
  const cleanAttachments = sanitizeAttachmentMetaList(entry.attachments);
  if (cleanAttachments.length > 0) {
    payload.attachments = cleanAttachments;
  }
  if (cleanMembers.length > 0) {
    payload.memberIds = cleanMembers;
  }
  return payload;
}

function buildLedgerAttachmentPayload(
  uid: string,
  entryId: string,
  partyId: string,
  att: LedgerAttachmentPayload,
  memberIds?: string[]
) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    entryId: safeId(entryId, 'led'),
    partyId: safeId(partyId, 'party'),
    name: clampStr(att.name, 160, 'attachment') || 'attachment',
    mimeType: ALLOWED_ATTACHMENT_MIMES.includes(att.mimeType)
      ? att.mimeType
      : 'image/jpeg',
    size: Math.min(380000, Math.max(1, Math.round(Number(att.size) || 1))),
    kind: att.kind === 'bill' ? 'bill' : 'payment',
    dataUrl: att.dataUrl.slice(0, 500000),
    createdAt: serverTimestamp(),
  };
  if (cleanMembers.length > 0) {
    payload.memberIds = cleanMembers;
  }
  return payload;
}

function buildInvoicePayload(uid: string, inv: Invoice, isCreate: boolean, memberIds?: string[]) {
  const cleanMembers = sanitizeMemberIds(memberIds);
  const boundedItems = inv.items.slice(0, 50).map((it) => ({
    id: safeId(it.id, 'row'),
    ...(it.productId ? { productId: safeId(it.productId, 'prod') } : {}),
    name: clampStr(it.name, 160, 'Item') || 'Item',
    unit: clampStr(it.unit, 40, 'Pcs') || 'Pcs',
    quantity: Math.max(0.01, Number(it.quantity) || 1),
    rate: Math.max(0, Number(it.rate) || 0),
    total: Math.max(0, Number(it.total) || 0),
  }));
  const grandTotal = Math.max(0, Number(inv.grandTotal) || 0);
  const paidAmount = Math.min(grandTotal, Math.max(0, Number(inv.paidAmount) || 0));

  const payload: Record<string, unknown> = {
    ownerId: uid,
    invoiceNumber: clampStr(inv.invoiceNumber, 64, 'INV-001') || 'INV-001',
    type: inv.type === 'purchase' ? 'purchase' : 'sale',
    date: clampStr(inv.date, 32, new Date().toISOString().slice(0, 10)),
    partyName: clampStr(inv.partyName, 140, 'Customer') || 'Customer',
    items: boundedItems,
    subtotal: Math.max(0, Number(inv.subtotal) || 0),
    discount: Math.max(0, Number(inv.discount) || 0),
    taxPercent: Math.min(100, Math.max(0, Number(inv.taxPercent) || 0)),
    taxAmount: Math.max(0, Number(inv.taxAmount) || 0),
    grandTotal,
    paidAmount,
    paymentMethod: ['cash', 'bank', 'easypaisa', 'jazzcash', 'cheque'].includes(inv.paymentMethod)
      ? inv.paymentMethod
      : 'cash',
    notes: clampStr(inv.notes, 500),
    updatedAt: serverTimestamp(),
  };
  if (inv.partyId) {
    payload.partyId = safeId(inv.partyId, 'party');
  }
  if (inv.partyPhone) {
    payload.partyPhone = clampStr(inv.partyPhone, 40);
  }
  if (cleanMembers.length > 0) {
    payload.memberIds = cleanMembers;
  }
  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

// --- Chunked Batch Commit Helper (max 450 ops per batch) ---
async function commitOperations(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  path: string
) {
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + CHUNK_SIZE)) {
        op(batch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Register / Heartbeat Device ---
export async function registerOrUpdateCurrentDevice(
  workspaceUid: string,
  viewerUid: string = workspaceUid,
  memberIds: string[] = []
): Promise<string> {
  const deviceId = getOrCreateDeviceId();
  const devicePath = `users/${workspaceUid}/devices/${deviceId}`;
  const ref = doc(db, 'users', workspaceUid, 'devices', deviceId);
  const cleanMembers = sanitizeMemberIds(memberIds);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: workspaceUid,
        deviceName: getLocalDeviceName(),
        platform: detectDevicePlatform(),
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      };
      if (viewerUid !== workspaceUid) {
        payload.memberUid = viewerUid;
      }
      if (cleanMembers.length > 0) {
        payload.memberIds = cleanMembers;
      }
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        lastSeenAt: serverTimestamp(),
      });
    }
    return deviceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, devicePath);
  }
}

export async function fsRenameDevice(workspaceUid: string, deviceId: string, deviceName: string) {
  const cleanName = clampStr(deviceName, 80, 'My Device') || 'My Device';
  const path = `users/${workspaceUid}/devices/${deviceId}`;
  const isCurrent = deviceId === getOrCreateDeviceId();
  try {
    if (isCurrent) {
      setLocalDeviceName(cleanName);
    }
    await updateDoc(doc(db, 'users', workspaceUid, 'devices', deviceId), {
      deviceName: cleanName,
      ...(isCurrent ? { platform: detectDevicePlatform() } : {}),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const WORKSPACE_SUBCOLLECTIONS = [
  'devices',
  'products',
  'stockMovements',
  'parties',
  'ledgerEntries',
  'ledgerAttachments',
  'invoices',
] as const;

async function stampMemberIdsAcrossWorkspace(ownerUid: string, nextMemberIds: string[]) {
  const cleanMembers = sanitizeMemberIds(nextMemberIds);
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const colName of WORKSPACE_SUBCOLLECTIONS) {
    const colPath = `users/${ownerUid}/${colName}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', ownerUid, colName), where('ownerId', '==', ownerUid))
      );
      snap.docs.forEach((docSnap) => {
        ops.push((b) => b.update(docSnap.ref, { memberIds: cleanMembers }));
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  }

  if (ops.length > 0) {
    await commitOperations(ops, `users/${ownerUid}`);
  }
}

export async function fsRemoveDevice(
  workspaceUid: string,
  deviceId: string,
  memberUidToCheck?: string
) {
  const path = `users/${workspaceUid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', workspaceUid, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  // If the owner removed a QR-linked companion device, check if that companion UID has any
  // remaining devices. If not, revoke its access from memberIds across the workspace.
  const currentAuthUid = auth.currentUser?.uid;
  if (
    memberUidToCheck &&
    memberUidToCheck !== workspaceUid &&
    currentAuthUid === workspaceUid
  ) {
    try {
      const devicesSnap = await getDocs(
        query(collection(db, 'users', workspaceUid, 'devices'), where('ownerId', '==', workspaceUid))
      );
      const stillHasDevice = devicesSnap.docs.some(
        (d) => d.data().memberUid === memberUidToCheck
      );
      if (!stillHasDevice) {
        const rootRef = doc(db, 'users', workspaceUid);
        const rootSnap = await getDoc(rootRef);
        const existingMembers = sanitizeMemberIds(rootSnap.data()?.memberIds as string[] | undefined);
        if (existingMembers.includes(memberUidToCheck)) {
          const nextMembers = existingMembers.filter((id) => id !== memberUidToCheck);
          await updateDoc(rootRef, {
            memberIds: nextMembers,
            updatedAt: serverTimestamp(),
          });
          await stampMemberIdsAcrossWorkspace(workspaceUid, nextMembers);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${workspaceUid}`);
    }
  }
}

export async function fsSaveLinkedWorkspacePointer(
  myUid: string,
  ownerUid: string | null
): Promise<void> {
  setLocalLinkedWorkspaceOwnerId(myUid, ownerUid);
  const path = `users/${myUid}`;
  try {
    const ref = doc(db, 'users', myUid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      linkedWorkspaceOwnerId: ownerUid && ownerUid !== myUid ? ownerUid : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsGetLinkedWorkspacePointer(myUid: string): Promise<string | null> {
  const localVal = getLocalLinkedWorkspaceOwnerId(myUid);
  const path = `users/${myUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', myUid));
    if (snap.exists()) {
      const remoteVal = snap.data().linkedWorkspaceOwnerId;
      if (typeof remoteVal === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(remoteVal) && remoteVal !== myUid) {
        setLocalLinkedWorkspaceOwnerId(myUid, remoteVal);
        return remoteVal;
      }
      if (remoteVal === '') {
        setLocalLinkedWorkspaceOwnerId(myUid, null);
        return null;
      }
    }
  } catch {
    // Fall back to local cache if offline
  }
  return localVal;
}

export async function fsLeaveSharedWorkspace(ownerUid: string, myUid: string): Promise<void> {
  const deviceId = getOrCreateDeviceId();
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'devices', deviceId));
  } catch {
    // Device may already have been revoked by owner
  }
  await fsSaveLinkedWorkspacePointer(myUid, null);
}

// --- QR Code Multi-Device Pairing Handshake ---
export async function fsCreateDevicePairing(
  ownerUid: string,
  workspaceName: string
): Promise<{ pairingId: string; expiresAtMs: number; pairUrl: string }> {
  const pairingId = generateSecurePairingId();
  const expiresAtMs = Date.now() + PAIRING_TTL_MS;
  const path = `devicePairings/${pairingId}`;
  try {
    await setDoc(doc(db, 'devicePairings', pairingId), {
      ownerId: ownerUid,
      workspaceName: clampStr(workspaceName, 140, 'Karobar Khata') || 'Karobar Khata',
      hostDeviceName: clampStr(getLocalDeviceName(), 80, 'Primary Device') || 'Primary Device',
      status: 'pending' as DevicePairingStatus,
      expiresAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const pairUrl = `${origin}/?pair=${encodeURIComponent(pairingId)}`;
    return { pairingId, expiresAtMs, pairUrl };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeDevicePairing(
  pairingId: string,
  onChange: (session: DevicePairingSession | null) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `devicePairings/${pairingId}`;
  return onSnapshot(
    doc(db, 'devicePairings', pairingId),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      const d = snap.data();
      onChange({
        id: snap.id,
        ownerId: String(d.ownerId || ''),
        workspaceName: String(d.workspaceName || 'Karobar Khata'),
        hostDeviceName: String(d.hostDeviceName || 'Primary Device'),
        status: (d.status || 'pending') as DevicePairingStatus,
        expiresAtMs: Number(d.expiresAtMs) || 0,
        requesterUid: d.requesterUid ? String(d.requesterUid) : undefined,
        requesterDeviceId: d.requesterDeviceId ? String(d.requesterDeviceId) : undefined,
        requesterDeviceName: d.requesterDeviceName ? String(d.requesterDeviceName) : undefined,
        requesterPlatform: d.requesterPlatform ? String(d.requesterPlatform) : undefined,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export type PairingRequestOutcome =
  | { outcome: 'requested'; session: DevicePairingSession }
  | { outcome: 'approved_same_account'; session: DevicePairingSession }
  | { outcome: 'not_found' }
  | { outcome: 'expired' }
  | { outcome: 'already_used' };

export async function fsRequestDevicePairing(
  pairingId: string,
  requesterUid: string
): Promise<PairingRequestOutcome> {
  const path = `devicePairings/${pairingId}`;
  const ref = doc(db, 'devicePairings', pairingId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return { outcome: 'not_found' };
    }
    const d = snap.data();
    const expiresAtMs = Number(d.expiresAtMs) || 0;
    const status = String(d.status || 'pending') as DevicePairingStatus;
    const ownerId = String(d.ownerId || '');
    const workspaceName = String(d.workspaceName || 'Karobar Khata');
    const hostDeviceName = String(d.hostDeviceName || 'Primary Device');

    if (Date.now() > expiresAtMs || status === 'expired') {
      return { outcome: 'expired' };
    }
    if (status !== 'pending') {
      return { outcome: 'already_used' };
    }

    const requesterDeviceId = getOrCreateDeviceId();
    const requesterDeviceName = getLocalDeviceName();
    const requesterPlatform = detectDevicePlatform();

    const isSameAccount = requesterUid === ownerId;
    const nextStatus: DevicePairingStatus = isSameAccount ? 'approved' : 'requested';

    await updateDoc(ref, {
      status: nextStatus,
      requesterUid,
      requesterDeviceId,
      requesterDeviceName,
      requesterPlatform,
      updatedAt: serverTimestamp(),
    });

    if (isSameAccount) {
      // Register this second device directly under the same owner account
      await registerOrUpdateCurrentDevice(ownerId, requesterUid);
    }

    const session: DevicePairingSession = {
      id: pairingId,
      ownerId,
      workspaceName,
      hostDeviceName,
      status: nextStatus,
      expiresAtMs,
      requesterUid,
      requesterDeviceId,
      requesterDeviceName,
      requesterPlatform,
    };

    return isSameAccount
      ? { outcome: 'approved_same_account', session }
      : { outcome: 'requested', session };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsApproveDevicePairing(
  ownerUid: string,
  session: DevicePairingSession
): Promise<string[]> {
  if (!session.requesterUid || !session.requesterDeviceId) {
    throw new Error('Missing requesting device details.');
  }

  const rootRef = doc(db, 'users', ownerUid);
  const rootSnap = await getDoc(rootRef);
  if (!rootSnap.exists()) {
    throw new Error('Workspace not initialized.');
  }

  const existingMembers = sanitizeMemberIds(rootSnap.data().memberIds as string[] | undefined);
  let nextMembers = existingMembers;

  if (session.requesterUid !== ownerUid) {
    if (!existingMembers.includes(session.requesterUid)) {
      if (existingMembers.length >= MAX_WORKSPACE_MEMBERS) {
        throw new Error('MAX_MEMBERS_REACHED');
      }
      nextMembers = [...existingMembers, session.requesterUid];
    }

    // 1. Grant member access on root workspace first
    try {
      await updateDoc(rootRef, {
        memberIds: nextMembers,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${ownerUid}`);
    }

    // 2. Register companion device record under owner workspace
    const companionDeviceId = safeId(session.requesterDeviceId, 'dev');
    const companionDeviceRef = doc(db, 'users', ownerUid, 'devices', companionDeviceId);
    try {
      const existingDevSnap = await getDoc(companionDeviceRef);
      if (!existingDevSnap.exists()) {
        await setDoc(companionDeviceRef, {
          ownerId: ownerUid,
          deviceName: clampStr(session.requesterDeviceName, 80, 'Linked Device') || 'Linked Device',
          platform: clampStr(session.requesterPlatform, 60, 'Web') || 'Web',
          memberUid: session.requesterUid,
          memberIds: nextMembers,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${ownerUid}/devices/${companionDeviceId}`);
    }

    // 3. Stamp memberIds across all workspace collections so companion queries return 100% of records
    await stampMemberIdsAcrossWorkspace(ownerUid, nextMembers);
  }

  // 4. Mark pairing session approved so the companion immediately transitions to live sync
  try {
    await updateDoc(doc(db, 'devicePairings', session.id), {
      status: 'approved' as DevicePairingStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devicePairings/${session.id}`);
  }

  return nextMembers;
}

export async function fsRejectOrExpirePairing(
  pairingId: string,
  status: 'rejected' | 'expired'
): Promise<void> {
  const path = `devicePairings/${pairingId}`;
  try {
    await updateDoc(doc(db, 'devicePairings', pairingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Bootstrap First-Time Cloud Workspace from Local Data ---
export async function ensureCloudWorkspaceInitialized(
  uid: string,
  localData: AppData
): Promise<{ bootstrapped: boolean }> {
  const rootPath = `users/${uid}`;
  const rootRef = doc(db, 'users', uid);

  let exists = false;
  try {
    const snap = await getDoc(rootRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rootPath);
  }

  if (exists) {
    await registerOrUpdateCurrentDevice(uid);
    return { bootstrapped: false };
  }

  // First-time sign-in: upload local data cleanly into Firestore
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const productIds = new Set<string>();
  const partyIds = new Set<string>();

  ops.push((b) => b.set(rootRef, buildWorkspacePayload(uid, localData.settings, true)));

  const deviceId = getOrCreateDeviceId();
  ops.push((b) =>
    b.set(doc(db, 'users', uid, 'devices', deviceId), {
      ownerId: uid,
      deviceName: getLocalDeviceName(),
      platform: detectDevicePlatform(),
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    })
  );

  for (const p of localData.products) {
    const pid = safeId(p.id, 'prod');
    productIds.add(pid);
    ops.push((b) =>
      b.set(doc(db, 'users', uid, 'products', pid), buildProductPayload(uid, p, true))
    );
  }

  for (const m of localData.stockMovements) {
    const pid = safeId(m.productId, 'prod');
    if (!productIds.has(pid)) continue;
    const mid = safeId(m.id, 'mov');
    ops.push((b) =>
      b.set(doc(db, 'users', uid, 'stockMovements', mid), buildMovementPayload(uid, { ...m, productId: pid }))
    );
  }

  for (const party of localData.parties) {
    const partyId = safeId(party.id, 'party');
    partyIds.add(partyId);
    ops.push((b) =>
      b.set(doc(db, 'users', uid, 'parties', partyId), buildPartyPayload(uid, party, true))
    );
  }

  for (const entry of localData.ledgerEntries) {
    const partyId = safeId(entry.partyId, 'party');
    if (!partyIds.has(partyId)) continue;
    const eid = safeId(entry.id, 'led');
    ops.push((b) =>
      b.set(
        doc(db, 'users', uid, 'ledgerEntries', eid),
        buildLedgerPayload(uid, { ...entry, partyId })
      )
    );
    if (entry.attachments && entry.attachments.length > 0) {
      for (const meta of entry.attachments.slice(0, 3)) {
        const localBlob = await getAttachmentLocal(meta.id);
        if (localBlob && localBlob.dataUrl.length >= 28 && localBlob.dataUrl.length <= 500000) {
          const aid = safeId(localBlob.id, 'att');
          ops.push((b) =>
            b.set(
              doc(db, 'users', uid, 'ledgerAttachments', aid),
              buildLedgerAttachmentPayload(uid, eid, partyId, localBlob)
            )
          );
        }
      }
    }
  }

  for (const inv of localData.invoices) {
    if (inv.items.length === 0) continue;
    const iid = safeId(inv.id, 'inv');
    const sanitizedInv: Invoice = {
      ...inv,
      partyId: inv.partyId && partyIds.has(safeId(inv.partyId, 'party')) ? safeId(inv.partyId, 'party') : undefined,
    };
    ops.push((b) =>
      b.set(doc(db, 'users', uid, 'invoices', iid), buildInvoicePayload(uid, sanitizedInv, true))
    );
  }

  await commitOperations(ops, rootPath);
  return { bootstrapped: true };
}

// --- Real-Time Multi-Device Subscriptions ---
export interface WorkspaceListeners {
  onSettings: (settings: BusinessSettings) => void;
  onMemberIds?: (memberIds: string[]) => void;
  onProducts: (products: Product[]) => void;
  onStockMovements: (movements: StockMovement[]) => void;
  onParties: (parties: Party[]) => void;
  onLedgerEntries: (entries: LedgerEntry[]) => void;
  onInvoices: (invoices: Invoice[]) => void;
  onDevices: (devices: SyncedDevice[]) => void;
  onError: (err: unknown) => void;
}

export function subscribeWorkspace(
  workspaceUid: string,
  viewerUid: string,
  handlers: WorkspaceListeners
): () => void {
  const unsubs: Array<() => void> = [];
  const isOwnerViewer = viewerUid === workspaceUid;

  const workspaceQuery = (colName: string) =>
    isOwnerViewer
      ? query(collection(db, 'users', workspaceUid, colName), where('ownerId', '==', workspaceUid))
      : query(
          collection(db, 'users', workspaceUid, colName),
          where('ownerId', '==', workspaceUid),
          where('memberIds', 'array-contains', viewerUid)
        );

  const wrapErr = (op: OperationType, path: string) => (error: unknown) => {
    try {
      handleFirestoreError(error, op, path);
    } catch (wrapped) {
      handlers.onError(wrapped);
    }
  };

  // 1. Settings root doc
  unsubs.push(
    onSnapshot(
      doc(db, 'users', workspaceUid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        if (handlers.onMemberIds) {
          handlers.onMemberIds(sanitizeMemberIds(d.memberIds as string[] | undefined));
        }
        handlers.onSettings({
          businessName: String(d.businessName || 'Karobar Khata'),
          ownerName: String(d.ownerName || ''),
          phone: String(d.phone || ''),
          address: String(d.address || ''),
          currency: String(d.currency || 'Rs.'),
          defaultTaxPercent: Number(d.defaultTaxPercent) || 0,
          lowStockThreshold: Number(d.lowStockThreshold) || 10,
          language: normalizeLanguage(d.language),
          lastCloudBackupAt: d.lastCloudBackupAt ? String(d.lastCloudBackupAt) : undefined,
        });
      },
      wrapErr(OperationType.GET, `users/${workspaceUid}`)
    )
  );

  // 2. Products
  unsubs.push(
    onSnapshot(
      workspaceQuery('products'),
      (snap) => {
        const items: Product[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            sku: String(d.sku || ''),
            category: String(d.category || ''),
            unit: String(d.unit || 'Pcs'),
            purchasePrice: Number(d.purchasePrice) || 0,
            salePrice: Number(d.salePrice) || 0,
            quantity: Number(d.quantity) || 0,
            minStock: Number(d.minStock) || 0,
            updatedAt: String(d.updatedDate || ''),
          };
        });
        handlers.onProducts(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/products`)
    )
  );

  // 3. Stock Movements
  unsubs.push(
    onSnapshot(
      workspaceQuery('stockMovements'),
      (snap) => {
        const items: StockMovement[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              productId: String(d.productId || ''),
              productName: String(d.productName || ''),
              type: (d.type === 'out' ? 'out' : 'in') as 'in' | 'out',
              quantity: Number(d.quantity) || 0,
              reason: String(d.reason || ''),
              date: String(d.date || ''),
              _sortMs: d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : 0,
            };
          })
          .sort((a, b) => b._sortMs - a._sortMs || b.date.localeCompare(a.date))
          .map(({ _sortMs: _, ...rest }) => rest);
        handlers.onStockMovements(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/stockMovements`)
    )
  );

  // 4. Parties
  unsubs.push(
    onSnapshot(
      workspaceQuery('parties'),
      (snap) => {
        const items: Party[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const whatsapp = d.whatsapp ? String(d.whatsapp).trim() : '';
          const altPhone = d.altPhone ? String(d.altPhone).trim() : '';
          const email = d.email ? String(d.email).trim() : '';
          const contactPerson = d.contactPerson ? String(d.contactPerson).trim() : '';
          const city = d.city ? String(d.city).trim() : '';
          const notes = d.notes ? String(d.notes).trim() : '';
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            type: d.type === 'supplier' ? 'supplier' : 'customer',
            phone: String(d.phone || ''),
            ...(whatsapp ? { whatsapp } : {}),
            ...(altPhone ? { altPhone } : {}),
            ...(email ? { email } : {}),
            ...(contactPerson ? { contactPerson } : {}),
            ...(city ? { city } : {}),
            address: String(d.address || ''),
            ...(notes ? { notes } : {}),
            openingBalance: Number(d.openingBalance) || 0,
            createdAt: String(d.createdDate || ''),
          };
        });
        handlers.onParties(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/parties`)
    )
  );

  // 5. Ledger Entries
  unsubs.push(
    onSnapshot(
      workspaceQuery('ledgerEntries'),
      (snap) => {
        const items: LedgerEntry[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const rawAttachments = Array.isArray(d.attachments)
            ? sanitizeAttachmentMetaList(d.attachments as LedgerAttachmentMeta[])
            : undefined;
          return {
            id: docSnap.id,
            partyId: String(d.partyId || ''),
            type: d.type === 'received' ? 'received' : 'given',
            amount: Number(d.amount) || 0,
            date: String(d.date || ''),
            note: String(d.note || ''),
            method: (d.method || 'cash') as LedgerEntry['method'],
            invoiceId: d.invoiceId ? String(d.invoiceId) : undefined,
            ...(rawAttachments && rawAttachments.length > 0
              ? { attachments: rawAttachments }
              : {}),
          };
        });
        handlers.onLedgerEntries(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/ledgerEntries`)
    )
  );

  // 6. Invoices
  unsubs.push(
    onSnapshot(
      workspaceQuery('invoices'),
      (snap) => {
        const items: Invoice[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            invoiceNumber: String(d.invoiceNumber || ''),
            type: d.type === 'purchase' ? 'purchase' : 'sale',
            date: String(d.date || ''),
            partyId: d.partyId ? String(d.partyId) : undefined,
            partyName: String(d.partyName || ''),
            partyPhone: d.partyPhone ? String(d.partyPhone) : undefined,
            items: Array.isArray(d.items) ? d.items : [],
            subtotal: Number(d.subtotal) || 0,
            discount: Number(d.discount) || 0,
            taxPercent: Number(d.taxPercent) || 0,
            taxAmount: Number(d.taxAmount) || 0,
            grandTotal: Number(d.grandTotal) || 0,
            paidAmount: Number(d.paidAmount) || 0,
            paymentMethod: (d.paymentMethod || 'cash') as Invoice['paymentMethod'],
            notes: String(d.notes || ''),
          };
        });
        handlers.onInvoices(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/invoices`)
    )
  );

  // 7. Connected Devices
  unsubs.push(
    onSnapshot(
      workspaceQuery('devices'),
      (snap) => {
        const items: SyncedDevice[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              deviceName: String(d.deviceName || 'Device'),
              platform: String(d.platform || 'Web'),
              lastSeenAt: tsToIso(d.lastSeenAt),
              memberUid: d.memberUid ? String(d.memberUid) : undefined,
            };
          })
          .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
        handlers.onDevices(items);
      },
      wrapErr(OperationType.LIST, `users/${workspaceUid}/devices`)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

// --- CRUD Mutations (synced to all devices in real time) ---
export async function fsSaveSettings(uid: string, settings: BusinessSettings) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      businessName: clampStr(settings.businessName, 140, 'Karobar Khata') || 'Karobar Khata',
      ownerName: clampStr(settings.ownerName, 100),
      phone: clampStr(settings.phone, 40),
      address: clampStr(settings.address, 240),
      currency: clampStr(settings.currency, 12, 'Rs.') || 'Rs.',
      defaultTaxPercent: Math.min(100, Math.max(0, Number(settings.defaultTaxPercent) || 0)),
      lowStockThreshold: Math.min(
        100000,
        Math.max(1, Math.round(Number(settings.lowStockThreshold) || 10))
      ),
      language: normalizeLanguage(settings.language),
      ...(settings.lastCloudBackupAt
        ? { lastCloudBackupAt: clampStr(settings.lastCloudBackupAt, 64) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSaveProduct(
  uid: string,
  product: Product,
  isNew: boolean,
  openingMovement?: StockMovement,
  memberIds: string[] = []
) {
  const pid = safeId(product.id, 'prod');
  const path = `users/${uid}/products/${pid}`;
  try {
    if (isNew) {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', uid, 'products', pid),
        buildProductPayload(uid, product, true, memberIds)
      );
      if (openingMovement) {
        const mid = safeId(openingMovement.id, 'mov');
        batch.set(
          doc(db, 'users', uid, 'stockMovements', mid),
          buildMovementPayload(uid, { ...openingMovement, productId: pid }, memberIds)
        );
      }
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'users', uid, 'products', pid), {
        name: clampStr(product.name, 160, 'Item') || 'Item',
        sku: clampStr(product.sku, 64, 'SKU-001').toUpperCase() || 'SKU-001',
        category: clampStr(product.category, 80),
        unit: clampStr(product.unit, 40, 'Pcs') || 'Pcs',
        purchasePrice: Math.max(0, Number(product.purchasePrice) || 0),
        salePrice: Math.max(0, Number(product.salePrice) || 0),
        quantity: Math.max(0, Number(product.quantity) || 0),
        minStock: Math.max(0, Number(product.minStock) || 0),
        updatedDate: clampStr(product.updatedAt, 32, new Date().toISOString().slice(0, 10)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function fsDeleteProduct(uid: string, productId: string) {
  const pid = safeId(productId, 'prod');
  const path = `users/${uid}/products/${pid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'products', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAdjustStock(
  uid: string,
  productId: string,
  nextQty: number,
  updatedDate: string,
  movement: StockMovement,
  memberIds: string[] = []
) {
  const pid = safeId(productId, 'prod');
  const mid = safeId(movement.id, 'mov');
  const path = `users/${uid}/products/${pid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'products', pid), {
      quantity: Math.max(0, nextQty),
      updatedDate: clampStr(updatedDate, 32, new Date().toISOString().slice(0, 10)),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'users', uid, 'stockMovements', mid),
      buildMovementPayload(uid, { ...movement, productId: pid }, memberIds)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSaveParty(
  uid: string,
  party: Party,
  isNew: boolean,
  memberIds: string[] = []
) {
  const partyId = safeId(party.id, 'party');
  const path = `users/${uid}/parties/${partyId}`;
  try {
    if (isNew) {
      await setDoc(
        doc(db, 'users', uid, 'parties', partyId),
        buildPartyPayload(uid, party, true, memberIds)
      );
    } else {
      await updateDoc(doc(db, 'users', uid, 'parties', partyId), {
        name: clampStr(party.name, 140, 'Party') || 'Party',
        type: party.type === 'supplier' ? 'supplier' : 'customer',
        phone: clampStr(party.phone, 40),
        whatsapp: clampStr(party.whatsapp, 40),
        altPhone: clampStr(party.altPhone, 40),
        email: clampStr(party.email, 140),
        contactPerson: clampStr(party.contactPerson, 100),
        city: clampStr(party.city, 80),
        address: clampStr(party.address, 240),
        notes: clampStr(party.notes, 400),
        openingBalance: Number(party.openingBalance) || 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function fsDeleteParty(
  uid: string,
  partyId: string,
  entryIds: string[],
  attachmentIds: string[] = []
) {
  const pid = safeId(partyId, 'party');
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
    ...attachmentIds.map((aid) => (b: ReturnType<typeof writeBatch>) =>
      b.delete(doc(db, 'users', uid, 'ledgerAttachments', safeId(aid, 'att')))
    ),
    ...entryIds.map((eid) => (b: ReturnType<typeof writeBatch>) =>
      b.delete(doc(db, 'users', uid, 'ledgerEntries', safeId(eid, 'led')))
    ),
    (b) => b.delete(doc(db, 'users', uid, 'parties', pid)),
  ];
  await commitOperations(ops, `users/${uid}/parties/${pid}`);
}

export async function fsAddLedgerEntry(
  uid: string,
  entry: LedgerEntry,
  attachmentPayloads: LedgerAttachmentPayload[] = [],
  memberIds: string[] = []
) {
  const eid = safeId(entry.id, 'led');
  const partyId = safeId(entry.partyId, 'party');
  const path = `users/${uid}/ledgerEntries/${eid}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'ledgerEntries', eid),
      buildLedgerPayload(uid, entry, memberIds)
    );
    for (const att of attachmentPayloads.slice(0, 3)) {
      const aid = safeId(att.id, 'att');
      batch.set(
        doc(db, 'users', uid, 'ledgerAttachments', aid),
        buildLedgerAttachmentPayload(uid, eid, partyId, att, memberIds)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsUpdateLedgerEntryAttachments(
  uid: string,
  entryId: string,
  partyId: string,
  nextMeta: LedgerAttachmentMeta[],
  addedPayloads: LedgerAttachmentPayload[] = [],
  removedAttachmentIds: string[] = [],
  memberIds: string[] = []
) {
  const eid = safeId(entryId, 'led');
  const pid = safeId(partyId, 'party');
  const path = `users/${uid}/ledgerEntries/${eid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'ledgerEntries', eid), {
      attachments: sanitizeAttachmentMetaList(nextMeta),
    });
    for (const att of addedPayloads.slice(0, 3)) {
      const aid = safeId(att.id, 'att');
      batch.set(
        doc(db, 'users', uid, 'ledgerAttachments', aid),
        buildLedgerAttachmentPayload(uid, eid, pid, att, memberIds)
      );
    }
    for (const rid of removedAttachmentIds) {
      batch.delete(doc(db, 'users', uid, 'ledgerAttachments', safeId(rid, 'att')));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsGetLedgerAttachment(
  uid: string,
  attachmentId: string
): Promise<LedgerAttachmentPayload | null> {
  const aid = safeId(attachmentId, 'att');
  const path = `users/${uid}/ledgerAttachments/${aid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'ledgerAttachments', aid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      name: String(d.name || 'attachment'),
      mimeType: ALLOWED_ATTACHMENT_MIMES.includes(d.mimeType)
        ? d.mimeType
        : 'image/jpeg',
      size: Number(d.size) || 0,
      kind: d.kind === 'bill' ? 'bill' : 'payment',
      dataUrl: String(d.dataUrl || ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fsDeleteLedgerEntry(
  uid: string,
  entryId: string,
  attachmentIds: string[] = []
) {
  const eid = safeId(entryId, 'led');
  const path = `users/${uid}/ledgerEntries/${eid}`;
  try {
    const batch = writeBatch(db);
    for (const aid of attachmentIds) {
      batch.delete(doc(db, 'users', uid, 'ledgerAttachments', safeId(aid, 'att')));
    }
    batch.delete(doc(db, 'users', uid, 'ledgerEntries', eid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsCreateInvoiceAtomic(
  uid: string,
  invoice: Invoice,
  productQtyUpdates: Array<{ productId: string; nextQty: number; date: string }>,
  movements: StockMovement[],
  ledgerEntries: LedgerEntry[],
  memberIds: string[] = []
) {
  const iid = safeId(invoice.id, 'inv');
  const path = `users/${uid}/invoices/${iid}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'invoices', iid),
      buildInvoicePayload(uid, invoice, true, memberIds)
    );

    for (const upd of productQtyUpdates) {
      batch.update(doc(db, 'users', uid, 'products', safeId(upd.productId, 'prod')), {
        quantity: Math.max(0, upd.nextQty),
        updatedDate: clampStr(upd.date, 32, invoice.date),
        updatedAt: serverTimestamp(),
      });
    }

    for (const m of movements) {
      batch.set(
        doc(db, 'users', uid, 'stockMovements', safeId(m.id, 'mov')),
        buildMovementPayload(uid, m, memberIds)
      );
    }

    for (const entry of ledgerEntries) {
      batch.set(
        doc(db, 'users', uid, 'ledgerEntries', safeId(entry.id, 'led')),
        buildLedgerPayload(uid, entry, memberIds)
      );
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsRecordInvoicePayment(
  uid: string,
  invoiceId: string,
  nextPaidAmount: number,
  ledgerEntry?: LedgerEntry,
  attachmentPayloads: LedgerAttachmentPayload[] = [],
  memberIds: string[] = []
) {
  const iid = safeId(invoiceId, 'inv');
  const path = `users/${uid}/invoices/${iid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'invoices', iid), {
      paidAmount: Math.max(0, nextPaidAmount),
      updatedAt: serverTimestamp(),
    });
    if (ledgerEntry) {
      const eid = safeId(ledgerEntry.id, 'led');
      const pid = safeId(ledgerEntry.partyId, 'party');
      batch.set(
        doc(db, 'users', uid, 'ledgerEntries', eid),
        buildLedgerPayload(uid, ledgerEntry, memberIds)
      );
      for (const att of attachmentPayloads.slice(0, 3)) {
        const aid = safeId(att.id, 'att');
        batch.set(
          doc(db, 'users', uid, 'ledgerAttachments', aid),
          buildLedgerAttachmentPayload(uid, eid, pid, att, memberIds)
        );
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsDeleteInvoice(uid: string, invoiceId: string) {
  const iid = safeId(invoiceId, 'inv');
  const path = `users/${uid}/invoices/${iid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'invoices', iid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Full Workspace Replace (for Restore from Google Drive / Local Import / Start Fresh) ---
export async function fsReplaceAllWorkspaceData(
  uid: string,
  nextData: AppData,
  memberIds: string[] = []
) {
  const subcollections = [
    'ledgerAttachments',
    'stockMovements',
    'ledgerEntries',
    'invoices',
    'products',
    'parties',
  ] as const;

  const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const colName of subcollections) {
    const colPath = `users/${uid}/${colName}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, colName), where('ownerId', '==', uid))
      );
      snap.docs.forEach((docSnap) => {
        deleteOps.push((b) => b.delete(docSnap.ref));
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  }

  if (deleteOps.length > 0) {
    await commitOperations(deleteOps, `users/${uid}`);
  }

  await fsSaveSettings(uid, nextData.settings);

  const createOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const productIds = new Set<string>();
  const partyIds = new Set<string>();

  for (const p of nextData.products) {
    const pid = safeId(p.id, 'prod');
    productIds.add(pid);
    createOps.push((b) =>
      b.set(doc(db, 'users', uid, 'products', pid), buildProductPayload(uid, p, true, memberIds))
    );
  }

  for (const m of nextData.stockMovements) {
    const pid = safeId(m.productId, 'prod');
    if (!productIds.has(pid)) continue;
    createOps.push((b) =>
      b.set(
        doc(db, 'users', uid, 'stockMovements', safeId(m.id, 'mov')),
        buildMovementPayload(uid, { ...m, productId: pid }, memberIds)
      )
    );
  }

  for (const party of nextData.parties) {
    const pid = safeId(party.id, 'party');
    partyIds.add(pid);
    createOps.push((b) =>
      b.set(doc(db, 'users', uid, 'parties', pid), buildPartyPayload(uid, party, true, memberIds))
    );
  }

  for (const entry of nextData.ledgerEntries) {
    const pid = safeId(entry.partyId, 'party');
    if (!partyIds.has(pid)) continue;
    createOps.push((b) =>
      b.set(
        doc(db, 'users', uid, 'ledgerEntries', safeId(entry.id, 'led')),
        buildLedgerPayload(uid, { ...entry, partyId: pid }, memberIds)
      )
    );
  }

  for (const inv of nextData.invoices) {
    if (inv.items.length === 0) continue;
    const sanitizedInv: Invoice = {
      ...inv,
      partyId:
        inv.partyId && partyIds.has(safeId(inv.partyId, 'party'))
          ? safeId(inv.partyId, 'party')
          : undefined,
    };
    createOps.push((b) =>
      b.set(
        doc(db, 'users', uid, 'invoices', safeId(inv.id, 'inv')),
        buildInvoicePayload(uid, sanitizedInv, true, memberIds)
      )
    );
  }

  if (createOps.length > 0) {
    await commitOperations(createOps, `users/${uid}`);
  }
}
