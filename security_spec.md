# ALPHA LAB PATHOLOGY — Security & Firestore Rules Specification (Phase 0 TDD)

## 1. Core Security Invariants
1. **Strict Branch Isolation**: Staff roles may only read/mutate documents where `branchId` (or `performingLabId`) is inside their verified `users/{uid}.assignedBranchIds`, unless the caller holds `SUPER_ADMIN` or `CENTRAL_ADMIN`.
2. **No Self-Assigned Roles**: A newly registered user creating `/users/{uid}` may ONLY create a `PATIENT` profile with `status: 'ACTIVE'` and `assignedBranchIds: []`. Escalated clinical/admin roles require `isAdmin()`.
3. **PII Split Isolation**: Email, phone, and address are isolated in `/users/{uid}/private/pii` and readable/writable only by the owner or `isAdmin()` / `HR`.
4. **Terminal State & Audit Immutability**: `auditLogs` are strictly append-only (`allow update, delete: if false;`). Verified `labResults` cannot be overwritten by `LAB_TECHNICIAN` or `RECEPTION`; only `PATHOLOGIST` / `CONSULTING_PATHOLOGIST` (for amendments) or `isAdmin()` may transition verified reports.
5. **No Payment Screenshot Auto-Settlement**: Client-created `invoices` cannot set `gatewayVerified: true` directly unless performed by `ACCOUNTS` reconciliation or `isAdmin()`.
6. **Non-Repeatable Specimen Protection**: `specimens` with `repeatability == 'NON_REPEATABLE'` must preserve `repeatBlocked == true` on rejection.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **P01 (Self-Role Escalation)**: Signed-in user writes `/users/{uid}` with `role: 'PATHOLOGIST'` or `role: 'SUPER_ADMIN'`.
2. **P02 (Ghost Field Shadow Write)**: Receptionist updates `/trfs/{trfId}` adding unauthorized field `isNablAccredited: true`.
3. **P03 (Cross-Branch Read/List)**: Branch-A Receptionist runs `list` on `/trfs` without branch filter or targeting Branch-B `branchId`.
4. **P04 (Unverified Email Write)**: User with `email_verified == false` attempts to create a TRF or lab result.
5. **P05 (Immutable Audit Tampering)**: Super Admin attempts `update` or `delete` on `/auditLogs/{id}`.
6. **P06 (Tech Report Sign-Off)**: `LAB_TECHNICIAN` attempts to set `labResults/{id}.status = 'VERIFIED'`.
7. **P07 (Path Variable Poisoning)**: Attacker targets `/trfs/<200-char-invalid-id>` with special characters.
8. **P08 (PII Cross-Read)**: `COLLECTION_CENTRE` user attempts `get` on `/users/{otherUid}/private/pii`.
9. **P09 (Client Timestamp Forgery)**: Client sets `createdAt` to a past timestamp instead of `request.time`.
10. **P10 (Patient Tampering Billing)**: `PATIENT` attempts to update `/invoices/{id}` with `settlementStatus: 'PAID'`.
11. **P11 (Unbounded Array Resource Exhaustion)**: Payload sends `assignedBranchIds` with 50 items (`> 25` cap) or `testCodes` with 100 items.
12. **P12 (Direct NABL Scope Spoof)**: `FRANCHISE_OWNER` attempts to write `/branches/{branchId}/accreditedScopes/{testCode}` without `COMPLIANCE` / `QUALITY_MANAGER` / `SUPER_ADMIN`.
