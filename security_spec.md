# Karobar Khata Multi-Device Firestore Security Specification

## 1. Data Invariants
1. **Strict Owner Isolation (PII Protection)**: Every document under `/users/{userId}` and its subcollections (`devices`, `products`, `stockMovements`, `parties`, `ledgerEntries`, `invoices`) contains PII or private business financials (`phone`, `address`, `balances`, `invoices`). Only the authenticated user whose `request.auth.uid == userId` and `email_verified == true` (for writes) may read or write their own workspace.
2. **Master Gate Parent Invariant**: No subcollection record (`devices`, `products`, `stockMovements`, `parties`, `ledgerEntries`, `invoices`) can be created or updated unless the parent `/users/{userId}` document exists (or is created in the same atomic batch via `existsAfter`) and belongs to `request.auth.uid`.
3. **Referential Integrity**: A `stockMovement` cannot be created unless its referenced `productId` exists in `/users/{userId}/products/{productId}` (checked via `existsAfter`). A `ledgerEntry` cannot be created unless its referenced `partyId` exists in `/users/{userId}/parties/{partyId}` (checked via `existsAfter`).
4. **Temporal & Immutability Integrity**: All `createdAt` and `updatedAt` / `lastSeenAt` timestamps must match `request.time`. `ownerId` and `createdAt` are strictly immutable after creation.
5. **Strict Schema & Bounded Arrays**: Every write validates exact required and allowed keys (`hasAll` + `hasOnly`), string `.size()` ceilings, valid ID regex `^[a-zA-Z0-9_\-]+$`, and bounded `invoice.items` lists (`1 <= size <= 50`).
6. **Zero-Trust List Queries**: `/users` cannot be listed. Every subcollection `allow list` verifies `request.auth.uid == userId && resource.data.ownerId == request.auth.uid` without any `get()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uidA/products/prod-1` with `auth == null`.
2. **Cross-User PII Read**: `GET /users/uidA/parties/party-1` authenticated as `uidB`.
3. **Cross-User List Scraping**: `LIST /users/uidA/invoices` authenticated as `uidB`.
4. **Unverified Email Write**: `CREATE /users/uidA/products/prod-1` with `uidA` where `email_verified == false`.
5. **Owner Identity Spoofing**: `CREATE /users/uidA/products/prod-1` with `ownerId: "uidB"`.
6. **Shadow Field Injection**: `CREATE /users/uidA` with extra ghost field `isAdmin: true`.
7. **ID Poisoning**: `CREATE /users/uidA/products/bad..id$hack` (violates `isValidId`).
8. **Resource Exhaustion String**: `CREATE /users/uidA/products/prod-2` with `name` of 5,000 characters.
9. **Client-Spoofed Timestamp**: `CREATE /users/uidA/parties/party-2` with `createdAt` set to a past date instead of `request.time`.
10. **Immutable Field Tampering**: `UPDATE /users/uidA/products/prod-1` modifying `ownerId` or `createdAt`.
11. **Orphaned Ledger Write**: `CREATE /users/uidA/ledgerEntries/led-9` pointing to non-existent `partyId: "ghost-party"`.
12. **Unbounded Invoice Items**: `CREATE /users/uidA/invoices/inv-9` with `items` containing 51 elements or non-map first element.
13. **Unsafe / Oversized Ledger Attachment**: `CREATE /users/uidA/ledgerAttachments/att-1` with `mimeType: "text/html"`, `dataUrl: "data:text/html;base64,..."`, or `dataUrl` exceeding 500,000 chars.
14. **Orphaned Ledger Attachment**: `CREATE /users/uidA/ledgerAttachments/att-2` referencing a non-existent `entryId` or `partyId`.
15. **Ledger Entry Amount Tampering on Attachment Update**: `UPDATE /users/uidA/ledgerEntries/led-1` modifying `amount` alongside `attachments` (blocked by `affectedKeys().hasOnly(['attachments'])`).
16. **Contact PII Oversized Payload**: `UPDATE /users/uidA/parties/party-1` with `notes` > 400 chars or `email` > 140 chars or non-string `whatsapp` (blocked by `isValidParty`).


