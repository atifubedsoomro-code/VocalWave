# VocalWave Firestore Security Specification (`public_stats`)

## 1. Data Invariants
1. Only a single aggregate document ID (`global`) may exist in `/public_stats/{statId}`.
2. No Personally Identifiable Information (PII) such as emails, display names, phone numbers, or addresses may ever be stored in `/public_stats/global`.
3. Every write must validate exact keys (`hasAll` + `hasOnly`), exact integer types, and server timestamp equality (`incoming().updatedAt == request.time`).
4. Creation may only initialize `totalUsers` and `totalVoices` to `0` or `1`.
5. Updates may only increment **either** `totalUsers` by strictly `+1` **or** `totalVoices` by strictly `+1` using `affectedKeys().hasOnly(...)`.
6. Collection listing (`list`) and document deletion (`delete`) are permanently denied.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Be Denied)
1. **Fake inflated create**: `{ totalUsers: 50000, totalVoices: 100000, updatedAt: <server> }` → DENIED (`<= 1`).
2. **Negative create**: `{ totalUsers: -5, totalVoices: 0, updatedAt: <server> }` → DENIED (`>= 0`).
3. **Ghost/shadow field on create**: `{ totalUsers: 1, totalVoices: 0, updatedAt: <server>, isAdmin: true }` → DENIED (`hasOnly`).
4. **Ghost/shadow field on update**: `{ totalUsers: existing+1, totalVoices: existing, updatedAt: <server>, injected: "x" }` → DENIED (`affectedKeys().hasOnly`).
5. **Jump update (+10)**: `totalUsers: existing + 10` → DENIED (`== existing + 1`).
6. **Decrement update (-1)**: `totalVoices: existing - 1` → DENIED (`== existing + 1`).
7. **Dual simultaneous increment**: both `totalUsers` and `totalVoices` changed in one update → DENIED (action split).
8. **Type poisoning (string counter)**: `totalUsers: "999"` → DENIED (`is int`).
9. **Spoofed client timestamp**: `updatedAt: "2020-01-01T00:00:00Z"` → DENIED (`== request.time`).
10. **Arbitrary doc ID poisoning**: `/public_stats/fake_id_123` → DENIED (`statId == 'global'`).
11. **Collection scraping (`list`)**: `getDocs(collection(db, 'public_stats'))` → DENIED (`allow list: if false`).
12. **Counter wipe (`delete`)**: `deleteDoc(doc(db, 'public_stats', 'global'))` → DENIED (`allow delete: if false`).
