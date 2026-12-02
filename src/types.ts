export type Language = 'ur' | 'roman' | 'en';

export type NavTab = 'dashboard' | 'stock' | 'ledger' | 'contacts' | 'invoices' | 'backup';

export interface Product {
  id: string;
  name: string;
  /** Unique Stock Keeping Unit identifier (case-insensitive unique across inventory) */
  sku: string;
  category: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  quantity: number;
  minStock: number;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: 'in' | 'out';
  quantity: number;
  reason: string;
  date: string;
}

export type PartyType = 'customer' | 'supplier';

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  phone: string;
  whatsapp?: string;
  altPhone?: string;
  email?: string;
  contactPerson?: string;
  city?: string;
  address: string;
  notes?: string;
  openingBalance: number; // Positive = customer owes us (Receivable), Negative = we owe party (Payable)
  createdAt: string;
}

export type PaymentMethod = 'cash' | 'bank' | 'easypaisa' | 'jazzcash' | 'cheque';

export type AttachmentKind = 'payment' | 'bill';

export type SupportedAttachmentMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

export interface LedgerAttachmentMeta {
  id: string;
  name: string;
  mimeType: SupportedAttachmentMime;
  size: number;
  kind: AttachmentKind;
}

export interface LedgerAttachmentPayload extends LedgerAttachmentMeta {
  dataUrl: string;
}

export interface LedgerEntry {
  id: string;
  partyId: string;
  type: 'given' | 'received'; // given = Debit (we gave goods/cash -> they owe more), received = Credit (we received cash/goods -> they owe less)
  amount: number;
  date: string;
  note: string;
  method: PaymentMethod;
  invoiceId?: string;
  attachments?: LedgerAttachmentMeta[];
}

export interface InvoiceLineItem {
  id: string;
  productId?: string;
  name: string;
  unit: string;
  quantity: number;
  rate: number;
  total: number;
}

export type InvoiceType = 'sale' | 'purchase';

export interface Invoice {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
  date: string;
  partyId?: string;
  partyName: string;
  partyPhone?: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  taxPercent: number;
  taxAmount: number;
  grandTotal: number;
  paidAmount: number;
  paymentMethod: PaymentMethod;
  notes: string;
}

export interface BusinessSettings {
  businessName: string;
  ownerName: string;
  phone: string;
  address: string;
  currency: string;
  defaultTaxPercent: number;
  lowStockThreshold?: number;
  language: Language;
  lastCloudBackupAt?: string;
}

export interface AppData {
  version: number;
  exportedAt?: string;
  products: Product[];
  stockMovements: StockMovement[];
  parties: Party[];
  ledgerEntries: LedgerEntry[];
  invoices: Invoice[];
  settings: BusinessSettings;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}

export interface ConfirmDialogState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void | Promise<void>;
}

export interface SyncedDevice {
  id: string;
  deviceName: string;
  platform: string;
  lastSeenAt: string;
  memberUid?: string;
}

export type DevicePairingStatus = 'pending' | 'requested' | 'approved' | 'rejected' | 'expired';

export interface DevicePairingSession {
  id: string;
  ownerId: string;
  workspaceName: string;
  hostDeviceName: string;
  status: DevicePairingStatus;
  expiresAtMs: number;
  requesterUid?: string;
  requesterDeviceId?: string;
  requesterDeviceName?: string;
  requesterPlatform?: string;
}

export type SyncStatus = 'local' | 'connecting' | 'synced' | 'offline' | 'error';
